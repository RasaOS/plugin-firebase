---
name: firebase
description: Use when someone asks whether this kernel is connected to a Firebase command bus, why a bus command did not run here, or how to attach, check or stop the Firebase bridge. The bridge is a separate sidecar; the kernel itself never talks to Firebase.
---

# The Firebase bridge

The kernel has no Firebase code. The bridge (`rasa.module.firebase`) is a **sidecar
container** that shows this kernel as a node on a Firebase Realtime Database command bus and runs the commands addressed to it by calling
this kernel's own HTTP API with a service token. Stop it and the kernel carries on.

## Is it attached?

1. The kernel is fine on its own: `GET /v1/health` is `ok` whether or not the bridge runs.
2. The bridge's presence is on the bus, not in the kernel: `/nodes/<BRIDGE_NODE_ID>/presence/online` is true while
   the sidecar is up **and** `/v1/health` is `ok` (a degraded kernel reads offline).
3. Its token: an owner lists service tokens with `GET /v1/auth/service-tokens`; the one named `firebase-bridge`
   shows `last_used`. A revoked or expired token makes the bridge refuse to start (`401`/`403` from `/v1/whoami`).

## Attach it (operator, on the host that runs the kernel)

1. Mint a token as an owner: `POST /v1/auth/service-tokens` `{"name":"firebase-bridge","scopes":["commands","whoami","cluster"]}`.
   The token is shown once; save it to a file.
2. Start the sidecar next to the kernel: `docker compose -f <kernel compose> -f deploy/compose.yaml up -d`
   with `KERNEL_TOKEN_FILE`, `BRIDGE_NODE_ID`, `BRIDGE_REPOS` and `FIREBASE_DATABASE_EMULATOR_HOST` set (see
   `content/plugin.json`).
3. Watch `docker logs` for `bridge-firebase up as node <id>`.

The kernel container is never given the docker socket; starting and stopping the sidecar is an operator action.

## When a bus command does not run here

- **Targeted at another node, or untargeted**: this bridge takes untargeted commands only with
  `BRIDGE_CLAIM_UNTARGETED=1`, for a `repo_id` in `BRIDGE_REPOS`, and not when the scheduler placed it elsewhere.
- **`error_refused` naming a field**: the kernel has no equivalent (for example `permission_mode`, `canvas`,
  `attachments`). Nothing is dropped silently; the result names the bus field.
- **`error_unknown_repo`**: the `repo_id` is not in `BRIDGE_REPOS`.
- **`contract_mismatch`**: the command's bus version is not the one the bridge was built against.
- **`error_interrupted`**: the bridge restarted while the turn was running. It is reported, never re-run.

## Rules

- Never paste a service token into a prompt, a file in a repo, or a log. Use a file secret.
- Live mode (`BRIDGE_MODE=live`) talks to a real Firebase project with your service account file. Point it at one only on purpose: the person who owns that project's data decides.
