# CLAUDE.md — plugin-firebase

This repo is the Firebase plugin for the RasaOS kernel (Element `rasa.module.firebase`, kind module).

## The one rule

**All Firebase code lives in this repo and nowhere else.** The kernel image (`RasaOS/kernel`) and the frontends
(`frontend-rasaos`, `frontend-developos`) must contain no `firebase` dependency; the kernel's `build/gates/no-firebase.sh`
enforces it. Never add a bridge or Firebase hook to the kernel to make something here easier: if the bridge needs a
kernel feature, use the kernel's public HTTP/SSE API or ask for a kernel change.

## Shape

- A sidecar container (Mode 0). The kernel container gets no docker socket; the operator starts the sidecar
  (`deploy/compose.yaml`). Installing the Element only delivers `content/` (skill, plugin descriptor).
- It talks to the kernel only over the gateway API with a **service token** (`POST /v1/auth/service-tokens`),
  scopes `commands` and `whoami`. It never uses a person's login.
- Emulator only: `src/main.js` refuses to start without `FIREBASE_DATABASE_EMULATOR_HOST` and a `demo-*` project.
  Live mode (a real Firebase project) is the operator's decision.
- The bus contract is a pinned copy in `vendor/bus-contract/` (never edited by hand; `bus-contract.pin` holds its
  sha256 and a test fails when they drift). Refresh it and the pin together with a green full suite.

## Work rules

- `src/fields.js` is the one table of where each bus Command field goes. A field the bus contract adds must be classified there
  (the contract test fails until it is).
- Tests: `npm test` (needs Java 21 and the firebase CLI for the emulator).
- A change to the plugin descriptor (`content/plugin.json`) or manifest bumps `VERSION`, `package.json` and `rasa.json`
  together and adds a `CHANGELOG.md` line.
