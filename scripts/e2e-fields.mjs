// TASK-466: the bridge process (src/main.js) against a REAL kernel gateway + core + bus + redis and
// the RTDB emulator: every galt Command field with a sample goes through, and the kernel's own
// answer is checked. Needs no engine: the kernel refuses by name before any engine is touched.
// Run:  KERNEL_URL=http://127.0.0.1:23001 BRIDGE_REPOS='{"r1":"/abs/ws"}' \
//       firebase emulators:exec --only database --project demo-bridge "node scripts/e2e-fields.mjs"
import { spawn } from "node:child_process";
import { initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { PATHS, BUS_CONTRACT_VERSION } from "../src/contract.js";
import { FIELDS } from "../src/fields.js";
import { SAMPLE } from "../test/samples.js";

const NODE = "kernel-e2e-fields";
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + detail}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
initializeApp({ projectId: "demo-bridge", databaseURL: "https://demo-bridge-default-rtdb.firebaseio.com" });
const db = getDatabase();
await db.ref().set(null);
const bridge = spawn("node", ["src/main.js"], { env: { ...process.env, BRIDGE_NODE_ID: NODE }, stdio: ["ignore", "inherit", "inherit"] });
const until = async (fn, ms = 20000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(100); } };
const send = async (extra) => {
  const id = db.ref(PATHS.commands).push().key;
  await db.ref(`${PATHS.commands}/${id}`).set({ v: BUS_CONTRACT_VERSION, repo_id: "r1", created_at: Date.now(), target_node_id: NODE, prompt: "x", ...extra });
  return id;
};
const result = (id) => until(async () => (await db.ref(`${PATHS.results}/${id}`).get()).val());
const CARRIED = new Set(["origin", "author", "trace"]);

try {
  await until(async () => (await db.ref(PATHS.nodeInfo(NODE)).get()).val());
  for (const [f, how] of Object.entries(FIELDS)) {
    if (SAMPLE[f] === undefined || ["bridge", "args", "engine"].includes(how.how) && f !== "kind") continue;
    const r = await result(await send({ [f]: SAMPLE[f] }));
    if (!r) { check(`${f}: a result is written`, false, "none"); continue; }
    const named = r.error === `unsupported_field: this kernel node cannot honour: ${f}`;
    if (CARRIED.has(f)) check(`${f}: carried by the kernel, not refused`, r.status !== "error_refused", JSON.stringify(r));
    else check(`${f}: refused by name (${how.how === "refuse" ? "bridge" : "real kernel"}), in galt's own field name`, r.status === "error_refused" && named, JSON.stringify(r));
  }
  const r = await result(await send({ kind: "script", script: "cleanup", args: ["--dry"] }));
  const names = (r?.error ?? "").replace("unsupported_field: this kernel node cannot honour: ", "").split(", ").sort();
  check("kind + script + args: the kernel's refusal of runner_kind/script_args comes back as kind, args", r?.status === "error_refused" && JSON.stringify(names) === JSON.stringify(["args", "kind", "script"]), JSON.stringify(r));
} finally {
  bridge.kill();
}
console.log(failed ? `${failed} FAILED` : "all PASS");
process.exit(failed ? 1 : 0);
