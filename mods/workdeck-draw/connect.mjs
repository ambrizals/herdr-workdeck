// Gives your agents the drawing tools: list, read, create and change .excalidraw files of the project they work in.
//   node connect.mjs                 every agent found on this computer (opencode, kilo, claude)
//   node connect.mjs opencode kilo   only those           --undo   takes it out again
// All your agents get them: the four descriptions take about 1,300 tokens. How to draw well is a skill, read only when
// one draws. Files it changes are copied to data/<mod>/agents-bak first.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DATA, HERE } from "./paths.mjs";

const HOME = process.env.CONNECT_HOME || os.homedir(), MCP = path.join(HERE, "mcp.sh"), NAME = "drawings";
const WHAT = "Draws and changes quick sketches and simple flows as Excalidraw files (.excalidraw) in the project. Use when the user asks for a drawing, a sketch or a simple flow, or names Excalidraw. Not for database designs, UML, data flow or detailed architecture diagrams, or when they name draw.io: those are .drawio files.";
const guide = fs.readFileSync(path.join(HERE, "agent/guide.md"), "utf8");
const bak = path.join(DATA, "agents-bak", new Date().toISOString().replace(/[:.]/g, "-"));
const MINE = "<!-- made by mods/workdeck-draw/connect.mjs -->";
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
export const drop = (text, name) => text.split("\n").filter((l) => !new RegExp(`^\\s*"${name.replace(/[*]/g, "\\*")}": (\\{"type":"local".*workdeck-draw/mcp\\.sh.*\\}),?$`).test(l)).join("\n");

const skillText = (tools) => `---\nname: ${NAME}\ndescription: ${WHAT}\n---\n${MINE}\n\n# Drawings\n\n${tools}\n\n${guide}`;
function skill(file, tools, undo) {
  if (undo) { if (read(file)?.includes(MINE)) { fs.rmSync(path.dirname(file), { recursive: true }); console.log(`  removed ${path.dirname(file).replace(HOME, "~")}`); } return; }
  if (read(file) && !read(file).includes(MINE)) return console.log(`  kept your own ${file.replace(HOME, "~")}`);
  write(file, skillText(tools));
}
function openLike(dir, names, undo) {
  const file = path.join(dir, names.find((f) => fs.existsSync(path.join(dir, f))) ?? names[0]);
  if (undo && read(file) === null) return skill(path.join(dir, "skills", NAME, "SKILL.md"), "", true);
  let text = read(file) ?? "{\n}\n";
  if (undo) text = drop(text, NAME).replace(/\n  "mcp": \{\n  \},?/g, "");
  else if (parse(text).mcp?.[NAME] === undefined) text = add(text, "mcp", NAME, { type: "local", command: ["/bin/sh", MCP], enabled: true });
  parse(text);
  write(file, text);
  skill(path.join(dir, "skills", NAME, "SKILL.md"), `The tools are \`${NAME}_list\`, \`${NAME}_read\`, \`${NAME}_create\` and \`${NAME}_change\`.`, undo);
}
function claude(undo) {
  const run = (...a) => execFileSync("claude", ["mcp", ...a], { stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
  let there = true;
  try { run("get", NAME); } catch { there = false; }
  if (undo && there) { run("remove", "--scope", "user", NAME); console.log("  removed the drawing tools"); }
  if (!undo && !there) {
    // Claude Code writes its own settings file: a copy of it first, as of the others.
    const own = path.join(HOME, ".claude.json"), old = read(own);
    if (old !== null) { fs.mkdirSync(bak, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(bak, ".claude.json"), old, { mode: 0o600 }); }
    run("add", "--scope", "user", NAME, "--", "/bin/sh", MCP); console.log("  added the drawing tools");
  }
  skill(path.join(HOME, ".claude/skills", NAME, "SKILL.md"), `The tools are \`mcp__${NAME}__*\`; load them first if they are listed as deferred.`, undo);
}
const APPS = {
  opencode: { there: () => has("opencode"), go: (u) => openLike(path.join(HOME, ".config/opencode"), ["opencode.jsonc", "opencode.json"], u) },
  kilo: { there: () => has("kilo"), go: (u) => openLike(path.join(HOME, ".config/kilo"), ["kilo.jsonc", "kilo.json"], u) },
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
