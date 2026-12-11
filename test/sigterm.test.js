// R7 C1: the real process. src/main.js against the RTDB emulator and a fake kernel: it reports connected, then SIGTERM
// makes it report disconnected, mark the node offline and exit 0 well inside docker's grace period.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { initializeApp, getApps } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";

test("SIGTERM: report disconnected, node offline, exit 0; /health is 200 while up", async () => {
  const reports = [];
  const kernel = http.createServer((req, res) => {
    if (req.url === "/v1/health") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ status: "ok", engines: [] }));
    if (req.url === "/v1/whoami") return res.writeHead(200).end("{}");
    if (req.method === "POST" && req.url.startsWith("/v1/cluster/connections/")) {
      let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { reports.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) }); res.writeHead(204).end(); });
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => kernel.listen(0, "127.0.0.1", r));
  if (!getApps().length) initializeApp({ projectId: "demo-bridge", databaseURL: "https://demo-bridge-default-rtdb.firebaseio.com" });
  const db = getDatabase();
  const node = `sigterm-${process.pid}`;
  const child = spawn(process.execPath, ["src/main.js"], {
    env: { ...process.env, KERNEL_URL: `http://127.0.0.1:${kernel.address().port}`, KERNEL_TOKEN: "tok", BRIDGE_NODE_ID: node, BRIDGE_REPOS: "{}", BRIDGE_HEALTH_PORT: "18081", BRIDGE_DRAIN_S: "5" },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let err = ""; child.stderr.on("data", (d) => (err += d));
  const exited = new Promise((r) => child.on("exit", (code, sig) => r({ code, sig })));
  try {
    const t0 = Date.now();
    while (!reports.some((r) => r.body.state === "connected")) {
      if (Date.now() - t0 > 20000) assert.fail(`no connected report; stderr: ${err}`);
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(reports[0].url, "/v1/cluster/connections/rasa.module.firebase/status");
    assert.equal(reports[0].auth, "Bearer tok");
    assert.equal(reports[0].body.remote_id, node);
    assert.equal((await fetch("http://127.0.0.1:18081/health")).status, 200);
    assert.equal((await db.ref(`/nodes/${node}/presence/online`).get()).val(), true);
    const killed = Date.now();
    child.kill("SIGTERM");
    const { code } = await exited;
    assert.equal(code, 0, `stderr: ${err}`);
    assert.ok(Date.now() - killed < 8000, "exits inside the grace period");
    assert.equal(reports.at(-1).body.state, "disconnected");
    assert.equal((await db.ref(`/nodes/${node}/presence/online`).get()).val(), false);
  } finally { child.kill("SIGKILL"); kernel.close(); kernel.closeAllConnections?.(); }
});
