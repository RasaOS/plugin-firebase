// One contract-valid sample value per CommandSchema field that carries one (path/branch have none here).
export const SAMPLE = {
  system_prompt: "be brief", append_system_prompt: "and kind", allowed_tools: ["Read"], disallowed_tools: ["Bash"],
  max_turns: 3, budget_usd: 1.5, effort: "high", add_dir: ["/work/extra"], fork_from_session_id: "sess-fork",
  account_key: "acct", profile: "pilot_readonly", origin: { kind: "person", by: "a@b.co" },
  author: { name: "A B", email: "a@b.co" }, trace: { request_id: "r1" },
  report: { template: "weekly", required: false }, isolation: "worktree", needs: ["xcode"],
  script: "cleanup", args: ["--dry"], kind: "script",
  attachments: [{ filename: "a.png", content_base64: "aGk=" }], permission_mode: "plan",
  daemon: { name: "d", state: "started" }, work: { kind: "review", fields: { pr: "12" } }, role_assignment: { role_id: "integrator", version: 1, mode: "active", assigned_by: "a@b.co", at: 1 },
  account_move: true, from: { node_id: "x", session_id: "s", repo_id: "r1", mode: "move", hops: 1 }, path: undefined, autopilot_turn: { role: "r", decision: "d" },
  role: "integrator", add_repo_ids: ["r2"], partial_streaming: true, canvas: true, graph_id: "g1", branch: undefined,
  cwd: "/work/crew", resume_on_restart: true,
  elements: [{ name: "module-tasks", ref: "v1.0.0", sha: "0123456789abcdef0123456789abcdef01234567", loaded_by: "a@b.co", at: 1 }],
};
