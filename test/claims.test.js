// P6-10: the two gaps the bridge README listed: untargeted claims (TASK-465) and a restart that lost work.
import test from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.js";

const ok = () => ({ events: [["text", { delta: "hi" }], ["result", { ok: true, value: { text: "hi", engine: "claude" } }], ["end", {}]] });
const hang = () => ({ hang: true, events: [["text", { delta: "working" }]] });
const untargeted = (h, extra = {}) => h.send({ prompt: "p", target_node_id: undefined, ...extra });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("untargeted commands are left alone by default", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    const id = await untargeted(h);
    await sleep(600);
    assert.equal(h.calls.posts.length, 0);
    assert.equal((await h.db.ref(`/commands/${id}`).get()).exists(), true, "still there for another node");
  } finally { await h.close(); }
});

test("with BRIDGE_CLAIM_UNTARGETED an untargeted command for a repo this kernel has is claimed and run", async () => {
  const h = await harness({ onSubmit: ok, claimUntargeted: true });
  try {
    const id = await untargeted(h);
    const res = await h.waitResult(id);
    assert.equal(res.status, "success");
    assert.equal(res.node_id, h.nodeId);
  } finally { await h.close(); }
});

test("untargeted: not claimed when the repo is unknown here or the scheduler placed it on another node", async () => {
  const h = await harness({ onSubmit: ok, claimUntargeted: true });
  try {
    const a = await untargeted(h, { repo_id: "someone-elses-repo" });
    const b = await untargeted(h, { routed: { node_id: "other-node", mode: "auto", why: "scored" } });
    await sleep(700);
    assert.equal(h.calls.posts.length, 0);
    for (const id of [a, b]) assert.equal((await h.db.ref(`/commands/${id}`).get()).exists(), true);
    const c = await untargeted(h, { routed: { node_id: h.nodeId, mode: "pin", why: "pinned here" } });
    assert.equal((await h.waitResult(c)).status, "success", "placed on this node: taken");
  } finally { await h.close(); }
});

test("single pickup: three nodes see an untargeted command, exactly one runs it", async () => {
  const h = await harness({ onSubmit: () => ({ events: [["text", { delta: "x" }], ["result", { ok: true, value: "x" }], ["end", {}]] }), claimUntargeted: true });
  try {
    await h.another({ id: `${h.nodeId}-b` });
    await h.another({ id: `${h.nodeId}-c` });
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push(await untargeted(h));
    const results = await Promise.all(ids.map((id) => h.waitResult(id)));
    assert.ok(results.every((r) => r.status === "success"));
    assert.equal(h.calls.posts.length, 5, "one kernel run per command, never two");
    assert.equal(new Set(results.map((r) => r.task_id)).size, 5);
  } finally { await h.close(); }
});

test("restart: a claim from an earlier boot in `running` ends error_interrupted and is not re-run", async () => {
  const h = await harness({ onSubmit: hang });
  try {
    const id = await h.send({ prompt: "long", resume_from_session_id: "sess-r" });
    await new Promise((r) => { const ref = h.db.ref(`/claims/${id}/state`); ref.on("value", (s) => { if (s.val() === "running") { ref.off(); r(); } }); });
    h.bridge.halt(); // killed: the claim stays
    assert.equal((await h.db.ref(`/claims/${id}`).get()).exists(), true);
    await h.another({ id: h.nodeId }); // the same node, a new boot
    const res = await h.waitResult(id);
    assert.equal(res.status, "error_interrupted");
    assert.equal(res.session_id, "sess-r");
    assert.equal(res.interruption.by, "crash");
    assert.equal(res.interruption.next, "reported");
    assert.match(res.error, /restarted/);
    assert.equal(h.calls.posts.length, 1, "not re-run");
    assert.equal((await h.db.ref(`/claims/${id}`).get()).exists(), false);
    assert.equal((await h.db.ref(`/commands/${id}`).get()).exists(), false);
  } finally { await h.close(); }
});

test("restart: a `waiting` claim from an earlier boot is released and the command runs", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    h.bridge.halt();
    const id = h.db.ref("/commands").push().key;
    await h.db.ref(`/claims/${id}`).set({ v: 1, node_id: h.nodeId, boot_id: "old-boot", claimed_at: Date.now(), state: "waiting", session_id: "s-w" });
    await h.db.ref(`/commands/${id}`).set({ v: 1, repo_id: "r1", created_at: Date.now(), target_node_id: h.nodeId, prompt: "go" });
    await h.another({ id: h.nodeId });
    const res = await h.waitResult(id);
    assert.equal(res.status, "success");
    assert.equal(h.calls.posts.length, 1);
  } finally { await h.close(); }
});

test("restart: another node's claims are never touched", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    const id = h.db.ref("/commands").push().key;
    await h.db.ref(`/claims/${id}`).set({ v: 1, node_id: "some-other-node", boot_id: "b", claimed_at: Date.now(), state: "running", session_id: "s" });
    await h.another({ id: `${h.nodeId}-fresh` });
    await sleep(400);
    assert.equal((await h.db.ref(`/claims/${id}`).get()).exists(), true);
    assert.equal((await h.db.ref(`/results/${id}`).get()).exists(), false);
  } finally { await h.close(); }
});
