// Gives your agents design tools, and two agents that know how to use them (OpenCode and Kilo):
//   designer       eight easy tools (simple.mjs, about 1,700 tokens) and no others but reading files: works on small models too
//   designer-pro   all of FigCraft's tools (about 13,000 tokens), for strong models and unusual designs
// Claude Code loads tools only when they are needed, so it gets FigCraft's own and a skill.
//   node connect.mjs                 every agent found on this computer (opencode, kilo, claude)
//   node connect.mjs opencode kilo   only those           --undo   takes it out again
// Your other agents don't get the tools, because the descriptions are part of every request: they hand design work over. Files it changes are copied to data/<mod>/agents-bak first.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DATA, HERE } from "./paths.mjs";

const HOME = process.env.CONNECT_HOME || os.homedir(), MCP = path.join(HERE, "mcp.sh"), NAME = "figcraft", TOOLS = `${NAME}_*`;
const WHAT = "Draws and edits interface designs (.figcraft files) with FigCraft. Use for screens, wireframes, mockups, components, or changes to a design.";
const guide = fs.readFileSync(path.join(HERE, "agent/guide.md"), "utf8"), easy = fs.readFileSync(path.join(HERE, "agent/simple.md"), "utf8");
const EASY = "designs", SETS = [[NAME, MCP], [EASY, path.join(HERE, "simple.sh")]];
// The general tools (terminal, web, schedules …) would be ten times as long as the easy ones, and it doesn't need them.
const ONLY = '  "*": deny\n  read: allow\n  glob: allow\n  question: allow\n';
const AGENTS = [["designer", EASY, WHAT, `# Designer\n\n${easy}`], ["designer-pro", NAME, `${WHAT} Has all of FigCraft's tools and needs a strong model; designer is enough for most screens.`, `# Designer (all tools)\n\n${guide}`]];
const bak = path.join(DATA, "agents-bak", new Date().toISOString().replace(/[:.]/g, "-"));
const MINE = "<!-- made by mods/workdeck-figcraft/connect.mjs -->";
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
export const drop = (text, name) => text.split("\n").filter((l) => !new RegExp(`^\\s*"${name.replace(/[*]/g, "\\*")}": (\\{"type":"local".*(?:mcp|simple)\\.sh.*\\}|"deny"),?$`).test(l)).join("\n");

/** An agent file that allows every tool (`"*": allow`) would get these too: one line takes them out. */
export const deny = (text, tools = TOOLS) => (/^---\n[\s\S]*?\n---/.test(text) && !text.includes(tools) ? text.replace(/^(---\n(?:(?!---)[^\n]*\n)*?permission:\n(\s+)"\*": allow\n)/, `$1$2"${tools}": deny\n`) : text);
export const undeny = (text, tools = TOOLS) => text.replace(new RegExp(`^\\s+"${tools.replace("*", "\\*")}": deny\\n`, "m"), "");

function openLike(app, dir, config, undo) {
  const file = path.join(dir, config), agents = [path.join(dir, "agents"), path.join(dir, "agent")].filter((d) => fs.existsSync(d));
  let text = read(file) ?? "{\n}\n";
  if (undo) text = SETS.reduce((t, [n]) => drop(drop(t, n), `${n}_*`), text).replace(/^  "(permission|mcp)": \{\n  \},?\n/gm, "");
  else {
    for (const [n, sh] of SETS) { text = add(text, "mcp", n, { type: "local", command: ["/bin/sh", sh], enabled: true }); text = add(text, "permission", `${n}_*`, "deny"); }
  }
  parse(text);
  write(file, text);
  const mine = AGENTS.map(([n]) => `${n}.md`);
  for (const d of agents) for (const f of fs.readdirSync(d)) if (f.endsWith(".md") && !mine.includes(f)) write(path.join(d, f), SETS.reduce((t, [n]) => (undo ? undeny : deny)(t, `${n}_*`), read(path.join(d, f))));
  for (const [name, tools, what, body] of AGENTS) {
    const own = path.join(agents[0] ?? path.join(dir, "agents"), `${name}.md`);
    if (undo) { if (read(own)?.includes(MINE)) { fs.rmSync(own); console.log(`  removed ${own.replace(HOME, "~")}`); } continue; }
    if (read(own) && !read(own).includes(MINE)) { console.log(`  kept your own ${own.replace(HOME, "~")}`); continue; }
    write(own, `---\ndescription: ${what}\nmode: all\npermission:\n${tools === EASY ? ONLY : ""}  "${tools}_*": allow\n---\n${MINE}\n\n${body}`);
  }
}
function claude(undo) {
  const skill = path.join(HOME, ".claude/skills/figcraft/SKILL.md");
  const run = (...a) => execFileSync("claude", ["mcp", ...a], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  let there = true;
  try { run("get", NAME); } catch { there = false; }
  if (undo) { if (there) { run("remove", "--scope", "user", NAME); console.log("  removed the figcraft tools"); } if (read(skill)?.includes(MINE)) { fs.rmSync(path.dirname(skill), { recursive: true }); console.log("  removed the figcraft skill"); } return; }
  if (!there) { run("add", "--scope", "user", NAME, "--", "/bin/sh", MCP); console.log("  added the figcraft tools"); }
  if (!read(skill) || read(skill).includes(MINE)) write(skill, `---\nname: figcraft\ndescription: ${WHAT}\n---\n${MINE}\n\n# FigCraft\n\nThe tools are \`mcp__figcraft__*\`; load them first if they are listed as deferred.\n\n${guide}`);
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
