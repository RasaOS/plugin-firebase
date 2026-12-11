// The Element manifest, the plugin descriptor and the package agree, and the image's pin is well formed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const json = (f) => JSON.parse(read(f));

test("one version in VERSION, package.json, package-lock.json, rasa.json and the compose image", () => {
  const v = read("VERSION").trim();
  assert.match(v, /^\d+\.\d+\.\d+$/);
  assert.equal(json("package.json").version, v);
  assert.equal(json("package-lock.json").version, v);
  assert.equal(json("rasa.json").version, v);
  assert.match(read("deploy/compose.yaml"), new RegExp(`rasa-firebase-bridge:${v.replace(/\./g, "\\.")}`));
  assert.match(read("CHANGELOG.md"), new RegExp(`## ${v.replace(/\./g, "\\.")}`));
  assert.match(read("src/bridge.js"), new RegExp(`const VERSION = "${v.replace(/\./g, "\\.")}"`));
});

test("the manifest is the module Element rasa.module.firebase and names this repo", () => {
  const m = json("rasa.json");
  assert.equal(m.kind, "module");
  assert.equal(m.name, "rasa.module.firebase");
  assert.equal(m.source.repo, "https://github.com/RasaOS/plugin-firebase");
  assert.ok(m.aliases.includes("bridge-firebase"));
});

test("the plugin descriptor matches the manifest and the compose overlay", () => {
  const p = json("content/plugin.json");
  assert.equal(p.plugin, 1);
  assert.equal(p.name, json("rasa.json").name);
  assert.equal(p.mode, 0);
  assert.ok(existsSync(new URL(`../${p.sidecar.compose}`, import.meta.url)));
  assert.match(read(p.sidecar.compose), new RegExp(`^  ${p.sidecar.service}:`, "m"));
  assert.ok(existsSync(new URL(`../${p.sidecar.build}`, import.meta.url)));
  assert.deepEqual(p.kernel_access.service_token.scopes.sort(), ["cluster", "commands", "whoami"]);
  for (const e of p.environment.filter((x) => x.required)) assert.match(read("deploy/compose.yaml") + read("src/main.js"), new RegExp(e.name), e.name);
});

test("the skill has front matter and says the kernel has no Firebase code", () => {
  const s = read("content/skills/firebase/SKILL.md");
  assert.match(s, /^---\nname: firebase\ndescription: .+\n---\n/);
  assert.match(s, /no Firebase code/);
});

test("the pin names the contract version the bridge speaks and the sha256 of the vendored copy", async () => {
  const pin = Object.fromEntries(read("bus-contract.pin").split("\n").filter((l) => /^\w+=/.test(l)).map((l) => l.split("=")));
  assert.match(pin.upstream_sha, /^[0-9a-f]{40}$/);
  const { BUS_CONTRACT_VERSION } = await import("../src/contract.js");
  assert.equal(Number(pin.bus_contract_version), BUS_CONTRACT_VERSION);
  const { createHash } = await import("node:crypto");
  assert.equal(createHash("sha256").update(read("vendor/bus-contract/index.js")).digest("hex"), pin.sha256, "vendor/bus-contract/index.js changed without bus-contract.pin");
});

test("the emulator guard lives in config.js and applies in emulator mode only", () => {
  const c = read("src/config.js");
  assert.match(c, /FIREBASE_DATABASE_EMULATOR_HOST/);
  assert.match(c, /demo-/);
  assert.match(read("src/main.js"), /resolveConfig/);
});

test("the plugin descriptor has a cluster block the Cluster page can render, and its names exist", () => {
  const p = json("content/plugin.json");
  const c = p.cluster;
  assert.equal(c.provider, "firebase");
  assert.equal(c.status_every_s, 30);
  assert.match(c.health_url, /^http:\/\/firebase-bridge:8081\/health$/);
  assert.ok(Array.isArray(c.capabilities) && c.capabilities.length > 0);
  assert.equal(c.config_schema.type, "object");
  const envNames = new Set(p.environment.map((e) => e.name));
  for (const k of Object.keys(c.config_schema.properties)) assert.ok(envNames.has(k), `${k} is a documented environment variable`);
  for (const k of c.config_schema.required) assert.ok(k in c.config_schema.properties);
  // no secret value in the schema: the key is a vault reference only
  assert.equal(c.config_schema.properties.FIREBASE_SERVICE_ACCOUNT_FILE.secret, true);
  for (const [k, v] of Object.entries(c.config_schema.properties)) if (v.secret) assert.ok(!("default" in v), `${k} is secret and has no default (the kernel refuses it)`);
  for (const [k, v] of Object.entries(c.config_schema.properties)) {
    assert.ok(v.title && v.description, `${k} has a title and a description for the console form`);
  }
  assert.equal(c.config_schema.properties.FIREBASE_SERVICE_ACCOUNT_FILE.format, "file");
  assert.match(read("deploy/compose.yaml"), /8081\/health/);
  assert.match(read("src/status.js"), new RegExp(`/v1/cluster/connections/`));
});
