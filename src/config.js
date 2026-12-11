import { readFileSync } from "node:fs";

// BRIDGE_MODE picks where this bridge talks. `emulator` (the default, as before) needs the RTDB emulator host and a
// demo-* project, and refuses anything else. `live` talks to a real Firebase project with a service account read from a
// FILE (FIREBASE_SERVICE_ACCOUNT_FILE: the operator resolves the vault reference into a mounted file; the bridge never
// sees a vault and never takes the key from an environment variable). The demo-* guard exists only in emulator mode.
export class ConfigError extends Error {}

export function resolveConfig(rawEnv = process.env, readFile = (p) => readFileSync(p, "utf8")) {
  // compose passes an unset variable as "": that means unset.
  const env = Object.fromEntries(Object.entries(rawEnv).filter(([, v]) => v !== ""));
  const mode = env.BRIDGE_MODE ?? "emulator";
  if (mode !== "emulator" && mode !== "live") throw new ConfigError(`BRIDGE_MODE must be "emulator" or "live", not "${mode}"`);
  if (mode === "emulator") {
    if (!env.FIREBASE_DATABASE_EMULATOR_HOST) throw new ConfigError("emulator mode needs FIREBASE_DATABASE_EMULATOR_HOST (or set BRIDGE_MODE=live)");
    const project = env.BRIDGE_PROJECT ?? "demo-bridge";
    if (!project.startsWith("demo-")) throw new ConfigError(`emulator mode needs a demo-* project, not ${project}`);
    if (env.FIREBASE_SERVICE_ACCOUNT_FILE) throw new ConfigError("FIREBASE_SERVICE_ACCOUNT_FILE is for BRIDGE_MODE=live; emulator mode takes no credentials");
    return { mode, project, databaseURL: `https://${project}-default-rtdb.firebaseio.com`, credential: null };
  }
  // live
  if (env.FIREBASE_DATABASE_EMULATOR_HOST) throw new ConfigError("BRIDGE_MODE=live but FIREBASE_DATABASE_EMULATOR_HOST is set: the SDK would talk to the emulator. Unset it, or use BRIDGE_MODE=emulator");
  const file = env.FIREBASE_SERVICE_ACCOUNT_FILE;
  if (!file) throw new ConfigError("live mode needs FIREBASE_SERVICE_ACCOUNT_FILE, a file holding the service account JSON");
  let sa;
  try { sa = JSON.parse(readFile(file)); } catch (e) { throw new ConfigError(`cannot read a service account JSON from ${file}: ${e.code ?? e.message}`); }
  if (!sa || sa.type !== "service_account" || !sa.project_id || !sa.client_email || !sa.private_key) {
    throw new ConfigError(`${file} is not a service account key (needs type, project_id, client_email, private_key)`);
  }
  const databaseURL = env.FIREBASE_DATABASE_URL;
  if (!databaseURL || !/^https:\/\/[^/\s]+/.test(databaseURL)) throw new ConfigError("live mode needs FIREBASE_DATABASE_URL (https://<db>.firebaseio.com or a regional URL)");
  if (env.BRIDGE_PROJECT && env.BRIDGE_PROJECT !== sa.project_id) throw new ConfigError(`BRIDGE_PROJECT ${env.BRIDGE_PROJECT} is not the service account's project ${sa.project_id}`);
  return { mode, project: sa.project_id, databaseURL, credential: sa };
}
