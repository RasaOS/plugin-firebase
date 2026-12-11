// Validates what the bridge writes against the pinned bus contract in vendor/bus-contract/.
import test from "node:test";
import assert from "node:assert/strict";
import { BUS_CONTRACT_VERSION, PATHS, galt as c } from "../src/contract.js";
import { FIELDS } from "../src/fields.js";
import { harness } from "./harness.js";

const fmt = (p) => JSON.stringify(p.error?.issues);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("the bridge's version and paths are galt's own", () => {
  assert.equal(typeof BUS_CONTRACT_VERSION, "number");
  assert.equal(BUS_CONTRACT_VERSION, c.BUS_CONTRACT_VERSION);
  assert.equal(PATHS.commands, c.PATHS.commands);
  assert.equal(PATHS.claim("t1"), "/claims/t1");
  assert.equal(PATHS.nodeInfo("n"), "/nodes/n/info");
  assert.equal(PATHS.nodePresence("n"), "/nodes/n/presence");
  assert.equal(PATHS.nodeRuntime("n"), "/nodes/n/runtime");
  assert.equal(PATHS.events("t1"), "/events/t1");
});

test("every galt CommandSchema key is mapped or refused, and nothing else is in the table", () => {
  const known = Object.keys(c.CommandSchema.shape).sort();
  assert.deepEqual(Object.keys(FIELDS).sort(), known);
});

test("node info, presence, claim (waiting+running), result and events parse under galt's schemas", async () => {
  const h = await harness({ onSubmit: () => ({ hang: true, events: [["text", { delta: "pong" }]] }) });
  try {
    const info = (await h.db.ref(PATHS.nodeInfo(h.nodeId)).get()).val();
    assert.ok(c.NodeInfoSchema.safeParse(info).success, fmt(c.NodeInfoSchema.safeParse(info)));
    const pres = (await h.db.ref(PATHS.nodePresence(h.nodeId)).get()).val();
    assert.ok(c.NodePresenceSchema.safeParse(pres).success, fmt(c.NodePresenceSchema.safeParse(pres)));

    const rt = (await h.db.ref(PATHS.nodeRuntime(h.nodeId)).get()).val();
    assert.ok(c.NodeRuntimeSchema.safeParse(rt).success, fmt(c.NodeRuntimeSchema.safeParse(rt)));

    const taskId = await h.send({ prompt: "ping" });
    let claim;
    for (let i = 0; i < 100 && claim?.state !== "running"; i++) {
      await sleep(30);
      claim = (await h.db.ref(PATHS.claim(taskId)).get()).val() ?? claim;
    }
    assert.equal(claim?.state, "running");
    assert.ok(c.ClaimSchema.safeParse(claim).success, fmt(c.ClaimSchema.safeParse(claim)));
    assert.equal(claim.v, BUS_CONTRACT_VERSION);

    await h.db.ref(PATHS.cancelFor(taskId)).set({ v: BUS_CONTRACT_VERSION, reason: "operator", requested_at: Date.now() });
    const res = await h.waitResult(taskId);
    // RTDB drops null fields on write, for galt's own router as much as for this bridge;
    // restore them as a reader of the bus does before parsing.
    for (const k of ["result_text", "exit_code", "stderr", "duration_ms", "total_cost_usd", "num_turns", "error"]) res[k] ??= null;
    const p = c.ResultDocSchema.safeParse(res);
    assert.ok(p.success, fmt(p));
    const evs = Object.values((await h.db.ref(PATHS.events(taskId)).get()).val());
    for (const e of evs) assert.ok(c.EventDocSchema.safeParse(e).success, fmt(c.EventDocSchema.safeParse(e)));
  } finally { await h.close(); }
});
