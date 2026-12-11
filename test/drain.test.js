// R7 C1: SIGTERM drain, the Firebase check in the heartbeat, a revoked token. Fake kernel + the RTDB emulator.
import test from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.js";

const done = () => ({ events: [["text", { delta: "ok" }], ["result", { ok: true, value: { text: "ok" } }], ["end", {}]] });
const running = (h, id) => new Promise((r) => { const ref = h.db.ref(`/claims/${id}/state`); ref.on("value", (s) => { if (s.val() === "running") { ref.off(); r(); } }); });

test("drain waits for a turn in flight, refuses new commands meanwhile, and leaves nothing running", async () => {
  let plan;
  const h = await harness({ onSubmit: () => (plan = { hang: true, events: [["text", { delta: "working" }]] }) });
  try {
    const id = await h.send({ prompt: "slow" });
    await running(h, id);
    assert.equal(h.bridge.snapshot().inFlight, 1);
    const drained = h.bridge.drain(8000);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(h.bridge.snapshot().draining, true);
    // a command that arrives while draining is not picked up
    const late = await h.send({ prompt: "late" });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal((await h.db.ref(`/claims/${late}`).get()).exists(), false, "a draining bridge does not claim");
    assert.equal(h.calls.posts.length, 1);
    // the turn finishes: drain returns 0 left
    plan.events.push(["result", { ok: true, value: { text: "done" } }], ["end", {}]);
    plan.kick?.();
    assert.equal(await drained, 0);
    assert.equal((await h.waitResult(id)).status, "success");
  } finally { await h.close(); }
});

test("drain gives up at the deadline and leaves the claim running for the next boot", async () => {
  const h = await harness({ onSubmit: () => ({ hang: true, events: [["text", { delta: "stuck" }]] }) });
  try {
    const id = await h.send({ prompt: "never ends" });
    await running(h, id);
    const t0 = Date.now();
    const left = await h.bridge.drain(600);
    assert.equal(left, 1);
    assert.ok(Date.now() - t0 >= 550 && Date.now() - t0 < 3000);
    assert.equal((await h.db.ref(`/claims/${id}/state`).get()).val(), "running", "the claim stays for recoverClaims");
  } finally { await h.close(); }
});

test("stop marks the node offline", async () => {
  const h = await harness({ onSubmit: done });
  try {
    assert.equal((await h.db.ref(`/nodes/${h.nodeId}/presence/online`).get()).val(), true);
    await h.bridge.stop();
    assert.equal((await h.db.ref(`/nodes/${h.nodeId}/presence/online`).get()).val(), false);
  } finally { await h.close(); }
});

test("the heartbeat's Firebase check: a presence write that never completes makes the bridge not-firebaseOk, then it recovers", async () => {
  const h = await harness({ onSubmit: done, heartbeatMs: 3_600_000 });
  try {
    assert.equal(h.bridge.snapshot().firebaseOk, true);
    h.bridge.firebaseTimeoutMs = 150;
    const hang = { update: () => new Promise(() => {}), set: () => new Promise(() => {}) };
    await h.bridge.beat(hang, hang);
    const s = h.bridge.snapshot();
    assert.equal(s.firebaseOk, false);
    assert.match(s.firebaseError, /no answer from Firebase/);
    // the real refs work again
    await h.bridge.beat(h.db.ref(`/nodes/${h.nodeId}/presence`), h.db.ref(`/nodes/${h.nodeId}/runtime`));
    assert.equal(h.bridge.snapshot().firebaseOk, true);
  } finally { await h.close(); }
});

test("a token the kernel starts refusing makes the node offline and the snapshot say so; a 404 whoami does not", async () => {
  const h = await harness({ onSubmit: done, heartbeatMs: 3_600_000 });
  const pres = () => h.db.ref(`/nodes/${h.nodeId}/presence`);
  const run = () => h.db.ref(`/nodes/${h.nodeId}/runtime`);
  try {
    await h.bridge.beat(pres(), run());
    assert.equal(h.bridge.snapshot().tokenOk, true);
    h.state.whoami = 401;
    await h.bridge.beat(pres(), run());
    assert.equal(h.bridge.snapshot().tokenOk, false);
    assert.equal((await h.db.ref(`/nodes/${h.nodeId}/presence/online`).get()).val(), false);
    h.state.whoami = 404;
    await h.bridge.beat(pres(), run());
    assert.equal(h.bridge.snapshot().tokenOk, true);
    assert.equal((await h.db.ref(`/nodes/${h.nodeId}/presence/online`).get()).val(), true);
  } finally { await h.close(); }
});
