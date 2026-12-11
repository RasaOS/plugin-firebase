import test from "node:test";
import assert from "node:assert/strict";
import { translate, galtNames } from "../src/translate.js";

const repos = { r1: "/work/r1" };
const base = { v: 1, prompt: "hi", repo_id: "r1", created_at: 1, target_node_id: "n" };

test("plain prompt maps to rasa.core.chat", () => {
  const { body } = translate({ ...base, model: "m", resume_from_session_id: "s1" }, { repos });
  assert.deepEqual(body, {
    v: "1.0", kind: "immediate", skill: "rasa.core.chat", permission: "non_interactive", engine: "claude",
    args: { prompt: "hi", cwd: "/work/r1", session_id: "s1", model: "m" },
  });
});
test("kind codex -> engine codex", () => {
  assert.equal(translate({ ...base, kind: "codex" }, { repos }).body.engine, "codex");
});
test("permission_mode / attachments / fields the kernel has no name for are refused by name", () => {
  for (const f of [{ permission_mode: "plan" }, { attachments: [{}] }, { canvas: true }, { elements: [{ name: "module-tasks", sha: "0".repeat(40) }] }, { not_a_galt_field: 1 }]) {
    const r = translate({ ...base, ...f }, { repos });
    assert.equal(r.refuse.status, "error_refused");
    assert.equal(r.refuse.code, "unsupported_field");
    assert.match(r.refuse.words, new RegExp(Object.keys(f)[0]));
  }
});
test("contract version mismatch fails closed", () => {
  assert.equal(translate({ ...base, v: 2 }, { repos }).refuse.code, "contract_mismatch");
});
test("unknown repo", () => {
  assert.equal(translate({ ...base, repo_id: "zz" }, { repos }).refuse.status, "error_unknown_repo");
});

test("kind script -> runner_kind and args -> script_args; galt's own names are not sent", () => {
  const { body } = translate({ ...base, kind: "script", script: "cleanup", args: ["--x"] }, { repos });
  assert.equal(body.runner_kind, "script");
  assert.deepEqual(body.script_args, ["--x"]);
  assert.equal(body.script, "cleanup");
  assert.equal(body.kind, "immediate");
  assert.equal(body.args.args, undefined);
});
test("galt v is the integer 1, the kernel's is the string \"1.0\"", () => {
  assert.equal(translate(base, { repos }).body.v, "1.0");
  assert.equal(translate({ ...base, v: "1.0" }, { repos }).refuse.code, "contract_mismatch");
});
test("galtNames says a kernel refusal in the sender's field names", () => {
  assert.equal(galtNames("unsupported fields: runner_kind, script_args, effort"), "kind, args, effort");
  assert.equal(galtNames("something else"), null);
});
