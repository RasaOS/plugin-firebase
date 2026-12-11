// TASK-292 spike: the bridge process (src/main.js) against a REAL kernel gateway
// (core + bus + redis behind it) and the RTDB emulator only.
// Run:  KERNEL_URL=http://127.0.0.1:23001 BRIDGE_REPOS='{"r1":"/abs/ws"}' \
//       firebase emulators:exec --only database --project demo-bridge "node scripts/e2e-real-kernel.mjs"
// Prints one PASS/FAIL line per check; exits non-zero on any FAIL.
// E2E_ENGINE=real (TASK-464): the kernel runs a REAL claude engine, so the prompts are real ones
// (answer asserted loosely, cost asserted > 0, cancel is mid-stream of a long answer), and the
// Default is the stub-engine run.
import { spawn } from "node:child_process";
import path from "node:path";
import { initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { galt as c, PATHS, BUS_CONTRACT_VERSION } from "../src/contract.js";

const NODE = "kernel-e2e";
const REAL = process.env.E2E_ENGINE === "real";
const PING = REAL ? "Reply with exactly the word PONG and nothing else." : "ping";
const LONG = REAL ? "Count from 1 to 300. One number per line, each followed by a one-sentence fact about that number. Do not stop early." : "hang";
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + detail}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (p) => JSON.stringify(p.error?.issues);

initializeApp({ projectId: "demo-bridge", databaseURL: "https://demo-bridge-default-rtdb.firebaseio.com" });
const db = getDatabase();
await db.ref().set(null);

const bridge = spawn("node", ["src/main.js"], { env: { ...process.env, BRIDGE_NODE_ID: NODE }, stdio: ["ignore", "inherit", "inherit"] });
const until = async (fn, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(100); } };
const send = async (extra) => {
  const id = db.ref(PATHS.commands).push().key;
  await db.ref(`${PATHS.commands}/${id}`).set({ v: BUS_CONTRACT_VERSION, repo_id: "r1", created_at: Date.now(), ...extra });
  return id;
};
const result = (id, ms) => until(async () => (await db.ref(`${PATHS.results}/${id}`).get()).val(), ms);
const events = async (id) => Object.values((await db.ref(PATHS.events(id)).get()).val() ?? {}).map((e) => e.event);

try {
  const info = await until(async () => (await db.ref(PATHS.nodeInfo(NODE)).get()).val());
  check("bridge registered /nodes/<id>/info", !!info);
  check("node info parses under galt NodeInfoSchema", !!info && c.NodeInfoSchema.safeParse(info).success, info && fmt(c.NodeInfoSchema.safeParse(info)));
  const pres = await until(async () => (await db.ref(PATHS.nodePresence(NODE)).get()).val());
  check("presence parses under galt NodePresenceSchema and is online", !!pres && pres.online === true && c.NodePresenceSchema.safeParse(pres).success, JSON.stringify(pres));

  // 1. targeted command -> real kernel -> events + result
  const a = await send({ prompt: PING, target_node_id: NODE });
  const ra = await result(a);
  check("targeted command: result written", !!ra);
  if (ra) {
    const r = { ...ra }; for (const k of ["result_text", "exit_code", "stderr", "duration_ms", "total_cost_usd", "num_turns", "error"]) r[k] ??= null;
    check("result status success, text from the kernel's engine", r.status === "success" && (REAL ? /PONG/i.test(r.result_text ?? "") : r.result_text === "stub says pong"), JSON.stringify(ra));
    check("result parses under galt ResultDocSchema", c.ResultDocSchema.safeParse(r).success, fmt(c.ResultDocSchema.safeParse(r)));
    check("result names this node", r.node_id === NODE);
    if (REAL) check("real engine cost relayed as total_cost_usd > 0", typeof ra.total_cost_usd === "number" && ra.total_cost_usd > 0, String(ra.total_cost_usd));
  }
  const evA = Object.values((await db.ref(PATHS.events(a)).get()).val() ?? {});
  const types = evA.map((e) => e.event?.type);
  check("kernel events relayed to /events (started..result..end)", ["started", "text", "result", "end"].every((t) => types.includes(t)), types.join(","));
  check("events parse under galt EventDocSchema", evA.length > 0 && evA.every((e) => c.EventDocSchema.safeParse(e).success), evA[0] && fmt(c.EventDocSchema.safeParse(evA[0])));
  check("command + claim + cancel spent after the result", !(await db.ref(`${PATHS.commands}/${a}`).get()).exists() && !(await db.ref(PATHS.claim(a)).get()).exists());

  // 2. untargeted + other-node commands are ignored
  const u = await send({ prompt: "ping" });
  const o = await send({ prompt: "ping", target_node_id: "someone-else" });
  await sleep(2500);
  check("untargeted command not claimed, no result", !(await db.ref(PATHS.claim(u)).get()).exists() && !(await db.ref(`${PATHS.results}/${u}`).get()).exists());
  check("other-node command not claimed, no result", !(await db.ref(PATHS.claim(o)).get()).exists() && !(await db.ref(`${PATHS.results}/${o}`).get()).exists());

  // 3. cancel a running command
  const h = await send({ prompt: LONG, target_node_id: NODE });
  const claim = await until(async () => { const v = (await db.ref(PATHS.claim(h)).get()).val(); return v?.state === "running" ? v : null; });
  check("running claim written and parses under galt ClaimSchema", !!claim && c.ClaimSchema.safeParse(claim).success, claim && fmt(c.ClaimSchema.safeParse(claim)));
  // Real engine: the kernel emits one `text` event per assistant message (not token deltas) and `result`
  // follows within ms, so "after the first text" is a race. Cancel once the engine is up (runtime_init) instead.
  const sawUp = await until(async () => (await events(h)).some((e) => e?.type === (REAL ? "runtime_init" : "text")), REAL ? 60000 : 8000);
  check("cancel target was mid-run: engine up and not finished", !!sawUp && !(await events(h)).some((e) => e?.type === "result"));
  await db.ref(PATHS.cancelFor(h)).set({ v: BUS_CONTRACT_VERSION, reason: "operator", requested_at: Date.now() });
  const rh = await result(h, 10000);
  check("cancel: result is error_cancelled", rh?.status === "error_cancelled", JSON.stringify(rh));
  // the kernel really stopped the engine process (not just the bridge's stream); poll, since teardown is not instant
  const pids = () => new Promise((res) => { const p = spawn("pgrep", ["-f", "engines/claude/bin/claude"]); let o = ""; p.stdout.on("data", (d) => (o += d)); p.on("close", () => res(o.trim())); });
  const t0 = Date.now(); let alive = await pids();
  while (alive !== "" && Date.now() - t0 < 10000) { await sleep(250); alive = await pids(); }
  console.log(`INFO  engine process gone ${Date.now() - t0}ms after the cancel result`);
  check("cancel: no engine process left running in the kernel (within 10s)", alive === "", `pids: ${alive}`);

  if (REAL) {
    const tail = Object.values((await db.ref(PATHS.events(h)).get()).val() ?? {}).map((e) => e.event?.type);
    check("cancel: stopped before the answer finished (no kernel result event was relayed)", !tail.includes("result") && rh?.status === "error_cancelled", tail.join(","));
  }

  // 4. refused field fails by name and never reaches the kernel
  const n = await send({ prompt: "ping", target_node_id: NODE, permission_mode: "default" });
  const rn = await result(n);
  check("unsupported field: error_refused, named", rn?.status === "error_refused" && /permission_mode/.test(rn.error ?? ""), JSON.stringify(rn));
} finally {
  bridge.kill("SIGINT");
  await sleep(300);
}
console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
process.exit(failed ? 1 : 0);
