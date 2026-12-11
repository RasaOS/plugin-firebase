import test from "node:test";
import assert from "node:assert/strict";
import { resolveConfig, ConfigError } from "../src/config.js";

const SA = JSON.stringify({ type: "service_account", project_id: "real-proj", client_email: "b@real-proj.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n" });
const files = { "/run/secrets/sa": SA, "/run/secrets/bad": "{\"type\":\"authorized_user\"}", "/run/secrets/junk": "not json" };
const rd = (p) => { if (!(p in files)) { const e = new Error("nope"); e.code = "ENOENT"; throw e; } return files[p]; };
const live = { BRIDGE_MODE: "live", FIREBASE_SERVICE_ACCOUNT_FILE: "/run/secrets/sa", FIREBASE_DATABASE_URL: "https://real-proj-default-rtdb.firebaseio.com" };
const refuses = (env, re) => assert.throws(() => resolveConfig(env, rd), (e) => e instanceof ConfigError && re.test(e.message));

test("emulator mode is the default and unchanged: needs the emulator host, demo-bridge by default", () => {
  const c = resolveConfig({ FIREBASE_DATABASE_EMULATOR_HOST: "h:9000" }, rd);
  assert.equal(c.mode, "emulator");
  assert.equal(c.project, "demo-bridge");
  assert.equal(c.credential, null);
  refuses({}, /FIREBASE_DATABASE_EMULATOR_HOST/);
});

test("emulator mode keeps the demo-* guard and refuses credentials", () => {
  refuses({ FIREBASE_DATABASE_EMULATOR_HOST: "h:9000", BRIDGE_PROJECT: "prod-thing" }, /demo-/);
  refuses({ FIREBASE_DATABASE_EMULATOR_HOST: "h:9000", FIREBASE_SERVICE_ACCOUNT_FILE: "/run/secrets/sa" }, /live/);
  assert.equal(resolveConfig({ FIREBASE_DATABASE_EMULATOR_HOST: "h:9000", BRIDGE_PROJECT: "demo-x" }, rd).project, "demo-x");
});

test("compose's empty strings count as unset", () => {
  const c = resolveConfig({ FIREBASE_DATABASE_EMULATOR_HOST: "h:9000", BRIDGE_PROJECT: "", FIREBASE_DATABASE_URL: "", FIREBASE_SERVICE_ACCOUNT_FILE: "", BRIDGE_MODE: "" }, rd);
  assert.equal(c.mode, "emulator");
  assert.equal(c.project, "demo-bridge");
});

test("live mode reads the service account from the file; the project comes from the key, no demo-* needed", () => {
  const c = resolveConfig(live, rd);
  assert.equal(c.mode, "live");
  assert.equal(c.project, "real-proj");
  assert.equal(c.databaseURL, live.FIREBASE_DATABASE_URL);
  assert.equal(c.credential.client_email, "b@real-proj.iam.gserviceaccount.com");
  assert.equal(resolveConfig({ ...live, BRIDGE_PROJECT: "real-proj" }, rd).project, "real-proj");
});

test("live mode refuses, in words: no file, unreadable, junk, not a service account, no URL, emulator host set, wrong project", () => {
  const { FIREBASE_SERVICE_ACCOUNT_FILE: _f, ...noFile } = live;
  refuses(noFile, /FIREBASE_SERVICE_ACCOUNT_FILE/);
  refuses({ ...live, FIREBASE_SERVICE_ACCOUNT_FILE: "/run/secrets/missing" }, /cannot read.*ENOENT/);
  refuses({ ...live, FIREBASE_SERVICE_ACCOUNT_FILE: "/run/secrets/junk" }, /cannot read/);
  refuses({ ...live, FIREBASE_SERVICE_ACCOUNT_FILE: "/run/secrets/bad" }, /not a service account key/);
  const { FIREBASE_DATABASE_URL: _u, ...noUrl } = live;
  refuses(noUrl, /FIREBASE_DATABASE_URL/);
  refuses({ ...live, FIREBASE_DATABASE_URL: "http://x" }, /FIREBASE_DATABASE_URL/);
  refuses({ ...live, FIREBASE_DATABASE_EMULATOR_HOST: "h:9000" }, /emulator/);
  refuses({ ...live, BRIDGE_PROJECT: "other" }, /not the service account's project/);
});

test("an unknown mode is refused", () => refuses({ BRIDGE_MODE: "prod" }, /BRIDGE_MODE/));

test("a refusal never prints the private key", () => {
  try { resolveConfig({ ...live, BRIDGE_PROJECT: "other" }, rd); assert.fail("should refuse"); } catch (e) { assert.doesNotMatch(e.message, /PRIVATE KEY/); }
});
