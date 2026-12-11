import http from "node:http";

// Reports this bridge to the kernel's cluster page: POST /v1/cluster/connections/<plugin>/status every 30 s and once
// more on the way out. The body is what the Cluster page shows; `state` is the card colour.
//   connected     the kernel is healthy, its token is accepted and Firebase answered
//   degraded      something is wrong and `last_error` says what (kernel not ok, token refused, Firebase unreachable)
//   disconnected  the bridge is stopping (sent on SIGTERM, so the card goes red at once instead of after the timeout)
export const STATUS_EVERY_MS = 30_000;

// bridge.snapshot() -> { kernelOk, tokenOk, firebaseOk, firebaseError, nodeId, inFlight, claimed, version, draining }
export function statusBody(s, state) {
  let st = state;
  let lastError = null;
  if (!state) {
    if (s.tokenOk === false) { st = "degraded"; lastError = "the kernel refused the service token (revoked or expired): mint a new one"; }
    else if (!s.kernelOk) { st = "degraded"; lastError = "the kernel's /v1/health is not ok"; }
    else if (!s.firebaseOk) { st = "degraded"; lastError = `Firebase is not answering${s.firebaseError ? `: ${s.firebaseError}` : ""}`; }
    else st = "connected";
  }
  return {
    state: st,
    remote_id: s.nodeId,
    in_flight: s.inFlight,
    claimed: s.claimed,
    last_error: lastError,
    version: s.version,
    draining: s.draining === true,
    at: Date.now(),
  };
}

export class StatusReporter {
  constructor({ bridge, gateway, plugin, token, log = () => {}, everyMs = STATUS_EVERY_MS, fetchImpl = fetch }) {
    this.bridge = bridge;
    this.url = `${gateway.replace(/\/$/, "")}/v1/cluster/connections/${encodeURIComponent(plugin)}/status`;
    this.token = token;
    this.log = log;
    this.everyMs = everyMs;
    this.fetch = fetchImpl;
    this.timer = null;
    this.lastOk = null;
  }

  async send(state) {
    const body = statusBody(this.bridge.snapshot(), state);
    try {
      const res = await this.fetch(this.url, {
        method: "POST",
        headers: { "content-type": "application/json", ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(5000),
      });
      const ok = res.ok;
      if (ok !== this.lastOk) this.log(ok ? "status report accepted by the kernel" : `status report refused: kernel answered ${res.status}`);
      this.lastOk = ok;
      return { ok, status: res.status, body };
    } catch (e) {
      if (this.lastOk !== false) this.log(`status report failed: ${e?.message ?? e}`);
      this.lastOk = false;
      return { ok: false, status: 0, body };
    }
  }

  start() {
    this.send().catch(() => {});
    this.timer = setInterval(() => this.send().catch(() => {}), this.everyMs);
    this.timer.unref?.();
  }

  stop() { clearInterval(this.timer); this.timer = null; }
}

// GET /health: 200 only when the kernel AND Firebase answer (the sidecar's own check, what the plugin descriptor's
// health_url and the compose healthcheck point at). 503 with the reason otherwise.
export function healthServer(bridge, { port, host = "0.0.0.0" }) {
  const srv = http.createServer((req, res) => {
    if (req.method !== "GET" || req.url !== "/health") return res.writeHead(404).end();
    const b = statusBody(bridge.snapshot());
    const ok = b.state === "connected" && !b.draining;
    res.writeHead(ok ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok, state: b.state, last_error: b.draining ? "draining" : b.last_error }));
  });
  return new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(port, host, () => resolve(srv)); });
}
