import { initializeApp, cert } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { readFileSync } from "node:fs";
import { Bridge } from "./bridge.js";
import { resolveConfig, ConfigError } from "./config.js";
import { StatusReporter, healthServer } from "./status.js";

const PLUGIN = "rasa.module.firebase";
// BRIDGE_MODE=emulator (default): the RTDB emulator and a demo-* project only. BRIDGE_MODE=live: a real Firebase project
// with a service account read from FIREBASE_SERVICE_ACCOUNT_FILE. This bridge never talks to a project the operator
// did not name. See src/config.js.
let cfg;
try { cfg = resolveConfig(); } catch (e) {
  if (!(e instanceof ConfigError)) throw e;
  console.error(`refusing to start: ${e.message}`);
  process.exit(2);
}
// The kernel's service token (POST /v1/auth/service-tokens): from a file (a compose secret) or the environment.
const token = process.env.KERNEL_TOKEN_FILE ? readFileSync(process.env.KERNEL_TOKEN_FILE, "utf8").trim() : process.env.KERNEL_TOKEN;
const gateway = process.env.KERNEL_URL ?? "http://127.0.0.1:8080";
// Fail closed on a token the kernel refuses; a kernel that is merely down is retried by the heartbeat.
try {
  const who = await fetch(`${gateway.replace(/\/$/, "")}/v1/whoami`, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(5000) });
  if (who.status === 401 || who.status === 403) {
    console.error(`refusing to start: the kernel refused this bridge's credentials (${who.status}); mint a service token with the commands scope and set KERNEL_TOKEN or KERNEL_TOKEN_FILE`);
    process.exit(2);
  }
} catch {
  console.error("kernel not reachable yet; starting anyway (presence stays offline until /v1/health is ok)");
}
initializeApp(cfg.mode === "live"
  ? { credential: cert(cfg.credential), projectId: cfg.project, databaseURL: cfg.databaseURL }
  : { projectId: cfg.project, databaseURL: cfg.databaseURL });
const log = (...a) => console.error(...a);
const bridge = new Bridge({
  db: getDatabase(),
  gateway,
  nodeId: process.env.BRIDGE_NODE_ID ?? "kernel-bridge",
  repos: JSON.parse(process.env.BRIDGE_REPOS ?? "{}"), // {"repo_id": "/abs/workspace"}
  token,
  claimUntargeted: process.env.BRIDGE_CLAIM_UNTARGETED === "1",
  hostname: process.env.BRIDGE_HOSTNAME, // default "<os hostname>-kernel"
  log,
});
await bridge.start();
const reporter = new StatusReporter({ bridge, gateway, plugin: PLUGIN, token, log });
reporter.start();
const healthPort = Number(process.env.BRIDGE_HEALTH_PORT ?? 8081);
const health = healthPort > 0 ? await healthServer(bridge, { port: healthPort }) : null;
log(`bridge-firebase up as node ${bridge.nodeId} -> ${gateway} (${cfg.mode}, project ${cfg.project}${health ? `, health :${healthPort}` : ""})`);

// SIGTERM (docker stop) and SIGINT: stop taking work, let turns in flight finish (BRIDGE_DRAIN_S, default 20, under
// docker's 10 s default grace unless the compose stop_grace_period is raised), say "disconnected", go offline, exit.
let stopping = false;
async function shutdown(sig) {
  if (stopping) return;
  stopping = true;
  log(`${sig}: draining`);
  const hard = setTimeout(() => process.exit(1), (Number(process.env.BRIDGE_DRAIN_S ?? 20) + 8) * 1000);
  hard.unref();
  reporter.stop();
  await bridge.drain(Number(process.env.BRIDGE_DRAIN_S ?? 20) * 1000);
  await reporter.send("disconnected");
  await bridge.stop();
  health?.close();
  log("stopped");
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
