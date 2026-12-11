// Pinned copy of the bus contract this bridge speaks: the Command, Claim, Result, Event, node-info, presence and
// runtime schemas, the path tables and BUS_CONTRACT_VERSION. Generated, not hand-edited: it is the part of the
// upstream contract (pinned in bus-contract.pin) that those exports reach, compiled to ESM with comments removed.
// Its one dependency is zod. Refresh it only together with a green `npm test` (the contract test fails when the
// contract adds a Command field src/fields.js does not classify).
import { z as z45 } from "zod";
import { z } from "zod";
import { z as z5 } from "zod";
import { z as z6 } from "zod";
var MESH_ADDRESS_KINDS = ["dos", "job", "role", "batch", "local", "daemon", "agent"];
var MESH_ADDRESS_RE = new RegExp(`^(.+)\\/(${MESH_ADDRESS_KINDS.join("|")})-([1-9][0-9]*)$`);
var MESH_ADDRESS_MAX = 160;
var MeshAddressSchema = z.string().min(5).max(MESH_ADDRESS_MAX).regex(MESH_ADDRESS_RE);
var NET_REFUSAL_CLASSES = [
  "hop_limit",
  "forged_sender",
  "personal",
  "halted_graph",
  "halted_session",
  "no_address",
  "not_ready",
  "policy",
  "group",
  "door",
  "limit",
  "freeze",
  "send_cap",
  "crew_budget"
];
var ELEMENT_NAME_RE = /^[a-z][a-z0-9._-]{0,79}$/;
var ELEMENT_SHA_RE = /^[0-9a-f]{40}$/;
var ELEMENT_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;
var ELEMENTS_MAX_PER_SESSION = 8;
var LoadedElementSchema = z5.object({
  name: z5.string().regex(ELEMENT_NAME_RE),

  ref: z5.string().regex(ELEMENT_REF_RE),

  sha: z5.string().regex(ELEMENT_SHA_RE),

  loaded_by: z5.string().min(3),
  at: z5.number().int().positive()
});
var MODE_NAME_RE = /^mode-[a-z][a-z0-9._-]{0,74}$/;
var LoadedModeSchema = z6.object({
  name: z6.string().regex(MODE_NAME_RE),
  ref: z6.string().regex(ELEMENT_REF_RE),
  sha: z6.string().regex(ELEMENT_SHA_RE),
  set_by: z6.string().min(3),
  at: z6.number().int().positive()
});
var FILE_LIMITS = {
  rtdb_max_bytes: 1e6,
  file_max_bytes: 1e8,
  outbox_turn_max_bytes: 25e7,

  url_ttl_ms: 6e5,
  outbox_max_files: 20
};
var PATHS = {
  commands: "/commands",
  results: "/results",
  cancel: "/cancel"
};
var CANCEL_PATHS = {
  all: "/cancel",
  forTask: (task_id) => `/cancel/${task_id}`
};
var CLAIM_PATHS = {
  all: "/claims",
  forTask: (task_id) => `/claims/${task_id}`
};
var BUS_CONTRACT_VERSION = 1;
var BusVersionField = z45.number().int().positive().optional().default(BUS_CONTRACT_VERSION);
var CANCEL_REASONS = ["operator", "halted", "moved", "timeout", "liveness", "limit", "ended"];
var CancelReasonSchema = z45.enum(CANCEL_REASONS);
var REFUSAL_REASONS = ["daemon_log_pending", "unrouted", "pilot_not_up", "pilot_reborn", "malformed_feed", "session_ended"];
var RefusalReasonSchema = z45.enum(REFUSAL_REASONS);
var DRAIN_REASONS = ["operator", "low_disk", "self_update"];
var AttachmentSchema = z45.object({
  filename: z45.string().min(1).max(255).refine((s) => !s.includes("/") && !s.includes("\\") && s !== "." && s !== "..", "filename must be a basename (no path separators or reserved names)"),
  content_base64: z45.string().min(1)
});
var StorageAttachmentSchema = z45.object({
  filename: AttachmentSchema.shape.filename,
  storage_path: z45.string().min(1).max(1024).refine((p) => p.startsWith("uploads/") && !p.split("/").some((seg) => seg === ".." || seg === "." || seg === ""), "storage_path must be under uploads/ with no empty or dot segments"),
  bytes: z45.number().int().min(1).max(FILE_LIMITS.file_max_bytes),
  media_type: z45.string().min(1).max(127).optional()
});
var CommandAttachmentSchema = z45.union([AttachmentSchema, StorageAttachmentSchema]);
var PERMISSION_MODES = [
  "default",
  "acceptEdits",
  "plan",
  "bypassPermissions",
  "auto",
  "dontAsk"
];
var PermissionModeSchema = z45.enum(PERMISSION_MODES);
var AuthorSchema = z45.object({
  name: z45.string().trim().min(1).max(100).regex(/^[^<>\r\n]+$/),
  email: z45.string().trim().min(3).max(254).regex(/^[^\s<>@]+@[^\s<>@]+$/)
});
var TraceIdField = z45.string().min(1).max(256);
var TraceSchema = z45.object({
  request_id: TraceIdField.optional(),
  run_id: TraceIdField.optional(),
  job_id: TraceIdField.optional(),
  task_id: TraceIdField.optional(),
  session_id: TraceIdField.optional(),
  graph_id: TraceIdField.optional(),

  batch_id: TraceIdField.optional()
});
var PILOT_LINK_MODES = ["steer", "watch"];
var PILOT_CHECK_KINDS = ["idle_30m", "stuck_4h", "archive"];
var TURN_ORIGIN_KINDS = ["person", "autopilot", "approval", "session", "job", "system", "pilot_feed"];
var TurnOriginSchema = z45.object({
  kind: z45.enum(TURN_ORIGIN_KINDS),

  by: z45.string().max(254).optional(),

  review_id: z45.string().max(128).optional(),

  decision: z45.string().max(32).optional(),

  role: z45.string().max(64).optional(),

  label: z45.string().max(120).optional(),

  session_id: z45.string().max(128).optional(),

  link_mode: z45.enum(PILOT_LINK_MODES).optional(),

  check: z45.enum(PILOT_CHECK_KINDS).optional()
});
var PACKET_HOP_STEPS = ["sent", "claimed", "judged", "started", "finished"];
var PACKET_PATH_MAX = 12;
var PacketHopSchema = z45.object({
  step: z45.enum(PACKET_HOP_STEPS),
  at: z45.number().int().positive(),
  node: z45.string().min(1).max(128),

  result: z45.enum(["allow", "deny", "ask"]).optional(),
  rules: z45.array(z45.string().min(1).max(100)).max(50).optional(),
  door: z45.string().min(1).max(400).optional(),
  reason_class: z45.enum(NET_REFUSAL_CLASSES).optional().catch(void 0)
});
var PacketPathSchema = z45.array(PacketHopSchema).max(PACKET_PATH_MAX);
var RESULT_SENT_MAX = 50;
var TurnActionsSchema = z45.object({
  tools: z45.record(z45.string().min(1).max(100), z45.number().int().nonnegative()).default({}),
  files_changed: z45.number().int().nonnegative().default(0),
  commits: z45.number().int().nonnegative().default(0),
  prs: z45.number().int().nonnegative().default(0),
  deploys: z45.number().int().nonnegative().default(0),
  galt: z45.record(z45.string().min(1).max(32), z45.number().int().nonnegative()).default({})
});
var REPORT_TEMPLATE_ID_RE = /^[a-z][a-z0-9_-]{0,39}$/;
var ReportRequestSchema = z45.object({

  template: z45.string().regex(REPORT_TEMPLATE_ID_RE),

  version: z45.number().int().positive().optional(),

  required: z45.boolean(),

  disabled_by: z45.union([z45.object({ uid: z45.string().min(1), email: z45.string().min(3) }), z45.literal("tenant")]).optional(),
  disabled_at: z45.number().int().positive().optional(),

  source: z45.enum(["session", "job", "role", "tenant", "builtin"]).optional()
});
var ReportRecordSchema = z45.object({
  template: z45.string().min(1),
  version: z45.number().int().positive(),

  fields: z45.record(z45.string(), z45.union([z45.string(), z45.array(z45.string())]))
});
var BATCH_BRANCH_RE = /^batch\/[a-z0-9][a-z0-9-]{1,39}\/(?:integration|TASK-\d{1,6})$/;
var GIT_BRANCH_RE = /^[A-Za-z0-9_][A-Za-z0-9._/-]{0,199}$/;
var COMMAND_EDGE_KINDS = ["message", "ask", "answer", "fanout", "merge"];
var NODE_CAPABILITY_RE = /^[a-z][a-z0-9_-]{0,39}$/;
var NodeCapabilitySchema = z45.object({
  name: z45.string().regex(NODE_CAPABILITY_RE),
  version: z45.string().min(1).max(120).optional(),
  detail: z45.string().min(1).max(120).optional()
});
var RoutedSchema = z45.object({
  node_id: z45.string().min(1),
  account_key: z45.string().min(1).optional(),
  mode: z45.enum(["auto", "pin", "fallback", "session", "move"]),
  why: z45.string().max(300),
  runner_up: z45.object({
    node_id: z45.string().min(1),
    account_key: z45.string().min(1).optional(),
    score: z45.number(),
    lost_on: z45.string().max(200)
  }).optional()
});
var PROFILES = ["autopilot", "pilot_readonly", "crew_reader", "crew_reader_web"];
var CommandSchema = z45.object({
  v: BusVersionField,
  prompt: z45.string().min(1),
  repo_id: z45.string().min(1),
  created_at: z45.number().int().positive(),
  model: z45.string().min(1).optional(),
  system_prompt: z45.string().min(1).optional(),
  allowed_tools: z45.array(z45.string().min(1)).min(1).optional(),
  disallowed_tools: z45.array(z45.string().min(1)).min(1).optional(),
  target_node_id: z45.string().min(1).optional(),
  name: z45.string().trim().min(1).max(100).optional(),

  resume_from_session_id: z45.string().min(1).optional(),

  fork_from_session_id: z45.string().min(1).optional(),

  daemon: z45.object({ name: z45.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/), session_id: z45.string().optional() }).optional(),

  work: z45.object({
    kind: z45.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),

    fields: z45.record(z45.string().regex(/^[a-z][a-z0-9_]{0,39}$/), z45.string().max(2e3)).default({})
  }).optional(),

  elements: z45.array(LoadedElementSchema).max(ELEMENTS_MAX_PER_SESSION).optional(),

  mode: LoadedModeSchema.optional(),

  role_assignment: z45.object({
    role_id: z45.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
    version: z45.number().int().min(1),
    mode: z45.enum(["shadow", "active"]),
    assigned_by: z45.string().min(1),
    at: z45.number().int().positive()
  }).optional(),

  account_key: z45.string().min(1).optional(),

  routed: RoutedSchema.optional().catch(void 0),

  account_move: z45.boolean().optional(),

  from: z45.object({
    node_id: z45.string().min(1).max(128),
    session_id: z45.string().min(1).max(128).optional(),
    task_id: z45.string().min(1).max(128).optional(),
    hops: z45.number().int().min(1).max(16),

    chain: z45.string().min(1).max(128).optional(),
    depth: z45.number().int().min(1).max(64).optional(),

    crew: z45.string().min(2).max(48).optional(),

    repo_id: z45.string().min(1).max(128).optional(),
    agent: z45.string().min(1).max(32).optional(),

    edge: z45.enum(COMMAND_EDGE_KINDS).optional(),
    reply: z45.boolean().optional(),
    answer_to: z45.string().min(1).max(128).optional(),

    work: z45.object({ daemon: z45.string().min(1).max(64), id: z45.string().min(1).max(128) }).optional(),

    address: MeshAddressSchema.optional(),

    pilot: z45.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/).optional()
  }).optional(),

  path: PacketPathSchema.optional().catch(void 0),

  profile: z45.enum(PROFILES).optional(),

  cwd: z45.string().min(1).max(1024).optional(),

  autopilot_turn: z45.object({ role: z45.string().min(1), decision: z45.string().min(1) }).optional(),

  origin: TurnOriginSchema.optional().catch(void 0),

  role: z45.string().regex(/^[a-z][a-z0-9_-]{0,63}$/).optional(),

  permission_mode: PermissionModeSchema.optional(),

  resume_on_restart: z45.boolean().optional(),

  max_turns: z45.number().int().positive().optional(),

  budget_usd: z45.number().positive().optional(),

  attachments: z45.array(CommandAttachmentSchema).min(1).max(10).optional(),

  add_dir: z45.array(z45.string().min(1).refine((s) => s.startsWith("/"), "add_dir entries must be absolute paths")).max(10).optional(),

  add_repo_ids: z45.array(z45.string().min(1)).min(1).max(10).optional(),

  partial_streaming: z45.boolean().optional(),

  canvas: z45.boolean().optional(),

  append_system_prompt: z45.string().min(1).optional(),

  effort: z45.enum(["low", "medium", "high", "xhigh", "max", "ultracode"]).optional(),

  kind: z45.string().min(1).optional().default("claude"),

  author: AuthorSchema.optional().catch(void 0),

  trace: TraceSchema.optional().catch(void 0),

  report: ReportRequestSchema.optional(),

  isolation: z45.enum(["worktree", "checkout"]).optional(),

  graph_id: z45.string().regex(/^[A-Za-z0-9_-]{1,160}$/).optional(),

  script: z45.string().regex(/^[a-z][a-z0-9_-]{0,63}$/).optional(),
  args: z45.array(z45.string().max(256).refine((a) => !a.includes("\0"), "no NUL in an arg")).max(64).optional(),
  branch: z45.object({
    name: z45.string().regex(BATCH_BRANCH_RE),
    base: z45.string().regex(GIT_BRANCH_RE).refine((b) => !b.split("/").includes(".."), "no .. in a branch")
  }).optional(),

  needs: z45.array(z45.string().regex(NODE_CAPABILITY_RE)).min(1).max(10).optional()
});
var UsageWindowSchema = z45.object({

  utilization: z45.number().nonnegative(),

  resets_at: z45.number().int().positive().nullable().default(null),

  observed_at: z45.number().int().positive().optional()
});
var AccountRateLimitsSchema = z45.object({

  status: z45.string().nullable().default(null),

  rate_limit_type: z45.string().nullable().default(null),

  resets_at: z45.number().int().positive().nullable().default(null),

  windows: z45.record(z45.string(), UsageWindowSchema).default({}),

  overage_status: z45.string().nullable().default(null),
  is_using_overage: z45.boolean().nullable().default(null),

  observed_at: z45.number().int().positive(),

  source: z45.enum(["dispatch", "probe"])
});
var RESULT_STATUSES = [
  "success",
  "error_unknown_repo",
  "error_runner_failed",
  "error_cancelled",
  "error_budget_exceeded",

  "error_unknown_agent",

  "error_not_implemented",

  "error_auth_failed",

  "error_rate_limited",

  "error_account_unavailable",

  "error_node_draining",

  "error_interrupted",

  "error_expired",

  "error_refused",

  "error_invalid_command",

  "error_stalled"
];
var ERROR_CLASSES = [
  "infra_node",
  "infra_runner",
  "usage_limit",
  "account_unavailable",
  "auth_failed",
  "liveness",
  "timeout",
  "budget_exceeded",
  "expired",
  "agent_failed",
  "agent_refused",
  "agent_blocked",
  "config_invalid",
  "request_invalid",
  "refused",
  "halted",
  "cancelled",
  "rtdb",
  "unknown"
];
var ErrorClassSchema = z45.enum(ERROR_CLASSES);
var RESTART_BY = ["update", "restart_pressed", "handover", "watchdog", "crash", "stopped", "router_silent"];
var AFTER_RESTART = ["resumed", "reported", "left_queued"];
var InterruptionSchema = z45.object({
  by: z45.enum(RESTART_BY).catch("crash"),
  next: z45.enum(AFTER_RESTART).catch("reported"),

  detail: z45.string().max(300).optional(),

  to_sha: z45.string().max(64).optional(),

  requested_by: z45.string().max(128).optional()
});
var CLAIM_STATES = ["waiting", "running"];
var ClaimWaitingForSchema = z45.object({
  kind: z45.literal("process_slot"),
  ahead: z45.number().int().nonnegative(),
  since: z45.number()
});
var ClaimSchema = z45.object({
  v: z45.number().int(),
  node_id: z45.string().min(1),

  boot_id: z45.string().min(1),

  instance_id: z45.string().min(1).optional(),
  claimed_at: z45.number(),
  state: z45.enum(CLAIM_STATES),

  session_id: z45.string().min(1),
  started_at: z45.number().optional(),

  interruption: InterruptionSchema.optional().catch(void 0),

  waiting_for: ClaimWaitingForSchema.optional().catch(void 0)
});
var MEDIA_ID_PATTERN = /^[a-f0-9]{32}$/;
var ResultOutputSchema = z45.object({
  filename: z45.string().min(1).max(255),
  media_type: z45.string().min(1),
  bytes: z45.number().int().nonnegative(),
  media_id: z45.string().regex(MEDIA_ID_PATTERN).optional(),
  omitted: z45.string().min(1).optional(),

  store: z45.literal("storage").optional(),
  storage_path: z45.string().min(1).max(1024).optional()
});
var LOCAL_SESSION_ORIGINS = ["desktop", "terminal", "ide", "other"];
var AgentInfoSchema = z45.object({
  model: z45.string().max(120).optional(),
  provider: z45.string().max(60).optional(),
  brain: z45.object({ size: z45.string().max(40).optional(), bytes: z45.number().min(0).optional(), root: z45.string().max(200).optional() }).optional(),
  role: z45.boolean().optional(),

  probe: z45.string().max(80).optional(),
  context: z45.record(z45.string(), z45.unknown()).optional(),
  nudges: z45.unknown().optional()
});
var ResultDocSchema = z45.object({
  v: BusVersionField,
  task_id: z45.string().min(1),
  session_id: z45.string().min(1),
  repo_id: z45.string().min(1),
  status: z45.enum(RESULT_STATUSES),
  prompt: z45.string(),
  result_text: z45.string().nullable().default(null),
  exit_code: z45.number().int().nullable().default(null),
  stderr: z45.string().nullable().default(null),
  duration_ms: z45.number().int().nonnegative().nullable().default(null),
  total_cost_usd: z45.number().nonnegative().nullable().default(null),

  agent_info: AgentInfoSchema.optional().catch(void 0),

  turn_cost_usd: z45.number().nonnegative().nullable().optional(),
  num_turns: z45.number().int().nonnegative().nullable().default(null),
  finished_at: z45.number().int().positive(),
  error: z45.string().nullable().default(null),

  interruption: InterruptionSchema.optional().catch(void 0),

  error_class: ErrorClassSchema.optional(),
  error_words: z45.string().optional(),

  cancel_reason: CancelReasonSchema.optional().catch(void 0),

  refusal_reason: RefusalReasonSchema.optional().catch(void 0),

  first_turn: z45.boolean().optional().catch(void 0),

  graph_id: z45.string().min(1).max(160).optional().catch(void 0),
  node_id: z45.string().min(1).nullable().optional(),
  name: z45.string().max(100).nullable().optional(),

  resumed_from: z45.string().min(1).nullable().optional(),

  forked_from: z45.string().min(1).nullable().optional(),

  forked_from_origin: z45.enum(LOCAL_SESSION_ORIGINS).nullable().optional(),

  author: AuthorSchema.optional(),

  autopilot_turn: z45.object({ role: z45.string().min(1), decision: z45.string().min(1) }).optional().catch(void 0),

  origin: TurnOriginSchema.optional().catch(void 0),

  from: z45.object({
    node_id: z45.string(),
    session_id: z45.string().optional(),
    task_id: z45.string().optional(),
    hops: z45.number().int(),

    repo_id: z45.string().optional(),
    agent: z45.string().optional(),
    edge: z45.enum(COMMAND_EDGE_KINDS).optional(),
    reply: z45.boolean().optional(),
    answer_to: z45.string().optional(),
    address: z45.string().optional(),

    pilot: z45.string().optional()
  }).optional(),

  address: z45.string().optional().catch(void 0),

  held: z45.lazy(() => ResultHeldSchema).optional().catch(void 0),

  usage_tokens: z45.object({
    input: z45.number().int().nonnegative(),
    cached_input: z45.number().int().nonnegative().optional(),
    output: z45.number().int().nonnegative(),
    reasoning_output: z45.number().int().nonnegative().optional(),

    cache_read: z45.number().int().nonnegative().optional(),
    cache_write: z45.number().int().nonnegative().optional(),
    subagents: z45.number().int().nonnegative().optional(),

    context: z45.number().int().nonnegative().optional(),
    context_cap: z45.number().int().positive().optional(),

    compactions: z45.number().int().positive().optional(),
    models: z45.record(z45.string(), z45.object({
      input: z45.number().int().nonnegative(),
      cache_read: z45.number().int().nonnegative(),
      cache_write: z45.number().int().nonnegative(),
      output: z45.number().int().nonnegative()
    })).optional()
  }).nullable().optional(),

  kind: z45.string().min(1).optional(),

  account_key: z45.string().min(1).nullable().optional(),

  rate_limits: AccountRateLimitsSchema.nullable().optional(),

  outputs: z45.array(ResultOutputSchema).optional(),

  add_repo_ids: z45.array(z45.string().min(1)).max(10).optional(),

  continued_turns: z45.number().int().positive().optional(),

  handed_over: z45.string().optional(),

  slot_wait_ms: z45.number().int().nonnegative().optional().catch(void 0),

  blocked_ms: z45.number().int().nonnegative().optional().catch(void 0),

  blocked_ms_breakdown: z45.object({
    session_wait_ms: z45.number().int().nonnegative().optional().catch(void 0),
    crew_wait_ms: z45.number().int().nonnegative().optional().catch(void 0),
    poll_ms: z45.number().int().nonnegative().optional().catch(void 0),
    gate_test_ms: z45.number().int().nonnegative().optional().catch(void 0),
    deploy_ms: z45.number().int().nonnegative().optional().catch(void 0)
  }).optional().catch(void 0),

  model_ms: z45.number().int().nonnegative().optional().catch(void 0),

  trace: TraceSchema.optional().catch(void 0),

  report: ReportRecordSchema.optional().catch(void 0),

  canvas: z45.boolean().optional().catch(void 0),

  report_missing: z45.boolean().optional(),

  worktree: z45.object({
    path: z45.string().min(1),
    branch: z45.string().min(1),
    base: z45.string()
  }).optional().catch(void 0),

  moved_from: z45.object({
    account_key: z45.string().min(1).nullable(),
    node_id: z45.string().min(1)
  }).optional().catch(void 0),

  path: PacketPathSchema.optional().catch(void 0),

  sent: z45.array(z45.string().min(1).max(128)).max(RESULT_SENT_MAX).optional().catch(void 0),
  sent_more: z45.number().int().positive().optional().catch(void 0),

  actions: TurnActionsSchema.optional().catch(void 0),

  ended_session: z45.object({ at: z45.number().int().positive(), by: z45.string().min(1).max(254) }).optional().catch(void 0)
});
var NODE_PATHS = {
  nodes: "/nodes",
  nodeInfo: (id) => `/nodes/${id}/info`,
  nodePresence: (id) => `/nodes/${id}/presence`,
  nodeRuntime: (id) => `/nodes/${id}/runtime`,

  nodeLoad: (id) => `/nodes/${id}/load`,

  activeInstance: (id) => `/nodes/${id}/active_instance`,

  instances: (id) => `/nodes/${id}/instances`,
  instance: (id, instance_id) => `/nodes/${id}/instances/${instance_id}`
};
var NetworkInterfaceSchema = z45.object({
  name: z45.string(),
  address: z45.string(),
  family: z45.enum(["IPv4", "IPv6"]),
  mac: z45.string(),
  internal: z45.boolean()
});
var AgentIdentitySchema = z45.object({
  version: z45.string().nullable().default(null),
  user_email: z45.string().nullable().default(null),
  org_id: z45.string().nullable().default(null),
  org_name: z45.string().nullable().default(null),
  subscription_type: z45.string().nullable().default(null)
});
var ModelOptionSchema = z45.object({
  id: z45.string().min(1),
  label: z45.string().min(1),

  ultracode: z45.boolean().optional()
});
var EffortOptionSchema = z45.object({
  value: z45.string().min(1),
  label: z45.string().min(1),
  caveat: z45.string().optional()
});
var AgentCapabilitiesSchema = z45.object({
  models: z45.array(ModelOptionSchema).default([]),
  efforts: z45.array(EffortOptionSchema).default([])
});
var AgentStatusSchema = z45.object({

  state: z45.string().min(1).max(40),
  why: z45.string().max(300),

  capacity: z45.object({ slots: z45.number().int().min(1), in_use: z45.number().int().min(0) }).optional().catch(void 0),

  kernel: z45.object({ sha: z45.string().nullable(), behind: z45.number().int().min(0).nullable() }).optional().catch(void 0),

  probe: z45.object({ age_ms: z45.number().min(0).nullable(), model: z45.string().nullable() }).optional().catch(void 0),

  brain: z45.object({ size: z45.string().nullable(), bytes: z45.number().min(0).nullable() }).optional().catch(void 0)
});
var NodeInfoSchema = z45.object({

  capabilities: z45.array(NodeCapabilitySchema).max(20).optional().catch(void 0),

  net: z45.object({
    enforcing: z45.boolean(),
    doors_enabled: z45.boolean(),
    contract_version: z45.string().min(1).max(40),
    agent_user: z45.boolean()
  }).optional().catch(void 0),
  node_id: z45.string().min(1),
  hostname: z45.string(),
  platform: z45.string(),
  arch: z45.string(),
  node_version: z45.string(),

  claude_version: z45.string().nullable().default(null),
  ai_router_version: z45.string(),
  cpu_count: z45.number().int().positive(),
  total_memory_mb: z45.number().int().positive(),
  started_at: z45.number().int().positive(),

  os_version: z45.string().optional(),

  kernel: z45.string().optional(),

  timezone: z45.string().optional(),

  locale: z45.string().optional(),

  cpu_model: z45.string().optional(),

  cpu_speed_mhz: z45.number().int().positive().optional().catch(void 0),

  disk_total_gb: z45.number().positive().optional().catch(void 0),

  local_interfaces: z45.array(NetworkInterfaceSchema).optional(),

  primary_mac: z45.string().nullable().optional(),
  pid: z45.number().int().positive().optional(),
  data_dir: z45.string().optional(),
  repos_root: z45.string().optional(),

  os_name: z45.string().nullable().optional(),

  claude_user_email: z45.string().nullable().optional(),
  claude_org_id: z45.string().nullable().optional(),
  claude_org_name: z45.string().nullable().optional(),

  claude_subscription_type: z45.string().nullable().optional(),

  agents: z45.record(z45.string(), AgentIdentitySchema).optional(),

  available_agents: z45.array(z45.string()).optional(),

  agent_status: z45.record(z45.string(), AgentStatusSchema).optional().catch(void 0),

  agent_capabilities: z45.record(z45.string(), AgentCapabilitiesSchema).optional(),

  git_sha: z45.string().optional(),

  git_tag_distance: z45.string().optional(),

  bus_features: z45.array(z45.string().min(1)).optional()
});
var NodePresenceSchema = z45.object({
  online: z45.boolean(),
  connected_at: z45.number().int().positive(),
  last_seen: z45.number().int().positive().optional()
});
var NodeRuntimeSchema = z45.object({
  refreshed_at: z45.number().int().positive(),
  process_uptime_s: z45.number().nonnegative(),
  load_avg_1m: z45.number().nonnegative(),
  load_avg_5m: z45.number().nonnegative(),
  load_avg_15m: z45.number().nonnegative(),
  free_memory_mb: z45.number().int().nonnegative(),
  free_disk_gb: z45.number().nonnegative().nullable().default(null),
  public_ip: z45.string().nullable().default(null),

  draining: z45.boolean().optional(),

  drain_reason: z45.enum(DRAIN_REASONS).optional().catch(void 0),

  worktrees: z45.object({
    count: z45.number().int().nonnegative(),
    kept: z45.array(z45.object({
      repo_id: z45.string().min(1),
      session_id: z45.string().min(1),
      path: z45.string().min(1),
      branch: z45.string(),
      why: z45.string()
    })).max(20).default([])
  }).optional().catch(void 0)
});
var EVENT_PATHS = {
  events: (task_id) => `/events/${task_id}`
};
var EventDocSchema = z45.object({
  v: BusVersionField,
  event: z45.unknown(),
  normalized: z45.unknown().optional(),
  received_at: z45.number().int().positive()
});
var GUARD_TIERS = ["review", "halt"];
var GATE_ACTIONS = ["deploy", "rules", "data", "merge", "repo_create"];
var GATE_ENVS = ["dev", "stage", "prod", "galt", "unknown"];
var GATE_DECISIONS = ["allow", "review", "block"];
var GateActionSchema = z45.object({
  action: z45.enum(GATE_ACTIONS),
  env: z45.enum(GATE_ENVS),

  repo: z45.string().min(1).max(64).nullable(),

  target: z45.string().min(1).max(200),

  decision: z45.enum(GATE_DECISIONS)
});
var ResultHeldSchema = z45.object({
  tier: z45.enum(GUARD_TIERS),
  reviews: z45.array(z45.string().min(1)).min(1).max(20),
  entry: z45.object({ id: z45.string().min(1), title: z45.string().min(1) }),
  tool: z45.string().min(1),
  target: z45.string().max(500),
  why: z45.string().max(500),
  graph_id: z45.string().min(1).optional(),

  actions: z45.array(GateActionSchema).max(20).optional().catch(void 0)
});
export { BUS_CONTRACT_VERSION, CANCEL_PATHS, CLAIM_PATHS, ClaimSchema, CommandSchema, EVENT_PATHS, EventDocSchema, NODE_PATHS, NodeInfoSchema, NodePresenceSchema, NodeRuntimeSchema, PATHS, ResultDocSchema };
