import os from "node:os";
import { statfs } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { BUS_CONTRACT_VERSION, PATHS } from "./contract.js";
import { translate, galtNames } from "./translate.js";
import { readSse } from "./sse.js";

const VERSION = "0.4.0";
const HEARTBEAT_MS = 30_000;
const FIREBASE_TIMEOUT_MS = 5_000;

// A Firebase write that never settles (the link is down; the SDK queues it) must not hang the heartbeat.
function within(promise, ms) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`no answer from Firebase in ${ms} ms`)), ms); t.unref?.(); })]).finally(() => clearTimeout(t));
}

export class Bridge {
  // db: firebase-admin Database (emulator). gateway: kernel base URL.
  constructor({ db, gateway, nodeId, repos, token, claimUntargeted = false, log = () => {}, heartbeatMs = HEARTBEAT_MS, hostname = `${os.hostname()}-kernel` }) {
    this.claimUntargeted = claimUntargeted; // take commands with no target_node_id whose repo this kernel has (single pickup is the claim transaction)
    this.hostname = hostname; // not os.hostname(): the galt router on this host already reports that name
    this.heartbeatMs = heartbeatMs;
    this.db = db;
    this.gateway = gateway.replace(/\/$/, "");
    this.nodeId = nodeId;
    this.repos = repos;
    this.token = token;
    this.log = log;
    this.bootId = randomUUID();
    this.inflight = new Map(); // galt task_id -> { kernelId, ctrl, cancelled }
    this.done = new Set();
    this.refs = [];
    this.timer = null;
    this.firebaseOk = true; // until a heartbeat says otherwise
    this.firebaseError = null;
    this.tokenOk = true;
    this.draining = false;
    this.firebaseTimeoutMs = FIREBASE_TIMEOUT_MS;
  }

  // What the status report and /health say about this bridge right now.
  snapshot() {
    return {
      nodeId: this.nodeId,
      kernelOk: this.kernelOk === true,
      tokenOk: this.tokenOk,
      firebaseOk: this.firebaseOk,
      firebaseError: this.firebaseError,
      inFlight: this.inflight.size,
      claimed: this.inflight.size,
      version: VERSION,
      draining: this.draining,
    };
  }

  headers() {
    const h = { "content-type": "application/json" };
    if (this.token) h.authorization = `Bearer ${this.token}`;
    return h;
  }

  // The kernel's own word on whether it can run work (/v1/health). Fails closed:
  // unreachable, non-200 or status != "ok" (e.g. degraded) is not ok.
  async probeKernel() {
    // A service token revoked after start still passes /v1/health; /v1/whoami says it. Only 401/403 count: another
    // answer (a kernel that has no such route, a blip) is not evidence about the token.
    try {
      const who = await fetch(`${this.gateway}/v1/whoami`, { headers: this.headers(), signal: AbortSignal.timeout(5000) });
      this.tokenOk = !(who.status === 401 || who.status === 403);
    } catch { /* unreachable: /v1/health below reports it */ }
    try {
      const res = await fetch(`${this.gateway}/v1/health`, { headers: this.headers(), signal: AbortSignal.timeout(5000) });
      if (!res.ok) return { ok: false, agents: [], claudeVersion: null };
      const h = await res.json();
      const hot = (h.engines ?? []).filter((e) => e.hot === true);
      return {
        ok: h.status === "ok",
        agents: hot.map((e) => e.name).filter((n) => n === "claude" || n === "codex"),
        claudeVersion: hot.find((e) => e.name === "claude")?.version ?? null,
      };
    } catch {
      return { ok: false, agents: [], claudeVersion: null };
    }
  }

  // galt NodeRuntime: the heartbeat DevelopOS and the scheduler read for liveness
  // (a node with no fresh /runtime is not "usable"). Values are this host's own.
  async runtime() {
    let freeDisk = null;
    try { const s = await statfs(os.tmpdir()); freeDisk = Math.round((s.bavail * s.bsize) / 1e7) / 100; } catch { /* null is honest */ }
    const [l1, l5, l15] = os.loadavg();
    return {
      refreshed_at: Date.now(),
      process_uptime_s: Math.round(process.uptime()),
      load_avg_1m: l1, load_avg_5m: l5, load_avg_15m: l15,
      free_memory_mb: Math.round(os.freemem() / 1048576),
      free_disk_gb: freeDisk,
      public_ip: null,
    };
  }

  async beat(pres, runtimeRef) {
    const k = await this.probeKernel();
    const now = Date.now();
    // A degraded or unreachable kernel, or a refused token, makes this node unusable, not "online".
    const online = k.ok && this.tokenOk;
    // The presence write is the Firebase check: if it does not complete the link to Firebase is not working.
    try {
      await within(pres.update({ online: online && !this.draining, last_seen: now }), this.firebaseTimeoutMs);
      await within(runtimeRef.set(await this.runtime()), this.firebaseTimeoutMs);
      if (!this.firebaseOk) this.log("Firebase is answering again");
      this.firebaseOk = true; this.firebaseError = null;
    } catch (e) {
      if (this.firebaseOk) this.log(`Firebase is not answering: ${e?.message ?? e}`);
      this.firebaseOk = false; this.firebaseError = String(e?.message ?? e);
    }
    if (k.ok !== this.kernelOk) this.log(`kernel health ${k.ok ? "ok" : "NOT ok"}: node presence.online=${k.ok}`);
    this.kernelOk = k.ok;
  }

  async start() {
    const now = Date.now();
    const k = await this.probeKernel();
    this.kernelOk = k.ok;
    // Honest, reduced node: no capabilities, no bus_features, no `net`.
    await this.db.ref(PATHS.nodeInfo(this.nodeId)).set({
      node_id: this.nodeId,
      hostname: this.hostname,
      platform: os.platform(),
      arch: os.arch(),
      node_version: process.version,
      claude_version: k.claudeVersion,
      ai_router_version: `rasa-kernel+bridge-firebase/${VERSION}`,
      cpu_count: os.cpus().length || 1,
      total_memory_mb: Math.round(os.totalmem() / 1048576),
      started_at: now,
      capabilities: [],
      bus_features: [],
      // The engines the kernel itself reports hot; absent would mean claude-only to DevelopOS.
      available_agents: k.agents,
    });
    const pres = this.db.ref(PATHS.nodePresence(this.nodeId));
    await pres.onDisconnect().update({ online: false });
    await pres.set({ online: k.ok, connected_at: now, last_seen: now });
    const runtimeRef = this.db.ref(PATHS.nodeRuntime(this.nodeId));
    await runtimeRef.set(await this.runtime());
    this.timer = setInterval(() => {
      this.beat(pres, runtimeRef).catch((e) => this.log("heartbeat failed", e));
    }, this.heartbeatMs);
    this.timer.unref?.();

    await this.recoverClaims();
    const cmds = this.db.ref(PATHS.commands);
    const onCmd = (snap) => this.onCommand(snap.key, snap.val()).catch((e) => this.log("command error", snap.key, e));
    cmds.on("child_added", onCmd);
    const cancels = this.db.ref(PATHS.cancel);
    const onCancel = (snap) => this.onCancel(snap.key, snap.val()).catch((e) => this.log("cancel error", snap.key, e));
    cancels.on("child_added", onCancel);
    this.refs.push([cmds, "child_added", onCmd], [cancels, "child_added", onCancel]);
  }

  // A previous boot of this node left claims behind (the bridge was killed). Galt's rule (router TASK-182): a claim in
  // `running` was killed by that restart and ends `error_interrupted`, never re-run; one still `waiting` had not
  // started, so it is released and runs again. The kernel's own run of an interrupted turn ends by the kernel's
  // stall timeout; the bridge does not know its id any more.
  async recoverClaims() {
    const snap = await this.db.ref(PATHS.claims).get();
    if (!snap.exists()) return;
    for (const [taskId, c] of Object.entries(snap.val())) {
      if (!c || c.node_id !== this.nodeId || c.boot_id === this.bootId) continue;
      if (c.state === "running") {
        const cmd = (await this.db.ref(`${PATHS.commands}/${taskId}`).get()).val() ?? {};
        this.log("claim from an earlier boot was running: ending it error_interrupted", taskId);
        await this.finish(taskId, cmd, c.session_id ?? randomUUID(), {
          status: "error_interrupted",
          error: "interrupted",
          words: "the kernel bridge restarted while this turn was running; it was not re-run",
          interruption: { by: "crash", next: "reported", detail: "bridge restarted" },
        });
      } else {
        this.log("claim from an earlier boot was waiting: releasing it to run again", taskId);
        // A plain write, not a transaction: a transaction's first pass can see an unsynced null and abort.
        await this.db.ref(PATHS.claim(taskId)).set(null);
      }
    }
  }

  // Stop reacting without writing anything (a crash, for tests): no presence change, no results, claims stay.
  halt() {
    this.halted = true;
    clearInterval(this.timer);
    for (const [ref, ev, fn] of this.refs) ref.off(ev, fn);
    for (const st of this.inflight.values()) st.ctrl.abort();
    this.inflight.clear();
  }

  // SIGTERM: stop taking work, let the turns in flight finish for up to `ms`, then go offline. A turn still running at
  // the deadline is left as it is: its claim stays `running` and the next boot ends it error_interrupted (never re-run).
  async drain(ms) {
    this.draining = true;
    for (const [ref, ev, fn] of this.refs) ref.off(ev, fn);
    this.refs = [];
    const deadline = Date.now() + ms;
    while (this.inflight.size > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
    const left = this.inflight.size;
    if (left > 0) this.log(`drain deadline reached with ${left} turn(s) still running; their claims stay running for the next boot to end`);
    return left;
  }

  async stop() {
    clearInterval(this.timer);
    for (const [ref, ev, fn] of this.refs) ref.off(ev, fn);
    await within(this.db.ref(PATHS.nodePresence(this.nodeId)).update({ online: false }), this.firebaseTimeoutMs).catch((e) => this.log("could not mark the node offline:", e?.message ?? e));
  }

  async onCommand(taskId, cmd) {
    if (!cmd || typeof cmd !== "object") return;
    if (this.draining || !this.mine(cmd)) return;
    if (this.inflight.has(taskId) || this.done.has(taskId)) return;

    const t = translate(cmd, { repos: this.repos });
    const sessionId = cmd.resume_from_session_id ?? randomUUID();
    const claim = await this.db.ref(PATHS.claim(taskId)).transaction((cur) =>
      cur === null
        ? { v: BUS_CONTRACT_VERSION, node_id: this.nodeId, boot_id: this.bootId, claimed_at: Date.now(), state: "waiting", session_id: sessionId }
        : undefined,
    );
    if (!claim.committed) return; // another node got it
    this.inflight.set(taskId, { kernelId: null, ctrl: new AbortController(), cancelled: null });

    if (t.refuse) {
      await this.finish(taskId, cmd, sessionId, { status: t.refuse.status, error: t.refuse.code, words: t.refuse.words });
      return;
    }
    const cancelPre = await this.db.ref(PATHS.cancelFor(taskId)).get();
    if (cancelPre.exists()) {
      await this.finish(taskId, cmd, sessionId, { status: "error_cancelled", error: "cancelled", cancel: cancelPre.val() });
      return;
    }
    await this.run(taskId, cmd, sessionId, t.body);
  }

  // Targeted at this node: ours. Untargeted (galt routers also take these): ours only when enabled, when this kernel has
  // the command's repo, and when the scheduler's placement did not choose another node. The claim transaction is the single pickup.
  mine(cmd) {
    if (cmd.target_node_id === this.nodeId) return true;
    if (cmd.target_node_id != null || !this.claimUntargeted) return false;
    if (cmd.routed?.node_id && cmd.routed.node_id !== this.nodeId) return false;
    return typeof cmd.repo_id === "string" && Object.hasOwn(this.repos, cmd.repo_id);
  }

  async run(taskId, cmd, sessionId, body) {
    const st = this.inflight.get(taskId);
    const started = Date.now();
    let text = "";
    let outcome = { status: "success" };
    let cost = null;
    try {
      const res = await fetch(`${this.gateway}/v1/commands`, { method: "POST", headers: this.headers(), body: JSON.stringify(body), signal: st.ctrl.signal });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        return this.finish(taskId, cmd, sessionId, { status: "error_runner_failed", error: e.code ?? `gateway_${res.status}`, words: e.message ?? `kernel gateway answered ${res.status}` });
      }
      const sub = await res.json();
      st.kernelId = sub.task_id;
      await this.db.ref(PATHS.claim(taskId)).update({ state: "running", started_at: Date.now() });
      const streamUrl = sub.stream_url ? new URL(sub.stream_url, this.gateway).toString() : `${this.gateway}/v1/commands/${sub.task_id}/stream`;
      const sres = await fetch(streamUrl, { headers: this.headers(), signal: st.ctrl.signal });
      if (!sres.ok) throw new Error(`stream ${sres.status}`);
      let sawEnd = false;
      for await (const ev of readSse(sres)) {
        let data;
        try { data = JSON.parse(ev.data); } catch { data = { raw: ev.data }; }
        if (data && typeof data === "object" && !data.type) data.type = ev.event;
        await this.db.ref(PATHS.events(taskId)).push({ v: BUS_CONTRACT_VERSION, event: data, received_at: Date.now() });
        if (ev.event === "text" && typeof data.delta === "string") text += data.delta;
        if (ev.event === "result") {
          if (data.ok === false && data.error?.code === "unsupported_field") {
            // The kernel refused fields it knows by name and did not run anything: say so in galt's names.
            outcome = { status: "error_refused", error: "unsupported_field", words: `this kernel node cannot honour: ${galtNames(data.error.message) ?? data.error.message}` };
          } else if (data.ok === false) outcome = { status: "error_runner_failed", error: data.error?.code ?? "kernel_error", words: data.error?.message };
          else if (typeof data.value === "string") text = data.value;
          else if (typeof data.value?.text === "string") text = data.value.text; // the real kernel: { text, engine }
          else if (data.value !== undefined) text = JSON.stringify(data.value);
        }
        if (ev.event === "cost" && typeof data.actual === "number") cost = data.actual;
        if (ev.event === "end") { sawEnd = true; break; }
      }
      if (!sawEnd && !st.cancelled) outcome = { status: "error_runner_failed", error: "stream_ended", words: "kernel stream closed before an end event" };
    } catch (e) {
      if (!st.cancelled) outcome = { status: "error_runner_failed", error: "bridge_error", words: String(e?.message ?? e) };
    }
    if (st.cancelled) outcome = { status: "error_cancelled", error: "cancelled", cancel: st.cancelled };
    await this.finish(taskId, cmd, sessionId, { ...outcome, text, cost, duration_ms: Date.now() - started });
  }

  async onCancel(taskId, req) {
    const st = this.inflight.get(taskId);
    if (!st || st.cancelled) return; // not ours, or already cancelling
    st.cancelled = req ?? {};
    if (st.kernelId) {
      await fetch(`${this.gateway}/v1/commands/${st.kernelId}`, { method: "DELETE", headers: this.headers() })
        .catch((e) => this.log("kernel cancel failed", e));
    }
    st.ctrl.abort();
    // If the command was still pre-run (no kernel id yet), run() sees the flag; finish is idempotent.
    if (!st.kernelId) {
      const cmdSnap = await this.db.ref(`${PATHS.commands}/${taskId}`).get();
      if (cmdSnap.exists() && !this.done.has(taskId)) {
        const sid = (await this.db.ref(PATHS.claim(taskId)).get()).val()?.session_id ?? randomUUID();
        await this.finish(taskId, cmdSnap.val(), sid, { status: "error_cancelled", error: "cancelled", cancel: st.cancelled });
      }
    }
  }

  // Writes the result and spends the command, claim and cancel in one atomic update (as galt's ackAndMove).
  async finish(taskId, cmd, sessionId, o) {
    if (this.halted || this.done.has(taskId)) return;
    this.done.add(taskId);
    this.inflight.delete(taskId);
    const failed = o.status !== "success";
    const result = {
      v: BUS_CONTRACT_VERSION,
      task_id: taskId,
      session_id: sessionId,
      repo_id: cmd.repo_id ?? "unknown",
      status: o.status,
      prompt: cmd.prompt ?? "",
      result_text: failed ? null : (o.text ?? ""),
      exit_code: failed ? 1 : 0,
      stderr: null,
      duration_ms: o.duration_ms ?? 0,
      total_cost_usd: o.cost ?? null,
      num_turns: null,
      finished_at: Date.now(),
      error: failed ? (o.words ? `${o.error}: ${o.words}` : o.error) : null,
      node_id: this.nodeId,
    };
    if (o.words) result.error_words = o.words;
    if (cmd.resume_from_session_id) result.resumed_from = cmd.resume_from_session_id;
    if (o.cancel?.reason) result.cancel_reason = o.cancel.reason;
    if (o.interruption) result.interruption = o.interruption;
    await this.db.ref().update({
      [`${PATHS.results}/${taskId}`]: result,
      [`${PATHS.commands}/${taskId}`]: null,
      [PATHS.claim(taskId)]: null,
      [PATHS.cancelFor(taskId)]: null,
    });
  }
}
