// TASK-466: where every galt Command field goes. One table, so a field is never dropped
// by accident: test/contract.test.js asserts it covers exactly the keys of galt's own
// CommandSchema, no more and no fewer.
//
//   bridge   consumed by the bridge itself (version check, routing, the workspace lookup, a label)
//   args     becomes a field of the kernel skill's args (rasa.core.chat)
//   engine   `kind` of claude/codex picks the kernel engine; any other kind is forwarded as runner_kind
//   forward  sent to the kernel under the name in `to`. The kernel then either honours it or refuses it
//            by name (`unsupported_field`), and the bridge turns that refusal into error_refused
//            naming the galt field. A field the kernel starts to honour needs no bridge change.
//   refuse   the bridge refuses it by name before the kernel is called: the kernel has no field of
//            that name (it would strip it silently), or it takes the field but does not act on it.
export const FIELDS = {
  v: { how: "bridge" },
  prompt: { how: "bridge" }, // args.prompt
  repo_id: { how: "bridge" }, // looked up in the bridge's repo -> workspace map, sent as args.cwd
  created_at: { how: "bridge" },
  target_node_id: { how: "bridge" },
  name: { how: "bridge" }, // a display label DevelopOS reads from the command doc; no execution meaning
  model: { how: "args", to: "model" },
  resume_from_session_id: { how: "args", to: "session_id" },
  kind: { how: "engine", renamed: "runner_kind" },

  system_prompt: { how: "forward", to: "system_prompt" },
  append_system_prompt: { how: "forward", to: "append_system_prompt" },
  allowed_tools: { how: "forward", to: "allowed_tools" },
  disallowed_tools: { how: "forward", to: "disallowed_tools" },
  max_turns: { how: "forward", to: "max_turns" },
  budget_usd: { how: "forward", to: "budget_usd" },
  effort: { how: "forward", to: "effort" },
  add_dir: { how: "forward", to: "add_dir" },
  fork_from_session_id: { how: "forward", to: "fork_from_session_id" },
  account_key: { how: "forward", to: "account_key" },
  profile: { how: "forward", to: "profile" },
  origin: { how: "forward", to: "origin" },
  author: { how: "forward", to: "author" },
  trace: { how: "forward", to: "trace" },
  report: { how: "forward", to: "report" },
  isolation: { how: "forward", to: "isolation" },
  needs: { how: "forward", to: "needs" },
  script: { how: "forward", to: "script" },
  args: { how: "forward", to: "script_args" },

  // The kernel takes `attachments` (image blocks with a mime) but the chat skill never reads them,
  // and galt's shape ({filename, content_base64}) has no mime to map from.
  attachments: { how: "refuse" },
  // The kernel has no field of these names: forwarded, they would be stripped without a word.
  permission_mode: { how: "refuse" },
  daemon: { how: "refuse" },
  work: { how: "refuse" },
  role_assignment: { how: "refuse" },
  account_move: { how: "refuse" },
  from: { how: "refuse" },
  path: { how: "refuse" },
  autopilot_turn: { how: "refuse" },
  role: { how: "refuse" },
  add_repo_ids: { how: "refuse" },
  partial_streaming: { how: "refuse" },
  canvas: { how: "refuse" },
  graph_id: { how: "refuse" },
  branch: { how: "refuse" },
  // cwd names a directory on the sender's side (a crew's worktree); this node's folders come only from BRIDGE_REPOS via
  // repo_id, so it is refused rather than guessed. resume_on_restart is a router-side session setting the kernel has no
  // equivalent of; `mode` is the note of which mode the loaded `elements` came from, and `elements` is refused above.
  cwd: { how: "refuse" },
  mode: { how: "refuse" },
  resume_on_restart: { how: "refuse" },
  // Elements a person loaded into the session, pinned to a commit (galt ADR roles-are-element-modules D5).
  // The router materialises each bundle and hands it to claude; the kernel has no equivalent, and running
  // the turn without them would silently run it without the role the person loaded, so it is refused.
  elements: { how: "refuse" },
  // Placement D7: the scheduler's note of which node it chose and why. It is why the command is here, not
  // something to run; this node neither acts on it nor can answer it, so the bridge consumes it.
  routed: { how: "bridge" },
};

// kernel field name -> galt field name, for refusals that come back from the kernel.
export const KERNEL_TO_GALT = {
  runner_kind: "kind",
  script_args: "args",
  ...Object.fromEntries(Object.entries(FIELDS).filter(([, f]) => f.how === "forward").map(([g, f]) => [f.to, g])),
};
