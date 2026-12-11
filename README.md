# plugin-firebase

The Firebase plugin for a [RasaOS kernel](https://github.com/RasaOS/kernel) (Element `rasa.module.firebase`, kind
`module`): a **sidecar container** that makes the kernel act as a **node** on a Firebase RTDB command bus (the "galt" bus protocol: Commands, Claims, Results,
Events). Firebase is never a kernel dependency; all Firebase code lives only here (see `CLAUDE.md`).

## What you need

- A RasaOS kernel with its gateway reachable from the sidecar.
- **Your own Firebase project** with a Realtime Database, and a **service account** for it (Firebase console, Project
  settings, Service accounts, Generate new private key). The bridge reads and writes only the bus paths (`/nodes`,
  `/commands`, `/claims`, `/results`, `/events`, `/cancel`); `database.rules.json` shows the rules it expects.
  To try it first with no project at all, use the Firebase emulator (the default mode, below).
- Docker, to build and run the sidecar.

## Install and run (Mode 0)

1. Install the Element in the kernel (admin): it delivers `content/skills/firebase/SKILL.md` and `content/plugin.json`.
2. Mint a service token as an owner: `POST /v1/auth/service-tokens` with `{"name":"firebase-bridge","scopes":["commands","whoami","cluster"]}`;
   save the token to a file (it is shown once).
3. Build and start the sidecar next to the kernel (the kernel container is unchanged and gets no docker socket). One build,
   nothing outside this repo:

        FIREBASE_BRIDGE_DIR=$PWD KERNEL_TOKEN_FILE=$PWD/kernel-token \
        BRIDGE_REPOS='{"my-repo":"/rasa/work/my-repo"}' FIREBASE_DATABASE_EMULATOR_HOST=host.docker.internal:9000 \
        docker compose -f <kernel>/assembly/compose.yaml -f deploy/compose.yaml up -d

   Against your own project instead of the emulator, add `deploy/compose.live.yaml` and set `BRIDGE_MODE=live`,
   `FIREBASE_DATABASE_URL=https://<your-db>.firebaseio.com` and `FIREBASE_SERVICE_ACCOUNT_KEY_FILE=<absolute path of the
   service account JSON>` (mounted as a file secret; never an environment variable, never baked into the image).
   `FIREBASE_DATABASE_EMULATOR_HOST` must then be unset.

If the sidecar stops, `/v1/health` stays `ok` and kernel sessions keep running; the node reads offline on the bus.
The bridge refuses to start when the kernel rejects its token (401/403 on `/v1/whoami`).

**Emulator by default (`BRIDGE_MODE=emulator`).** In emulator mode `src/main.js` refuses to start without
`FIREBASE_DATABASE_EMULATOR_HOST` and a `demo-*` project, so it cannot touch a real project by accident. Live mode refuses
to start with the emulator host set, a missing or malformed key, or a project that differs from the key's.

## What it does

- Writes `/nodes/<id>/info` + `/presence` + `/runtime` (heartbeat, TASK-464). Honest and reduced: no `capabilities`, no `bus_features`, no `net`.
  `claude_version` and `available_agents` come from the kernel's own `/v1/health`; `/runtime` (what DevelopOS and the scheduler read
  for liveness) is this host's load/memory/disk. `presence.online` follows `/v1/health`: degraded or unreachable reads offline.
  Hostname defaults to `<os hostname>-kernel` (`BRIDGE_HOSTNAME`) so it does not collide with another node on the same host.
- Claims **targeted** commands (`target_node_id` = this node) with a transaction on `/claims/<task_id>`.
  Untargeted commands are left for other nodes unless `BRIDGE_CLAIM_UNTARGETED=1`: then the bridge also takes one whose
  `repo_id` is in `BRIDGE_REPOS`, unless the scheduler's placement (`routed.node_id`) chose another node. Single pickup is the
  same claim transaction as for a targeted command (galt's routers take untargeted commands too).
- A restart does not strand work: on boot a claim this node left on an earlier boot in `running` ends `error_interrupted`
  (`interruption.by: crash`, never re-run, as galt's routers do), and one still `waiting` is released and runs.
- Translates galt Command to kernel `POST /v1/commands`: `prompt`->`args.prompt` on `rasa.core.chat`,
  `repo_id`->`args.cwd` (from `BRIDGE_REPOS`), `resume_from_session_id`->`args.session_id`, `model`, `kind`->`engine`.
- Streams the kernel SSE to `/events/<task_id>`, then writes `/results/<task_id>` and spends the command, claim and cancel in one update.
- `/cancel/<task_id>` -> `DELETE /v1/commands/{id}`; result is `error_cancelled`.
- Maps every `CommandSchema` field (the table is `src/fields.js`, and a contract test asserts it covers exactly the contract's keys):
  `prompt`/`repo_id`/`model`/`resume_from_session_id` become the chat skill's args; `kind` claude/codex picks the engine, any other
  `kind` goes to the kernel as `runner_kind`, and `args` as `script_args` (the kernel's own `kind`/`args` mean something else);
  the generic fields (`system_prompt`, tools, `max_turns`, `budget_usd`, `effort`, `add_dir`, `fork_from_session_id`, `account_key`,
  `profile`, `origin`/`author`/`trace`, `report`, `isolation`, `needs`, `script`) are forwarded under the kernel's names, and when
  the kernel refuses one by name (`unsupported_field`) the result is `error_refused` naming the **bus** field (`kind`, not `runner_kind`).
  A field the kernel starts honouring needs no bridge change.
- Refuses by name, without calling the kernel, the fields the kernel has no name for (`permission_mode`, `daemon`, `work`,
  `role_assignment`, `account_move`, `from`, `path`, `autopilot_turn`, `role`, `add_repo_ids`, `partial_streaming`, `canvas`,
  `graph_id`, `branch`, `cwd`, `mode`, `resume_on_restart`), `attachments` (the kernel takes image blocks but its chat skill never reads them), and any key the contract's schema
  does not have. Nothing is dropped silently.
- galt's `v` is the integer 1, the kernel's the string `"1.0"`: the bridge checks the integer and restamps.
- Speaks galt's own `BUS_CONTRACT_VERSION` (from the vendored contract); a command with another `v` is refused (`contract_mismatch`), never run.

## Bus contract

The schemas, path tables and `BUS_CONTRACT_VERSION` the bridge speaks are a **pinned copy** in `vendor/bus-contract/index.js`
(its one dependency is `zod`). `bus-contract.pin` records the contract version, the upstream sha it was taken from and the
file's sha256; a test fails if the file changes without the pin. The contract test also fails when the contract gains a Command
field that `src/fields.js` does not classify, so a refresh is always done with the whole suite green.

## Run

    FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:9000 KERNEL_URL=http://127.0.0.1:8080 \
    BRIDGE_NODE_ID=kernel-bridge BRIDGE_REPOS='{"my-repo":"/abs/workspace"}' npm start

## Test

`npm test` (needs Java 21+ and the firebase CLI for the RTDB emulator) runs the suite against a **fake kernel gateway**; the
contract test checks version, paths, the field table, and that node info, presence, claim (waiting and running), result and
events all parse under the vendored schemas.

`KERNEL_URL=... BRIDGE_REPOS=... npm run test:e2e` runs `src/main.js` against a **real kernel gateway**
(core + bus + redis) and the emulator; see `scripts/e2e-real-kernel.mjs`. With `E2E_ENGINE=real` the kernel runs a **real claude**:
a real prompt to completion (cost relayed) and a cancel mid-run.

## Shape

The bridge is a **non-leasing peer** (presence + targeted command delivery; the bridge keeps all bus-side arbitration), not
a hub.

## Not yet done

Permissions, accounts, `net`, attachments. Cancel returns before the engine is gone (~1s). The kernel emits one `text`
event per assistant message, not token deltas. A turn the bridge interrupted by a restart is reported, but the kernel's own
run of it ends by the kernel's stall timeout (the bridge no longer knows its id). Firebase Auth as the kernel's issuer (P6-11) is a later, optional piece.
The kernel's `GET /v1/commands/{id}` was a stub (`found:false`); the bridge relies on the SSE stream only.

## Plugin proof

`scripts/e2e-plugin.mjs up|down` is the bus side of the proof against an authenticated kernel and the emulator
(driven by the kernel repo's `tests/plugins/firebase-probe.sh`): node visible, a targeted command completes, cancel stops
it, an untargeted one is claimed, a refused field is named, and after the sidecar is killed the kernel is still healthy.
