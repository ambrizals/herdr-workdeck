// Gives your agents the draw.io tools and a "diagram" agent that knows how to use them.
//   node connect.mjs                 every agent found on this computer (opencode, kilo, claude)
//   node connect.mjs opencode kilo   only those           --undo   takes it out again
// In OpenCode and Kilo only that agent gets the tools (@diagram, or another agent hands the work to it), so the others
// don't carry their descriptions. Quick sketches are workdeck-draw's (Excalidraw). Files it changes are copied to data/<mod>/agents-bak first.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DATA, HERE } from "./paths.mjs";

const HOME = process.env.CONNECT_HOME || os.homedir(), MCP = path.join(HERE, "mcp.sh"), NAME = "diagrams", TOOLS = `${NAME}_*`;
const WHAT = "Makes and changes detailed diagrams as draw.io files (.drawio): database designs and ERDs, UML, data flow (DFD), detailed architecture. Use when the user asks for one of those, for a diagram with real detail, or names draw.io. Not for quick sketches: those are Excalidraw drawings.";
const guide = fs.readFileSync(path.join(HERE, "agent/guide.md"), "utf8");
const bak = path.join(DATA, "agents-bak", new Date().toISOString().replace(/[:.]/g, "-"));
const MINE = "<!-- made by mods/workdeck-diagram/connect.mjs -->";
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
function write(file, text) {
  const old = read(file);
  if (old === text) return;
  if (old !== null) { const to = path.join(bak, path.relative(HOME, file)); fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 }); fs.writeFileSync(to, old, { mode: 0o600 }); }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  console.log(`  ${old === null ? "added" : "changed"} ${file.replace(HOME, "~")}`);
}
const has = (cmd) => { try { execFileSync("/bin/sh", ["-lc", `command -v ${cmd}`], { stdio: "ignore" }); return true; } catch { return false; } };

/** JSON with comments and trailing commas, for checking an edit; the file keeps both. */
export function parse(text) {
  const plain = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (x) => (x[0] === '"' ? x : ""));
  return JSON.parse(plain.replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (x) => (x[0] === '"' ? x : "")));
}
/** Where the value of a top-level key starts: the index after its opening brace, or -1. */
export function objectAt(text, key) {
  let depth = 0;
  for (const m of text.matchAll(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[{}[\]]/g)) {
    if (m[0] === "{" || m[0] === "[") depth++;
    else if (m[0] === "}" || m[0] === "]") depth--;
    else if (depth === 1 && m[0] === `"${key}"`) { const rest = /^\s*:\s*\{/.exec(text.slice(m.index + m[0].length)); return rest ? m.index + m[0].length + rest[0].length : -1; }
  }
  return -1;
}
/** Adds `"name": value` as the first entry of a top-level object, making the object when it isn't there. */
export function add(text, key, name, value) {
  const now = parse(text);
  if (now[key]?.[name] !== undefined) return text;
  if (now[key] !== undefined && objectAt(text, key) < 0) throw new Error(`"${key}" isn't written as { … }`);
  const entry = `${JSON.stringify(name)}: ${JSON.stringify(value)}`, at = objectAt(text, key);
  const out = at < 0 ? text.replace("{", `{\n  "${key}": {\n    ${entry}\n  }${Object.keys(now).length ? "," : ""}`) : `${text.slice(0, at)}\n    ${entry}${Object.keys(now[key]).length ? "," : ""}${text.slice(at)}`;
  if (JSON.stringify(parse(out)[key][name]) !== JSON.stringify(value)) throw new Error("the change didn't come out right");
  return out;
}
export const drop = (text, name) => text.split("\n").filter((l) => !new RegExp(`^\\s*"${name.replace(/[*?]/g, "\\$&")}": (\\{"type":"local".*mcp\\.sh.*\\}|"deny"),?$`).test(l)).join("\n");

/** How the rule that turns the tools off is written. Kilo hands an agent's rules about "diagrams_*" on to the agents it calls, and then
 *  the diagram agent would have no tools; written with a ?, it means the same tools and stays where it is. */
const off = (app) => (app === "Kilo" ? `?${TOOLS.slice(1)}` : TOOLS);
/** An agent file that allows every tool (`"*": allow`) would get these too: one line takes them out. */
export const deny = (text, rule = TOOLS) => (/^---\n[\s\S]*?\n---/.test(text) && !text.includes(rule) ? text.replace(/^(---\n(?:(?!---)[^\n]*\n)*?permission:\n(\s+)"\*": allow\n)/, `$1$2"${rule}": deny\n`) : text);
export const undeny = (text) => text.replace(new RegExp(`^\\s+"(?:${NAME[0]}|\\?)${NAME.slice(1)}_\\*": deny\\n`, "m"), "");

function openLike(app, dir, config, undo) {
  const file = path.join(dir, config), agents = [path.join(dir, "agents"), path.join(dir, "agent")].filter((d) => fs.existsSync(d));
  let text = read(file) ?? "{\n}\n";
  if (undo) text = drop(drop(drop(text, NAME), TOOLS), off("Kilo")).replace(/^  "(permission|mcp)": \{\n  \},?\n/gm, "");
  else {
    text = add(text, "mcp", NAME, { type: "local", command: ["/bin/sh", MCP], enabled: true });
    text = add(text, "permission", off(app), "deny");
  }
  parse(text);
  write(file, text);
  const own = path.join(agents[0] ?? path.join(dir, "agents"), "diagram.md");
  for (const d of agents) for (const f of fs.readdirSync(d)) if (f.endsWith(".md") && f !== "diagram.md") write(path.join(d, f), undo ? undeny(read(path.join(d, f))) : deny(read(path.join(d, f)), off(app)));
  if (undo) { if (read(own)?.includes(MINE)) { fs.rmSync(own); console.log(`  removed ${own.replace(HOME, "~")}`); } return; }
  if (read(own) && !read(own).includes(MINE)) return console.log(`  kept your own ${own.replace(HOME, "~")}`);
  write(own, `---\ndescription: ${WHAT}\nmode: subagent\npermission:\n  "*": deny\n  read:\n    "*": allow\n    "*.env": deny\n    "*.env.*": deny\n    "*.env.example": allow\n  glob: allow\n  grep: allow\n  "${TOOLS}": allow\n---\n${MINE}\n\n# Diagram\n\nThe tools are \`${NAME}_list\`, \`${NAME}_read\`, \`${NAME}_create\` and \`${NAME}_change\`. You can read the project's files, and change only diagrams.\n\n${guide}`);
}
function claude(undo) {
  const skill = path.join(HOME, ".claude/skills/diagrams/SKILL.md");
  const run = (...a) => execFileSync("claude", ["mcp", ...a], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  let there = true;
  try { run("get", NAME); } catch { there = false; }
  if (undo) { if (there) { run("remove", "--scope", "user", NAME); console.log("  removed the diagram tools"); } if (read(skill)?.includes(MINE)) { fs.rmSync(path.dirname(skill), { recursive: true }); console.log("  removed the diagrams skill"); } return; }
  if (!there) { run("add", "--scope", "user", NAME, "--", "/bin/sh", MCP); console.log("  added the diagram tools"); }
  if (!read(skill) || read(skill).includes(MINE)) write(skill, `---\nname: diagrams\ndescription: ${WHAT}\n---\n${MINE}\n\n# Diagrams\n\nThe tools are \`mcp__diagrams__*\`; load them first if they are listed as deferred.\n\n${guide}`);
}
const APPS = {
  opencode: { there: () => has("opencode"), go: (u) => openLike("OpenCode", path.join(HOME, ".config/opencode"), ["opencode.jsonc", "opencode.json"].find((f) => fs.existsSync(path.join(HOME, ".config/opencode", f))) ?? "opencode.jsonc", u) },
  kilo: { there: () => has("kilo"), go: (u) => openLike("Kilo", path.join(HOME, ".config/kilo"), ["kilo.jsonc", "kilo.json"].find((f) => fs.existsSync(path.join(HOME, ".config/kilo", f))) ?? "kilo.jsonc", u) },
  claude: { there: () => has("claude"), go: claude },
};
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2), undo = args.includes("--undo"), names = args.filter((x) => !x.startsWith("--"));
  let bad = 0;
  for (const name of names.length ? names : Object.keys(APPS)) {
    if (!APPS[name]) { console.error(`Unknown agent: ${name}`); process.exit(2); }
    if (!names.length && !APPS[name].there()) continue;
    console.log(name);
    try { APPS[name].go(undo); } catch (e) { bad = 1; console.error(`  not done: ${e.message}`); }
  }
  console.log("Start a new session of each agent to use it.");
  process.exit(bad);
}
