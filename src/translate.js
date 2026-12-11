import { BUS_CONTRACT_VERSION } from "./contract.js";
import { FIELDS, KERNEL_TO_GALT } from "./fields.js";

// galt Command -> kernel POST /v1/commands body, or a named refusal.
// Returns { body } or { refuse: { status, code, words } }.
export function translate(cmd, { repos }) {
  const v = cmd.v ?? BUS_CONTRACT_VERSION;
  if (v !== BUS_CONTRACT_VERSION) {
    return refuse("contract_mismatch", `bridge speaks bus contract v${BUS_CONTRACT_VERSION}, command is v${v}`);
  }
  if (typeof cmd.prompt !== "string" || cmd.prompt === "" || typeof cmd.repo_id !== "string") {
    return refuse("invalid_command", "command needs a prompt and a repo_id");
  }
  // Every present field is classified; one the table does not know is refused, never dropped.
  const present = Object.keys(cmd).filter((f) => cmd[f] !== undefined && cmd[f] !== null);
  const refused = present.filter((f) => !FIELDS[f] || FIELDS[f].how === "refuse");
  if (refused.length > 0) {
    return refuse("unsupported_field", `this kernel node cannot honour: ${refused.join(", ")}`);
  }
  const cwd = repos[cmd.repo_id];
  if (!cwd) {
    return { refuse: { status: "error_unknown_repo", code: "unknown_repo", words: `no workspace mounted for repo ${cmd.repo_id}` } };
  }
  // The kernel's bus version is the string "1.0"; galt's is the integer 1. Checked above, restamped here.
  const args = { prompt: cmd.prompt, cwd };
  const body = { v: "1.0", kind: "immediate", skill: "rasa.core.chat", args, permission: "non_interactive" };
  for (const f of present) {
    const m = FIELDS[f];
    if (m.how === "args") args[m.to] = cmd[f];
    else if (m.how === "forward") body[m.to] = cmd[f];
  }
  // galt `kind` is the runner: claude / codex pick the kernel engine, anything else is the
  // kernel's runner_kind (its own `kind` is immediate|scheduled|workflow).
  if (cmd.kind === undefined || cmd.kind === null || cmd.kind === "claude" || cmd.kind === "codex") body.engine = cmd.kind ?? "claude";
  else {
    body.engine = "claude";
    body.runner_kind = cmd.kind;
  }
  return { body };
}

// A refusal the kernel gave for fields it named, said back in the sender's (galt's) names.
export function galtNames(kernelWords) {
  const m = /^unsupported fields?: (.+)$/.exec(kernelWords ?? "");
  if (!m) return null;
  return m[1].split(",").map((n) => KERNEL_TO_GALT[n.trim()] ?? n.trim()).join(", ");
}

function refuse(code, words) {
  return { refuse: { status: "error_refused", code, words } };
}
