# Changelog

## 0.4.0

- Public and self-contained. The bus contract is vendored in `vendor/bus-contract/` (pinned by `bus-contract.pin`: the
  contract version, the upstream sha and the file's sha256, checked by a test), so there is one build with no
  `additional_contexts` and no checkout of anything else: `docker build .`. `scripts/check-galt-pin.sh`,
  `GALT_BUS_CONTRACT_DIR` and `GALT_DIR` are gone; `zod` is now a dependency.
- `config_schema` fields carry titles and descriptions for the console form, and the service account field is
  marked `"format": "file"` as well as `secret: true`.
- README rewritten: bring your own Firebase project and service account. Removed `scripts/developos-view.mjs` and the
  e2e step that depended on another system's code; removed organisation, host and personal references from the tree.

## 0.3.0

- R7 C1: the bridge reports to the kernel's Cluster page. `POST /v1/cluster/connections/rasa.module.firebase/status`
  every 30 s with `{state: connected|degraded|disconnected, remote_id, in_flight, claimed, last_error, version, draining, at}`,
  and `disconnected` once on the way out. `content/plugin.json` gains a `cluster` block (provider, config_schema,
  health_url, capabilities). The service token now needs the `cluster` scope (the kernel accepts the status report only
  from the token `kernel_access.service_token` names); the secret field is marked `secret: true`, as the kernel's validator wants.
- SIGTERM/SIGINT drain: stop taking commands, let turns in flight finish (`BRIDGE_DRAIN_S`, default 20), report
  `disconnected`, mark the node offline, exit 0. A turn still running at the deadline keeps its claim; the next boot ends
  it `error_interrupted` (never re-run). Compose `stop_grace_period` raised to 40 s.
- Health checks Firebase, not only the kernel: the heartbeat's presence write must complete (5 s), `/v1/whoami` must not
  answer 401/403 (a revoked token), and `GET :8081/health` (`BRIDGE_HEALTH_PORT`) is 200 only when the kernel, the token
  and Firebase are all fine. The compose healthcheck uses it.
- `BRIDGE_MODE=emulator` (default, unchanged behaviour) or `live`. Live reads a service account from
  `FIREBASE_SERVICE_ACCOUNT_FILE` (a mounted file; the operator resolves the vault reference into it) with
  `FIREBASE_DATABASE_URL`; `deploy/compose.live.yaml` mounts it. The emulator-host and demo-* refusals now apply in
  emulator mode only. Live mode refuses to start with the emulator host set, a missing or malformed key, or a project
  that differs from the key's.

## 0.2.0

- Installable as the Element `rasa.module.firebase` (kind module): `rasa.json`, `VERSION`, `content/plugin.json`,
  `content/skills/firebase/SKILL.md`. 
- Runs as a sidecar container: `Dockerfile` and `deploy/compose.yaml` (Mode 0; the kernel container gets no
  docker socket). The bus contract is built into the image from a pinned checkout (replaced in 0.4.0 by the vendored copy).
- Authenticates with a kernel service token (`KERNEL_TOKEN` or `KERNEL_TOKEN_FILE`); refuses to start when the
  kernel rejects it.
- Untargeted commands (TASK-465): with `BRIDGE_CLAIM_UNTARGETED=1` the bridge takes an untargeted command for a repo
  this kernel has, unless the scheduler placed it on another node; the claim transaction is the single pickup.
- A restart no longer strands work: on boot a claim this node left on an earlier boot in `running` ends
  `error_interrupted` (never re-run, as galt's routers do), and one still `waiting` is released and runs.
- New galt Command field `routed` (placement) is classified as consumed by the bridge.

## 0.1.0

- Spike (kernel TASK-292, TASK-464, TASK-466): kernel as a galt node, emulator only.
