// Pure tests: a fake bridge and a fake kernel, no emulator. The emulator-backed drain/health test is test/drain.test.js.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { statusBody, StatusReporter, healthServer } from "../src/status.js";

const good = { nodeId: "n1", kernelOk: true, tokenOk: true, firebaseOk: true, firebaseError: null, inFlight: 2, claimed: 2, version: "0.3.0", draining: false };

test("statusBody: connected only when kernel, token and Firebase are fine", () => {
  const b = statusBody(good);
  assert.equal(b.state, "connected");
  assert.equal(b.last_error, null);
  assert.equal(b.remote_id, "n1");
  assert.equal(b.in_flight, 2);
});

test("statusBody: each failure is degraded and names its reason", () => {
  assert.match(statusBody({ ...good, kernelOk: false }).last_error, /health/);
  assert.match(statusBody({ ...good, firebaseOk: false, firebaseError: "no answer from Firebase in 5000 ms" }).last_error, /Firebase.*no answer/);
  const t = statusBody({ ...good, tokenOk: false });
  assert.equal(t.state, "degraded");
  assert.match(t.last_error, /refused the service token/);
  // the token is the reason even when the kernel is also down
  assert.match(statusBody({ ...good, tokenOk: false, kernelOk: false }).last_error, /token/);
});

test("statusBody: an explicit state (disconnected on shutdown) wins", () => assert.equal(statusBody(good, "disconnected").state, "disconnected"));

async function fakeKernel(status = 200) {
  const got = [];
  const srv = http.createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { got.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b || "{}") }); res.writeHead(status).end("{}"); });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return { got, url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((r) => { srv.close(r); srv.closeAllConnections?.(); }) };
}

test("StatusReporter posts to /v1/cluster/connections/<plugin>/status with the bearer token, on start and every interval", async () => {
  const k = await fakeKernel();
  const rep = new StatusReporter({ bridge: { snapshot: () => good }, gateway: k.url, plugin: "rasa.module.firebase", token: "tok", everyMs: 40 });
  rep.start();
  for (const t0 = Date.now(); k.got.length < 3 && Date.now() - t0 < 5000;) await new Promise((r) => setTimeout(r, 20));
  rep.stop();
  await k.close();
  assert.ok(k.got.length >= 3, `expected a report on start and each interval, got ${k.got.length}`);
  assert.equal(k.got[0].url, "/v1/cluster/connections/rasa.module.firebase/status");
  assert.equal(k.got[0].auth, "Bearer tok");
  assert.equal(k.got[0].body.state, "connected");
});

test("StatusReporter.send('disconnected') reports disconnected; a kernel that is down or refuses does not throw", async () => {
  const k = await fakeKernel(401);
  const logs = [];
  const rep = new StatusReporter({ bridge: { snapshot: () => good }, gateway: k.url, plugin: "p", token: "t", log: (m) => logs.push(m) });
  const r = await rep.send("disconnected");
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
  assert.equal(k.got[0].body.state, "disconnected");
  assert.ok(logs.some((l) => /refused: kernel answered 401/.test(l)));
  await rep.send(); await rep.send();
  assert.equal(logs.length, 1, "a repeated refusal is logged once, not every 30 s");
  await k.close();
  const down = new StatusReporter({ bridge: { snapshot: () => good }, gateway: "http://127.0.0.1:1", plugin: "p", token: "t", log: () => {} });
  assert.deepEqual((await down.send()).ok, false);
});

test("GET /health is 200 only when connected and not draining; 503 carries the reason", async () => {
  let snap = good;
  const srv = await healthServer({ snapshot: () => snap }, { port: 0, host: "127.0.0.1" });
  const url = `http://127.0.0.1:${srv.address().port}/health`;
  try {
    assert.equal((await fetch(url)).status, 200);
    snap = { ...good, firebaseOk: false, firebaseError: "no answer" };
    const bad = await fetch(url);
    assert.equal(bad.status, 503);
    assert.match((await bad.json()).last_error, /Firebase/);
    snap = { ...good, draining: true };
    const dr = await fetch(url);
    assert.equal(dr.status, 503);
    assert.equal((await dr.json()).last_error, "draining");
    assert.equal((await fetch(url.replace("/health", "/other"))).status, 404);
  } finally { srv.close(); srv.closeAllConnections?.(); }
});
