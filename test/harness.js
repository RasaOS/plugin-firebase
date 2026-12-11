// Test rig: a fake kernel gateway (POST/stream/DELETE /v1/commands) + the RTDB
// emulator (FIREBASE_DATABASE_EMULATOR_HOST, set by `firebase emulators:exec`).
import http from "node:http";
import { initializeApp, getApps } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { Bridge } from "../src/bridge.js";

let n = 0;
const OK_HEALTH = { status: "ok", primitives: {}, engines: [{ name: "claude", hot: true, version: "2.1.286" }, { name: "codex", hot: false, version: null }] };

export async function harness({ onSubmit, repos = { r1: "/work/r1" }, heartbeatMs, claimUntargeted = false }) {
  const state = { health: OK_HEALTH, whoami: 404 }; // 404: the fake has no identity; set 401 to play a revoked token
  const calls = { posts: [], deletes: [] };
  const streams = new Map();
  const srv = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/v1/health") {
      if (state.health === null) return res.writeHead(503).end();
      return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(state.health));
    }
    if (req.method === "GET" && req.url === "/v1/whoami") return res.writeHead(state.whoami).end("{}");
    const m = req.url.match(/^\/v1\/commands(?:\/([a-z0-9]+)(\/stream)?)?$/);
    if (req.method === "POST" && !m?.[1]) {
      let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
        const body = JSON.parse(b); const id = `k${(++n).toString(16).padStart(23, "0")}`;
        calls.posts.push(body);
        streams.set(id, onSubmit(body, id));
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ task_id: id, stream_url: `/v1/commands/${id}/stream` }));
      });
    } else if (req.method === "GET" && m?.[2]) {
      const plan = streams.get(m[1]);
      res.writeHead(200, { "content-type": "text/event-stream" });
      let i = 0;
      const send = () => {
        if (res.destroyed) return;
        if (plan.hang && i >= plan.events.length) { plan.res = res; return; }
        if (i >= plan.events.length) return res.end();
        const [ev, data] = plan.events[i++];
        res.write(`id: ${i}\nevent: ${ev}\ndata: ${JSON.stringify({ type: ev, ...data })}\n\n`);
        setTimeout(send, 5);
      };
      plan.res = res; plan.kick = send; send();
    } else if (req.method === "DELETE" && m?.[1]) {
      calls.deletes.push(m[1]);
      const plan = streams.get(m[1]);
      plan?.res?.write(`event: end\ndata: ${JSON.stringify({ type: "end" })}\n\n`);
      plan?.res?.end();
      res.writeHead(202).end();
    } else res.writeHead(404).end();
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  if (!getApps().length) initializeApp({ projectId: "demo-bridge", databaseURL: "https://demo-bridge-default-rtdb.firebaseio.com" });
  const db = getDatabase();
  await db.ref().set(null);
  const nodeId = `kernel-test-${n}`;
  const gateway = `http://127.0.0.1:${srv.address().port}`;
  const bridge = new Bridge({ db, gateway, nodeId, repos, heartbeatMs, claimUntargeted });
  await bridge.start();
  const others = [];
  return {
    db, nodeId, calls, bridge, state, gateway,
    // Another bridge on the same kernel and bus: a peer node, or (same id) a restart of this one.
    async another({ id = `${nodeId}-peer`, claimUntargeted: cu = claimUntargeted, bridgeRepos = repos } = {}) {
      const b = new Bridge({ db, gateway, nodeId: id, repos: bridgeRepos, heartbeatMs, claimUntargeted: cu });
      others.push(b);
      await b.start();
      return b;
    },
    async send(extra, id = db.ref("/commands").push().key) {
      const doc = { v: 1, repo_id: "r1", created_at: Date.now(), target_node_id: nodeId, ...extra };
      for (const k of Object.keys(doc)) if (doc[k] === undefined) delete doc[k];
      await db.ref(`/commands/${id}`).set(doc);
      return id;
    },
    async waitResult(id, ms = 5000) {
      return new Promise((resolve, reject) => {
        const ref = db.ref(`/results/${id}`);
        const t = setTimeout(() => { ref.off(); reject(new Error("no result")); }, ms);
        ref.on("value", (s) => { if (s.exists()) { clearTimeout(t); ref.off(); resolve(s.val()); } });
      });
    },
    async close() { for (const o of others) await o.stop().catch(() => {}); await bridge.stop().catch(() => {}); const closed = new Promise((r) => srv.close(r)); srv.closeAllConnections?.(); await closed; },
  };
}
