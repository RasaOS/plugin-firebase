import test from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.js";

const ok = () => ({ events: [["runtime_init", {}], ["text", { delta: "po" }], ["text", { delta: "ng" }], ["result", { ok: true, value: { text: "pong", engine: "claude" } }], ["end", {}]] });

test("node heartbeat is honest: online, no capabilities, no net", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    const info = (await h.db.ref(`/nodes/${h.nodeId}/info`).get()).val();
    assert.equal(info.node_id, h.nodeId);
    assert.match(info.hostname, /-kernel$/);
    assert.equal(info.capabilities ?? null, null); // RTDB drops empty arrays
    assert.equal(info.net, undefined);
    assert.equal((await h.db.ref(`/nodes/${h.nodeId}/presence/online`).get()).val(), true);
  } finally { await h.close(); }
});

test("targeted plain prompt runs to completion: claim, events, result, command spent", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    const id = await h.send({ prompt: "ping", resume_from_session_id: "sess-1", model: "m1" });
    const res = await h.waitResult(id);
    assert.equal(res.status, "success");
    assert.equal(res.result_text, "pong");
    assert.equal(res.node_id, h.nodeId);
    assert.equal(res.session_id, "sess-1");
    assert.equal(h.calls.posts[0].skill, "rasa.core.chat");
    assert.deepEqual(h.calls.posts[0].args, { prompt: "ping", cwd: "/work/r1", session_id: "sess-1", model: "m1" });
    const evs = Object.values((await h.db.ref(`/events/${id}`).get()).val());
    assert.equal(evs.length, 5);
    assert.equal((await h.db.ref(`/commands/${id}`).get()).exists(), false);
    assert.equal((await h.db.ref(`/claims/${id}`).get()).exists(), false);
  } finally { await h.close(); }
});

test("a cancel stops a running command: DELETE reaches the kernel, result is error_cancelled", async () => {
  const h = await harness({ onSubmit: () => ({ hang: true, events: [["text", { delta: "thinking" }]] }) });
  try {
    const id = await h.send({ prompt: "long" });
    await new Promise((r) => { const ref = h.db.ref(`/claims/${id}/state`); ref.on("value", (s) => { if (s.val() === "running") { ref.off(); r(); } }); });
    await h.db.ref(`/cancel/${id}`).set({ v: 1, requested_at: Date.now(), reason: "operator" });
    const res = await h.waitResult(id);
    assert.equal(res.status, "error_cancelled");
    assert.equal(res.cancel_reason, "operator");
    assert.equal(h.calls.deletes.length, 1);
    assert.equal((await h.db.ref(`/cancel/${id}`).get()).exists(), false);
  } finally { await h.close(); }
});

test("unsupported permission_mode / canvas: targeted command fails with a named error and never reaches the kernel", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    for (const extra of [{ canvas: true }, { permission_mode: "plan" }]) {
      const id = await h.send({ prompt: "x", ...extra });
      const res = await h.waitResult(id);
      assert.equal(res.status, "error_refused");
      assert.match(res.error, /^unsupported_field: /);
    }
    assert.equal(h.calls.posts.length, 0);
  } finally { await h.close(); }
});

test("untargeted and other-node commands are not claimed", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    const a = await h.send({ prompt: "x", target_node_id: undefined });
    const b = await h.send({ prompt: "x", target_node_id: "someone-else" });
    await new Promise((r) => setTimeout(r, 400));
    for (const id of [a, b]) {
      assert.equal((await h.db.ref(`/claims/${id}`).get()).exists(), false);
      assert.equal((await h.db.ref(`/commands/${id}`).get()).exists(), true);
    }
    assert.equal(h.calls.posts.length, 0);
  } finally { await h.close(); }
});

test("bus contract mismatch fails closed", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    const id = await h.send({ prompt: "x", v: 2 });
    const res = await h.waitResult(id);
    assert.equal(res.status, "error_refused");
    assert.match(res.error, /^contract_mismatch/);
    assert.equal(h.calls.posts.length, 0);
  } finally { await h.close(); }
});

test("kernel-reported failure becomes error_runner_failed", async () => {
  const h = await harness({ onSubmit: () => ({ events: [["result", { ok: false, error: { code: "boom", message: "engine died" } }], ["end", {}]] }) });
  try {
    const res = await h.waitResult(await h.send({ prompt: "x" }));
    assert.equal(res.status, "error_runner_failed");
    assert.match(res.error, /boom/);
  } finally { await h.close(); }
});

test("heartbeat writes /runtime and follows the kernel's health: degraded or down is not online", async () => {
  const h = await harness({ onSubmit: ok, heartbeatMs: 60 });
  const online = () => h.db.ref(`/nodes/${h.nodeId}/presence/online`).get().then((s) => s.val());
  const until = async (want) => { for (let i = 0; i < 60; i++) { if ((await online()) === want) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
  try {
    const rt = (await h.db.ref(`/nodes/${h.nodeId}/runtime`).get()).val();
    assert.ok(rt.refreshed_at > 0 && rt.free_memory_mb > 0);
    h.state.health = { ...h.state.health, status: "degraded" };
    assert.ok(await until(false), "degraded kernel must read offline");
    h.state.health = null; // gateway answers 503
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await online(), false);
    h.state.health = { status: "ok", engines: [] };
    assert.ok(await until(true), "recovers when the kernel is ok again");
  } finally { await h.close(); }
});

test("node info reports the engines the kernel says are hot, and its claude version", async () => {
  const h = await harness({ onSubmit: ok });
  try {
    const info = (await h.db.ref(`/nodes/${h.nodeId}/info`).get()).val();
    assert.deepEqual(info.available_agents, ["claude"]);
    assert.equal(info.claude_version, "2.1.286");
  } finally { await h.close(); }
});

test("the engine's cost event lands in the result as total_cost_usd", async () => {
  const h = await harness({ onSubmit: () => ({ events: [["text", { delta: "hi" }], ["result", { ok: true, value: { text: "hi" } }], ["cost", { actual: 0.0851 }], ["end", {}]] }) });
  try {
    const res = await h.waitResult(await h.send({ prompt: "x" }));
    assert.equal(res.status, "success");
    assert.equal(res.total_cost_usd, 0.0851);
  } finally { await h.close(); }
});
