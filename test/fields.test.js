// TASK-466: each galt Command field, through the bridge, on the RTDB emulator.
// Mapped fields reach the kernel under the kernel's name; a field the kernel refuses by name
// comes back as error_refused naming the galt field; a field the bridge refuses never reaches
// the kernel. A sample for every CommandSchema key is checked against galt's own schema.
import test from "node:test";
import assert from "node:assert/strict";
import { galt as c } from "../src/contract.js";
import { FIELDS } from "../src/fields.js";
import { harness } from "./harness.js";
import { SAMPLE } from "./samples.js";

const hasSample = (f) => SAMPLE[f] !== undefined;
const KERNEL_NAME = (f) => (f === "args" ? "script_args" : f === "kind" ? "runner_kind" : f);
// what the real kernel does today (core/src/contracts/schemas.ts CARRIED_COMMAND_FIELDS): carries
// origin/author/trace, refuses every other generic field by name before running anything.
const KERNEL_CARRIES = new Set(["origin", "author", "trace"]);

function kernelLike(body, id) {
  const refused = Object.keys(body).filter((k) => FIELDS_KERNEL.has(k) && !KERNEL_CARRIES.has(k));
  if (refused.length) {
    return { events: [["result", { ok: false, error: { code: "unsupported_field", message: `unsupported field${refused.length > 1 ? "s" : ""}: ${refused.join(", ")}` } }], ["end", {}]] };
  }
  return { events: [["started", {}], ["result", { ok: true, value: { text: "done" } }], ["end", {}]] };
}
const FIELDS_KERNEL = new Set(Object.values(FIELDS).filter((f) => f.how === "forward").map((f) => f.to).concat("runner_kind"));

const h = await harness({ onSubmit: kernelLike });
test.after(() => h.close());

const forwarded = Object.keys(FIELDS).filter((f) => FIELDS[f].how === "forward" || f === "kind");
const refused = Object.keys(FIELDS).filter((f) => FIELDS[f].how === "refuse");

test("the samples are valid galt Command fields", () => {
  for (const f of [...forwarded, ...refused].filter(hasSample)) {
    const r = c.CommandSchema.safeParse({ v: c.BUS_CONTRACT_VERSION, prompt: "p", repo_id: "r1", created_at: 1, [f]: SAMPLE[f] });
    assert.ok(r.success, `${f}: ${JSON.stringify(r.error?.issues)}`);
  }
});

for (const f of forwarded.filter(hasSample)) {
  test(`${f}: reaches the kernel as ${KERNEL_NAME(f)}; the kernel's answer decides`, async () => {
    h.calls.posts.length = 0;
    {
      const id = await h.send({ prompt: "x", [f]: SAMPLE[f] });
      const res = await h.waitResult(id);
      assert.equal(h.calls.posts.length, 1, "the kernel was asked exactly once");
      assert.deepEqual(h.calls.posts[0][KERNEL_NAME(f)], SAMPLE[f], "carried unchanged under the kernel name");
      if (f === "args") assert.equal(h.calls.posts[0].args.args, undefined, "galt args is not sent as the kernel's args");
      if (f === "kind") assert.equal(h.calls.posts[0].kind, "immediate", "the kernel's own kind is untouched");
      if (KERNEL_CARRIES.has(f)) {
        assert.equal(res.status, "success");
      } else {
        assert.equal(res.status, "error_refused");
        assert.equal(res.error, `unsupported_field: this kernel node cannot honour: ${f}`, "named in galt's own field name");
      }
    }
  });
}

for (const f of refused.filter(hasSample)) {
  test(`${f}: refused by name by the bridge, never sent to the kernel`, async () => {
    h.calls.posts.length = 0;
    {
      const id = await h.send({ prompt: "x", [f]: SAMPLE[f] });
      const res = await h.waitResult(id);
      assert.equal(res.status, "error_refused");
      assert.equal(res.error, `unsupported_field: this kernel node cannot honour: ${f}`);
      assert.equal(h.calls.posts.length, 0);
    }
  });
}

test("a field galt's CommandSchema does not have is refused, not dropped", async () => {
  h.calls.posts.length = 0;
  {
    const res = await h.waitResult(await h.send({ prompt: "x", brand_new_field: 1 }));
    assert.equal(res.status, "error_refused");
    assert.match(res.error, /cannot honour: brand_new_field/);
    assert.equal(h.calls.posts.length, 0);
  }
});

test("two refused fields from the kernel are both named, renamed fields in galt's names", async () => {
  h.calls.posts.length = 0;
  {
    const res = await h.waitResult(await h.send({ prompt: "x", kind: "script", script: "cleanup", args: ["--dry"] }));
    assert.equal(res.status, "error_refused");
    assert.deepEqual(res.error.replace("unsupported_field: this kernel node cannot honour: ", "").split(", ").sort(), ["args", "kind", "script"]);
    assert.deepEqual([h.calls.posts[0].runner_kind, h.calls.posts[0].script_args], ["script", ["--dry"]]);
  }
});

test("the mapped fields (prompt, repo, model, resume, kind claude/codex) are honoured, and v 1 reaches the kernel as \"1.0\"", async () => {
  h.calls.posts.length = 0;
  {
    for (const kind of [undefined, "claude", "codex"]) {
      const res = await h.waitResult(await h.send({ prompt: "hello", model: "m1", resume_from_session_id: "s9", name: "label", kind }));
      assert.equal(res.status, "success");
    }
    const [a, b, d] = h.calls.posts;
    for (const p of [a, b, d]) {
      assert.equal(p.v, "1.0");
      assert.deepEqual(p.args, { prompt: "hello", cwd: "/work/r1", model: "m1", session_id: "s9" });
      assert.equal(p.runner_kind, undefined);
      assert.equal(p.name, undefined);
    }
    assert.deepEqual([a.engine, b.engine, d.engine], ["claude", "claude", "codex"]);
  }
});
