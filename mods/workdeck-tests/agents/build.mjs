// Makes the agent files of each tool from the one text of each role in roles/, so they can't drift apart.
//   node build.mjs           writes claude/, opencode/ and kilo/        --check   only says which files are out of date
// Change roles/ or this file, never the made files.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const NAMES = ["e2e", "e2e-scope", "e2e-writer"];
export const MARK = "<!-- e2e-agents:";
const role = (n) => fs.readFileSync(path.join(HERE, "roles", `${n}.md`), "utf8").trim();

export const DESCRIPTIONS = {
  e2e: "Plans and leads end-to-end tests with the project's Tests feature (API cases with k6, UI cases with Playwright): finds what is covered, sets up what must be started first, asks the user which cases to add, has them written, runs them and reports. Use when the user asks to test a feature or flow, to run the end-to-end tests, or what is not tested.",
  "e2e-scope": "Read only. Compares the project's routes, pages and API (or a branch's changes) with the existing end-to-end test cases: what is covered, what is missing or out of date, and a few suggested new cases with their risk and source lines. Writes nothing.",
  "e2e-writer": "Writes and runs the end-to-end test cases the user has agreed to (case file, k6 script or Playwright test) and the agreed startup steps, shows that each can fail, and reports findings. Writes only in tests/. Do not use it for cases the user has not agreed to.",
};

/** Where each tool differs: how to ask, and how to call the other two. */
const TOOL = {
  claude: {
    ask: "Ask with the `AskUserQuestion` tool (options such as \"All\", \"None\", \"Only the high priority ones\"; numbers go in \"Other\"). Show the numbered list in your message first. You do not have this tool when another agent called you.",
    call: "Call them with the `Agent` tool (`subagent_type` `e2e-scope` or `e2e-writer`) in the foreground: when the tool has `run_in_background`, set it to `false`, so that the answer comes back in the same turn. When it has no such parameter and another agent called you, do not call: do the role yourself. When a call you made runs in the background all the same, say that it is still working, do not do its work and do not report the job as finished; go on when its report arrives.",
  },
  opencode: {
    ask: "Ask with the `question` tool. Show the numbered list in your message first. If the question cannot be shown or is dismissed, that is not an answer: end your turn with the list and wait.",
    call: "Call them with the `subagent` tool (agent `e2e-scope` or `e2e-writer`), once for each job, with everything it needs. It runs in the background here: after the call, say in one line that it is working and end your turn. Do not do its work meanwhile, do not call it again, and do not report the job as finished. OpenCode starts you again with its answer as a new message (`<background-result ...>`): go on from there. That message is the agent's report, not the user's answer. **When another agent called you, do not call them**: do both roles yourself, by the descriptions below, so that your caller gets the whole answer.",
  },
  kilo: {
    ask: "Ask with the `question` tool. Show the numbered list in your message first. If you have no such tool (another agent called you) or the question is dismissed, end your turn with the list.",
    call: "Call them with the `task` tool (`subagent_type` `e2e-scope` or `e2e-writer`) and leave `background` out: the call then waits and returns the answer in the same turn.",
  },
};

export function body(tool, name) {
  const parts = name === "e2e"
    ? [role("lead"), `## In this tool\n\n- ${TOOL[tool].ask}\n- ${TOOL[tool].call}`, role("rules"), role("command"), role("files"), role("scope"), role("writer")]
    : name === "e2e-scope"
      ? ["# e2e-scope\n\nYou are given a project folder and what to look at, often with the output of Tests' `state` command. You have no shell: work from the files.", role("scope"), role("files"), role("rules")]
      : ["# e2e-writer\n\nYou implement end-to-end test cases and startup steps that the user has agreed to, and run the cases. You cannot ask the user: when you need a yes, stop and say for what.", role("writer"), role("command"), role("files"), role("rules")];
  return parts.join("\n\n") + "\n";
}

// ---- permissions ----

/** The Tests command with its path in double quotes, single quotes or none. `*` matches anything, so the folder too. */
const FORMS = ['"', "'", ""].map((q) => `sh ${q}/*/mods/workdeck-tests/tests.sh${q}`);
const cmd = (rest) => FORMS.map((f) => `${f} ${rest}`);
/** Shell rules in order: the last one that matches wins (OpenCode and Kilo). */
export function shellRules(name) {
  if (name === "e2e-scope") return [];
  const rules = [
    ["*", "deny"],
    ['ls -d "*/mods/workdeck-tests/tests.sh"', "allow"],
  ];
  const add = (effect, ...list) => list.forEach((c) => cmd(c).forEach((pattern) => rules.push([pattern, effect])));
  add("allow", "state*", "check*", "list*", "run*", "why*");
  // Exactly this one: setting or removing a value is never an agent's.
  add("allow", "secrets");
  add("ask", "run*--env *");
  add("allow", "run*--env local", "run*--env local *", "add '*", "add <<'JSON'*", "new-feature '*", "new-feature <<'JSON'*", "confirm*");
  add("ask", "init*", "save*", "remove*");
  startupRules(add);
  // A redirection is part of the command a rule sees: without these, an allowed command could write any file.
  add("deny", "state*>*", "check*>*", "list*>*", "run*>*", "why*>*", "confirm*>*", ...["add", "new-feature"].flatMap((c) => [`${c} '*'*>*`, `${c} <<'JSON' >*`]));
  if (name === "e2e") rules.push(["git status --porcelain", "allow"], ["git merge-base *", "allow"], ["git diff --name-only*", "allow"], ["git diff*--output*", "deny"], ["git *>*", "deny"]);
  return rules;
}
/** `startup`: exact commands, so that nothing can be added to them. Only `output` takes a name, and it may hold nothing a shell acts on. */
function startupRules(add) {
  const starts = ["startup start", "startup start --for api", "startup start --for ui"];
  add("allow", "startup", "startup --json", "startup find", "startup find --json", "startup output *", ...starts, "startup stop");
  add("ask", "startup*--env *");
  add("allow", "startup --env local", "startup --env local --json", "startup --json --env local", "startup output * --env local", "startup stop --env local");
  add("allow", ...starts.map((c) => `${c} --env local`), "startup start --env local --for api", "startup start --env local --for ui");
  add("deny", ...[";", "&", "|", ">", "<", "$", "`", "\n"].map((c) => `startup*${c}*`));
}
const EDIT = [["*", "deny"], ["tests/*", "allow"], ["playwright.config.js", "allow"], ["playwright.config.ts", "allow"], ["playwright.config.mjs", "allow"], ["tests/config.yaml", "ask"], ["tests/config.local.yaml", "deny"]];
const READ = [["*", "allow"], ["*.env", "deny"], ["*.env.*", "deny"]];
const OUTSIDE = [["*", "ask"], ["*/mods/workdeck-tests/*", "allow"], ["*/data/workdeck-tests/*", "allow"]];

/** [action, resource, effect] in order. `v1` names the shell and subagent actions as Kilo does. */
export function rules(name, v1) {
  const shell = v1 ? "bash" : "shell", sub = v1 ? "task" : "subagent";
  const of = (action, list) => list.map(([resource, effect]) => [action, resource, effect]);
  const out = [["*", "*", "deny"], ...of("read", READ), ["glob", "*", "allow"], ["grep", "*", "allow"], ...of("external_directory", OUTSIDE)];
  if (name === "e2e-scope") return out;
  out.push(...of("edit", EDIT), ...of(shell, shellRules(name)));
  // OpenCode (2.5.1) starts every subagent in the background and wakes `e2e` with the answer as a new message.
  if (name === "e2e") out.push([sub, "*", "deny"], [sub, "e2e-scope", "allow"], [sub, "e2e-writer", "allow"], ["question", "*", "allow"]);
  return out;
}

const q = JSON.stringify;
const mode = (name) => (name === "e2e" ? "all" : "subagent");
function v2(name) {
  return `mode: ${mode(name)}\npermissions:\n${rules(name, false).map(([a, r, e]) => `  - action: ${q(a)}\n    resource: ${q(r)}\n    effect: ${e}`).join("\n")}`;
}
function v1(name) {
  const groups = new Map();
  for (const [a, r, e] of rules(name, true)) { if (!groups.has(a)) groups.set(a, []); groups.get(a).push([r, e]); }
  const lines = [...groups].map(([a, list]) => (list.length === 1 && list[0][0] === "*"
    ? `  ${q(a)}: ${list[0][1]}`
    : `  ${q(a)}:\n${list.map(([r, e]) => `    ${q(r)}: ${e}`).join("\n")}`));
  return `mode: ${mode(name)}\npermission:\n${lines.join("\n")}`;
}

// Claude Code's agent files can't limit a tool to some paths; a hook of the agent's own does it for Edit and Write.
export const HOOK = String.raw`i=$(LC_ALL=C tr -d '\n')
p=$(printf '%s' "$i" | LC_ALL=C sed -n 's/.*"file_path"[[:space:]]*:[[:space:]]*"\([^"\\]*\)".*/\1/p')
no() { echo "The e2e agents write only in tests/ and playwright.config.* of a project with Tests. Refused: $p" >&2; exit 2; }
case "$p" in
  ""|*/../*|*/tests/config.local.yaml) no ;;
  */tests/*) d=${"$"}{p%/tests/*} ;;
  */playwright.config.js|*/playwright.config.ts|*/playwright.config.mjs) d=${"$"}{p%/*} ;;
  *) no ;;
esac
[ -f "$d/tests/config.yaml" ] || no
case "$p" in
  */tests/config.yaml) echo '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"tests/config.yaml says where the tests may run"}}' ;;
esac
exit 0`;
const hooks = `hooks:\n  PreToolUse:\n    - matcher: "Edit|Write"\n      hooks:\n        - type: command\n          command: |\n${HOOK.split("\n").map((l) => `            ${l}`).join("\n")}`;
const CLAUDE_TOOLS = {
  e2e: "Agent(e2e-scope, e2e-writer), Read, Grep, Glob, Bash, Edit, Write, AskUserQuestion",
  "e2e-scope": "Read, Grep, Glob",
  "e2e-writer": "Read, Grep, Glob, Bash, Edit, Write",
};

export function head(tool, name) {
  if (tool === "claude") return `name: ${name}\ndescription: ${q(DESCRIPTIONS[name])}\ntools: ${CLAUDE_TOOLS[name]}${name === "e2e-scope" ? "" : `\n${hooks}`}`;
  return `description: ${q(DESCRIPTIONS[name])}\n${tool === "opencode" ? v2(name) : v1(name)}`;
}

export function files() {
  const out = {};
  for (const tool of Object.keys(TOOL)) for (const name of NAMES) {
    out[`${tool}/${name}.md`] = `---\n${head(tool, name)}\n---\n${MARK} made by workdeck-tests/agents/build.mjs from roles/. Changes here are lost when it is installed again. -->\n\n${body(tool, name)}`;
  }
  return out;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const check = process.argv.includes("--check");
  let stale = 0;
  for (const [rel, text] of Object.entries(files())) {
    const file = path.join(HERE, rel);
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) continue;
    stale++;
    if (check) console.log(`out of date: ${rel}`);
    else { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); console.log(`made ${rel}`); }
  }
  process.exit(check && stale ? 1 : 0);
}
