// P6-10: the installed plugin against an AUTHENTICATED kernel and the RTDB emulator, from the outside. The bridge
// runs as its sidecar container (deploy/compose.yaml); this script is the galt side: it writes commands to the
// emulator and reads nodes, claims, events and results. The kernel's `claude` is a stand-in that answers
// "stub says pong" to "ping" and runs until cancelled for a prompt containing "hang".
//
//   FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:19000 BRIDGE_NODE_ID=<id> \
//     node scripts/e2e-plugin.mjs up|down
//
//   up    the sidecar is attached: node info and presence, a targeted command completes, cancel stops a running one,
//         an untargeted one is claimed (the sidecar runs with BRIDGE_CLAIM_UNTARGETED=1), a refused field is named
//   down  after the sidecar was killed: presence went offline and a new command is left alone
//
// Prints PASS/FAIL per check; exits non-zero on any FAIL. Emulator only, demo-* project.
import { initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { galt as c, PATHS, BUS_CONTRACT_VERSION } from "../src/contract.js";

const NODE = process.env.BRIDGE_NODE_ID ?? "kernel-bridge";
const REPO = process.env.E2E_REPO ?? "r1";
const mode = process.argv[2];
if (!process.env.FIREBASE_DATABASE_EMULATOR_HOST || !["up", "down"].includes(mode)) {
  console.error("usage: FIREBASE_DATABASE_EMULATOR_HOST=host:port node scripts/e2e-plugin.mjs up|down");
  process.exit(2);
}
let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + detail}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return null; await sleep(150); } };

initializeApp({ projectId: "demo-bridge", databaseURL: "https://demo-bridge-default-rtdb.firebaseio.com" });
const db = getDatabase();
const send = async (extra) => {
  const id = db.ref(PATHS.commands).push().key;
  await db.ref(`${PATHS.commands}/${id}`).set({ v: BUS_CONTRACT_VERSION, repo_id: REPO, created_at: Date.now(), ...extra });
  return id;
};
const result = (id, ms) => until(async () => (await db.ref(`${PATHS.results}/${id}`).get()).val(), ms);

try {
  if (mode === "up") {
    const info = await until(async () => (await db.ref(PATHS.nodeInfo(NODE)).get()).val());
    check("the kernel is a node on the bus: /nodes/<id>/info", !!info);
    check("node info parses under galt's NodeInfoSchema", !!info && c.NodeInfoSchema.safeParse(info).success, JSON.stringify(info));
    const pres = await until(async () => { const v = (await db.ref(PATHS.nodePresence(NODE)).get()).val(); return v?.online ? v : null; });
    check("presence is online and parses", !!pres && c.NodePresenceSchema.safeParse(pres).success, JSON.stringify(pres));

    const a = await send({ prompt: "ping", target_node_id: NODE });
    const ra = await result(a);
    check("targeted command completes through the authenticated kernel", ra?.status === "success" && ra.result_text === "stub says pong", JSON.stringify(ra));
    if (ra) {
      const r = { ...ra }; for (const k of ["result_text", "exit_code", "stderr", "duration_ms", "total_cost_usd", "num_turns", "error"]) r[k] ??= null;
      check("result parses under galt's ResultDocSchema and names the node", c.ResultDocSchema.safeParse(r).success && r.node_id === NODE, JSON.stringify(c.ResultDocSchema.safeParse(r).error?.issues));
    }
    const types = Object.values((await db.ref(PATHS.events(a)).get()).val() ?? {}).map((e) => e.event?.type);
    check("kernel events were relayed to /events", ["started", "text", "result", "end"].every((t) => types.includes(t)), types.join(","));
    check("command, claim and cancel are spent", !(await db.ref(`${PATHS.commands}/${a}`).get()).exists() && !(await db.ref(PATHS.claim(a)).get()).exists());

    const h = await send({ prompt: "hang", target_node_id: NODE });
    const claim = await until(async () => { const v = (await db.ref(PATHS.claim(h)).get()).val(); return v?.state === "running" ? v : null; });
    check("a running claim is written and parses under ClaimSchema", !!claim && c.ClaimSchema.safeParse(claim).success, JSON.stringify(claim));
    await db.ref(PATHS.cancelFor(h)).set({ v: BUS_CONTRACT_VERSION, reason: "operator", requested_at: Date.now() });
    const rh = await result(h, 15000);
    check("cancel stops the running command: error_cancelled", rh?.status === "error_cancelled", JSON.stringify(rh));

    const u = await send({ prompt: "ping" });
    const ru = await result(u);
    check("an untargeted command is claimed and completes (BRIDGE_CLAIM_UNTARGETED=1)", ru?.status === "success" && ru.node_id === NODE, JSON.stringify(ru));
    const other = await send({ prompt: "ping", target_node_id: "someone-else" });
    const unknown = await send({ prompt: "ping", repo_id: "not-mine" });
    await sleep(2500);
    check("a command for another node, or an unknown repo, is left alone", !(await db.ref(PATHS.claim(other)).get()).exists() && !(await db.ref(PATHS.claim(unknown)).get()).exists());
    await db.ref(`${PATHS.commands}/${other}`).set(null); await db.ref(`${PATHS.commands}/${unknown}`).set(null);

    const n = await send({ prompt: "ping", target_node_id: NODE, permission_mode: "default" });
    const rn = await result(n);
    check("a field the kernel has no name for is refused by name", rn?.status === "error_refused" && /permission_mode/.test(rn.error ?? ""), JSON.stringify(rn));
  } else {
    const off = await until(async () => { const v = (await db.ref(PATHS.nodePresence(NODE)).get()).val(); return v && v.online === false ? v : null; }, 30000);
    check("after the sidecar was killed, presence went offline", !!off, "still online");
    const id = await send({ prompt: "ping", target_node_id: NODE });
    await sleep(2500);
    check("a new command is left unclaimed while the sidecar is down", !(await db.ref(PATHS.claim(id)).get()).exists() && !(await db.ref(`${PATHS.results}/${id}`).get()).exists());
    await db.ref(`${PATHS.commands}/${id}`).set(null);
  }
} finally {
  console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
}
process.exit(failed ? 1 : 0);
