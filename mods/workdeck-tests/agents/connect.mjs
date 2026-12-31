// Installs the three end-to-end test agents (e2e, e2e-scope, e2e-writer).
//   node connect.mjs                          for every tool found on this computer (opencode, kilo, claude)
//   node connect.mjs claude kilo              only those
//   node connect.mjs --project <folder>       into a project's own agent folders instead of yours
//   node connect.mjs --allow-from <agent>     also lets your agent <agent> call e2e (the only change to your own files)
//   node connect.mjs --undo                   takes out what it put in (with the same tools and --project)
// It never replaces an agent of yours with the same name. A file it changes is copied to a backup folder first.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NAMES, MARK } from "./build.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIRS = "made folders";
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const has = (cmd) => { try { execFileSync("/bin/sh", ["-lc", `command -v ${cmd}`], { stdio: "ignore" }); return true; } catch { return false; } };

// ---- frontmatter (only as much YAML as agent files use) ----

/** { block, start, end } of the text between the two --- lines, or null when the file has none or it is not closed. */
export function frontmatter(text) {
  const m = /^(---\r?\n)([\s\S]*?\r?\n)---[ \t]*(\r?\n|$)/.exec(text);
  return m ? { block: m[2], start: m[1].length, end: m[1].length + m[2].length } : null;
}
const unquote = (s) => { const t = s.trim(); return /^".*"$/.test(t) || /^'.*'$/.test(t) ? t.slice(1, -1) : t.replace(/\s+#.*$/, ""); };
/** The lines of one top-level key: [first line index, index after its last line], or null. */
function section(lines, key) {
  const at = lines.findIndex((l) => new RegExp(`^["']?${key}["']?:`).test(l));
  if (at < 0) return null;
  let end = at + 1;
  while (end < lines.length && (/^\s/.test(lines[end]) || /^-/.test(lines[end]) || lines[end] === "")) end++;
  while (lines[end - 1] === "") end--;
  return [at, end];
}
const KV = /^(\s*)("(?:[^"\\]|\\.)*"|'[^']*'|[^:\s][^:]*):(?:\s+(.*))?$/;
/** The rules about calling agents in OpenCode's and Kilo's frontmatter, in order: [tool, agent pattern, effect]. */
export function taskRules(block) {
  const lines = block.split(/\r?\n/);
  const v2 = section(lines, "permissions");
  const out = [];
  if (v2) {
    let rule = null;
    for (const l of lines.slice(v2[0] + 1, v2[1])) {
      const m = /^\s*(-\s+)?(action|resource|effect):\s*(.+)$/.exec(l);
      if (!m) continue;
      if (m[1]) { rule = {}; out.push(rule); }
      if (rule) rule[m[2]] = unquote(m[3]);
    }
    return { v: 2, rules: out.map((r) => [r.action, r.resource, r.effect]) };
  }
  const v1 = section(lines, "permission");
  if (!v1) return { v: 1, rules: [] };
  let tool = null, base = null;
  for (const l of lines.slice(v1[0] + 1, v1[1])) {
    const m = KV.exec(l);
    if (!m) continue;
    base ??= m[1].length;
    const name = unquote(m[2]), value = m[3] === undefined ? "" : unquote(m[3]);
    if (m[1].length === base) { tool = name; if (value) out.push([name, "*", value]); }
    else out.push([tool, name, value]);
  }
  return { v: 1, rules: out };
}
const wild = (p, s) => new RegExp(`^${String(p).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*").replace(/\?/g, ".")}$`).test(s);
export function effectFor(rules, actions, agent) {
  let effect = "allow";
  for (const [a, r, e] of rules) if (actions.some((x) => wild(a, x)) && wild(r, agent)) effect = e;
  return effect;
}
/** Claude Code: the `tools` list of an agent. null when it has none (it may use every tool). */
export function claudeTools(block) {
  const lines = block.split(/\r?\n/), s = section(lines, "tools");
  if (!s) return null;
  const inline = lines[s[0]].replace(/^["']?tools["']?:/, "").trim();
  const items = inline ? inline.replace(/^\[|\]$/g, "") : lines.slice(s[0] + 1, s[1]).map((l) => l.replace(/^\s*-\s*/, "")).join(", ");
  return items.match(/[^,()\s][^,()]*(\([^)]*\))?/g)?.map((x) => unquote(x)) ?? [];
}

/** Whether an agent of the user names the agents it may call, and e2e is not one of them. */
export function strict(app, text) {
  const fm = frontmatter(text);
  if (!fm) return false;
  if (app === "claude") {
    const list = (claudeTools(fm.block) ?? []).map((t) => /^(Agent|Task)\((.*)\)$/.exec(t)).filter(Boolean);
    return list.length > 0 && !list.some((m) => m[2].split(",").map((x) => x.trim()).includes("e2e"));
  }
  const { rules } = taskRules(fm.block);
  return namesSome(rules) && effectFor(rules, ["task", "subagent"], "e2e") === "deny";
}

/** What to add by hand, for one tool and one agent file's style. */
export function lineToAdd(app, text) {
  if (app === "claude") return "in its `tools:` line, add e2e inside Agent(...), for example: Agent(reviewer, e2e)";
  const v = text && frontmatter(text) ? taskRules(frontmatter(text).block).v : app === "opencode" ? 2 : 1;
  return v === 2 ? "at the end of `permissions:`\n  - action: subagent\n    resource: e2e\n    effect: allow"
    : "under `permission:` `task:`, as the last line\n    e2e: allow";
}

/** The agent's text with e2e allowed. Throws when the frontmatter is not of a shape it can change safely. */
export function allowE2e(app, text) {
  const fm = frontmatter(text);
  if (!fm) throw new Error("its frontmatter is missing or not closed");
  const eol = fm.block.includes("\r\n") ? "\r\n" : "\n";
  const lines = fm.block.split(/\r?\n/);
  lines.pop();
  if (app === "claude") {
    const s = section(lines, "tools");
    if (!s) return text;
    const at = lines.slice(s[0], s[1]).findIndex((l) => /\b(Agent|Task)\([^)]*\)/.test(l));
    if (at >= 0) {
      const l = lines[s[0] + at];
      if (/\b(Agent|Task)\([^)]*\be2e\b(?!-)[^)]*\)/.test(l)) return text;
      lines[s[0] + at] = l.replace(/\b(Agent|Task)\(([^)]*)\)/, (_, n, a) => `${n}(${a.trim() ? `${a}, ` : ""}e2e)`);
    } else if ((claudeTools(fm.block) ?? []).some((t) => t === "Agent" || t === "Task")) return text;
    else if (/^["']?tools["']?:\s*[^\s[#]/.test(lines[s[0]]) && !lines[s[0]].includes("#")) lines[s[0]] += ", Agent(e2e)";
    else if (lines[s[0]].trim() === "tools:" && s[1] > s[0] + 1) lines.splice(s[1], 0, `${/^\s*/.exec(lines[s[1] - 1])[0]}- Agent(e2e)`);
    else throw new Error("its `tools` line is written in a way this can't change");
  } else {
    // `permission: { ... }` on one line is not read here: saying "already allowed" for it would be a guess.
    if (lines.some((l) => /^["']?permissions?["']?:\s*[^\s#]/.test(l))) throw new Error("its permissions are written on one line");
    const { v, rules } = taskRules(fm.block);
    if (effectFor(rules, ["task", "subagent"], "e2e") === "allow") return text;
    if (v === 2) {
      const s = section(lines, "permissions");
      const first = lines.slice(s[0] + 1, s[1]).find((l) => /^\s*-\s/.test(l));
      if (!first) throw new Error("its `permissions` list is written in a way this can't change");
      const pad = /^\s*/.exec(first)[0];
      lines.splice(s[1], 0, `${pad}- action: subagent`, `${pad}  resource: e2e`, `${pad}  effect: allow`);
    } else {
      const s = section(lines, "permission");
      if (!s || lines[s[0]].trim() !== "permission:") throw new Error("it has no `permission:` block this can change");
      const pad = /^\s*/.exec(lines[s[0] + 1] ?? "  ")[0] || "  ";
      const task = lines.findIndex((l, i) => i > s[0] && i < s[1] && new RegExp(`^${pad}["']?task["']?:`).test(l));
      if (task < 0) lines.splice(s[1], 0, `${pad}task:`, `${pad}${pad}e2e: allow`);
      else {
        let end = task + 1;
        while (end < s[1] && lines[end].startsWith(`${pad} `)) end++;
        const scalar = KV.exec(lines[task])?.[3];
        const inner = end > task + 1 ? /^\s*/.exec(lines[task + 1])[0] : pad + pad;
        if (scalar) lines.splice(task, 1, `${pad}task:`, `${inner}"*": ${unquote(scalar)}`, `${inner}e2e: allow`);
        else {
          const old = lines.findIndex((l, i) => i > task && i < end && /^\s*["']?e2e["']?:/.test(l));
          if (old >= 0) lines.splice(old, 1), end--;
          lines.splice(end, 0, `${inner}e2e: allow`);
        }
      }
      // `permission` rules are read in order: a later "*" for every tool would still win.
    }
  }
  const out = text.slice(0, fm.start) + lines.join(eol) + eol + text.slice(fm.end);
  if (app !== "claude" && effectFor(taskRules(frontmatter(out).block).rules, ["task", "subagent"], "e2e") !== "allow") throw new Error("another rule in it would still refuse e2e");
  return out;
}

// ---- where things are ----

function places({ env = process.env, project } = {}) {
  const made = env.CONNECT_HOME;
  const home = made || os.homedir();
  const xdg = (!made && env.XDG_CONFIG_HOME) || path.join(home, ".config");
  const claudeHome = (!made && env.CLAUDE_CONFIG_DIR) || path.join(home, ".claude");
  const data = path.join((!made && env.HERDR_APP_HOME) || path.join(home, ".config/herdr-app"), "data/workdeck-tests");
  const app = (name, base, dirs) => ({ name, base, dir: path.join(base, dirs[0]), all: dirs.map((d) => path.join(base, d)) });
  const apps = project
    ? {
      opencode: app("opencode", path.join(project, ".opencode"), ["agents", "agent", "mode", "modes"]),
      kilo: app("kilo", path.join(project, ".kilo"), ["agents", "agent", "mode", "modes"]),
      claude: app("claude", path.join(project, ".claude"), ["agents"]),
    }
    : {
      opencode: app("opencode", path.join(xdg, "opencode"), ["agents", "agent", "mode", "modes"]),
      kilo: app("kilo", path.join(xdg, "kilo"), ["agents", "agent", "mode", "modes"]),
      claude: app("claude", claudeHome, ["agents"]),
    };
  return { home, data, apps };
}

function markdownIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".md")).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(f).isFile());
}
/** The name an agent file goes by: Claude Code reads it from the file, the others from the file's name. */
function agentName(app, file, text, dir) {
  const fm = frontmatter(text ?? "");
  const own = fm && /^name:\s*(.+)$/m.exec(fm.block);
  if (own) return unquote(own[1]);
  // OpenCode and Kilo name an agent in a subfolder by its path, so team/e2e is another agent than e2e.
  return app === "claude" ? null : path.relative(dir ?? path.dirname(file), file).replace(/\.md$/, "").split(path.sep).join("/");
}
/** The agents written in a tool's settings files (OpenCode and Kilo). Nothing else of them is looked at or shown. */
function inSettings(app, base) {
  const found = [];
  for (const f of [`${app}.jsonc`, `${app}.json`, "config.json"]) {
    const file = path.join(base, f), text = read(file);
    if (text === null) continue;
    try {
      const plain = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (x) => (x[0] === '"' ? x : "")).replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (x) => (x[0] === '"' ? x : ""));
      const c = JSON.parse(plain);
      for (const [name, a] of Object.entries({ ...c.agent, ...c.agents })) found.push({ name, file, rules: settingsRules(a) });
    } catch { /* not ours to judge */ }
  }
  return found;
}
function settingsRules(a) {
  if (Array.isArray(a?.permissions)) return a.permissions.map((r) => [r.action, r.resource, r.effect]);
  return Object.entries(a?.permission ?? {}).flatMap(([tool, v]) => (typeof v === "string" ? [[tool, "*", v]] : Object.entries(v ?? {}).map(([r, e]) => [tool, r, e])));
}
const namesSome = (rules) => rules.some(([a, r, e]) => (a === "task" || a === "subagent") && r !== "*" && e !== "deny");

// ---- install and undo ----

export function connect({ names = [], project, undo = false, allowFrom = [], env = process.env, log = console.log } = {}) {
  const at = places({ env, project });
  const short = (f) => (f === at.home || f.startsWith(at.home + path.sep) ? `~${f.slice(at.home.length)}` : f);
  const listFile = path.join(at.data, "agents-installed.json");
  let list = {};
  const had = read(listFile);
  if (had !== null) list = JSON.parse(had);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = (file, text) => {
    const to = path.join(at.data, "agents-bak", stamp, path.resolve(file).replace(/^([A-Za-z]:)?[/\\]+/, ""));
    fs.mkdirSync(path.dirname(to), { recursive: true, mode: 0o700 });
    fs.writeFileSync(to, text, { mode: 0o600 });
    log(`  backup ${short(to)}`);
  };
  /** Makes the folders of a file and returns the ones that were not there, deepest first. */
  const makeDirs = (dir) => {
    const made = [];
    for (let d = dir; !fs.existsSync(d); d = path.dirname(d)) made.push(d);
    fs.mkdirSync(dir, { recursive: true });
    return made;
  };
  let bad = 0;

  const settings = (app) => (app.name === "claude" ? [] : [...inSettings(app.name, app.base), ...(project ? inSettings(app.name, project) : [])]);
  const allowed = new Set();

  const install = (app) => {
    const texts = Object.fromEntries(NAMES.map((n) => [n, fs.readFileSync(path.join(HERE, app.name, `${n}.md`), "utf8")]));
    const taken = [];
    for (const dir of app.all) for (const f of markdownIn(dir)) {
      const text = read(f), name = agentName(app.name, f, text, dir);
      const target = NAMES.map((n) => path.join(app.dir, `${n}.md`));
      if (text.includes(MARK)) continue;
      if (target.includes(f)) taken.push({ name: path.basename(f, ".md"), file: f });
      else if (NAMES.includes(name)) taken.push({ name, file: f });
    }
    taken.push(...settings(app).filter((a) => NAMES.includes(a.name)));
    if (taken.length) {
      bad = 1;
      for (const t of taken) log(`  kept your own "${t.name}" agent (${short(t.file)})`);
      log(`  nothing installed for ${app.name}: the three call each other by name. Rename yours, then run this again.`);
      return false;
    }
    for (const n of NAMES) {
      const file = path.join(app.dir, `${n}.md`), old = read(file);
      const dirs = list[file]?.dirs ?? [];
      if (old === texts[n]) { log(`  up to date ${short(file)}`); list[file] = { sha: sha(texts[n]), dirs }; continue; }
      if (old !== null) backup(file, old);
      for (const d of makeDirs(app.dir)) if (!dirs.includes(d)) dirs.push(d);
      fs.writeFileSync(file, texts[n]);
      list[file] = { sha: sha(texts[n]), dirs };
      log(`  ${old === null ? "added" : "updated"} ${short(file)}`);
    }
    return true;
  };

  const allow = (app) => {
    for (const agent of allowFrom) {
      const file = app.all.flatMap(markdownIn).find((f) => { const t = read(f); return !t.includes(MARK) && (path.basename(f, ".md") === agent || agentName(app.name, f, t) === agent); });
      if (!file) { log(`  --allow-from ${agent}: no agent file of that name in ${short(app.dir)}`); continue; }
      allowed.add(agent);
      const old = read(file);
      let next;
      try { next = allowE2e(app.name, old); } catch (e) { bad = 1; log(`  not changed ${short(file)}: ${e.message}. Add by hand, ${lineToAdd(app.name, old)}`); continue; }
      if (next === old) { log(`  ${short(file)} can already call e2e`); continue; }
      backup(file, old);
      fs.writeFileSync(file, next);
      // The first text is kept, so that --undo gives back the file as it was before any of this.
      list[file] = { sha: sha(next), allow: true, original: list[file]?.original ?? old };
      log(`  changed ${short(file)}: it may now call e2e`);
    }
  };

  const report = (app) => {
    for (const f of app.all.flatMap(markdownIn)) {
      const text = read(f);
      if (text.includes(MARK)) continue;
      if (text.startsWith("---") && !frontmatter(text)) { log(`  note: ${short(f)} has damaged frontmatter; not looked at`); continue; }
      if (!strict(app.name, text)) continue;
      log(`  note: your agent ${short(f)} only calls the agents it lists, and e2e is not one. To let it, either run this with --allow-from ${agentName(app.name, f, text) ?? path.basename(f, ".md")}, or add ${lineToAdd(app.name, text)}`);
    }
  };

  const reportSettings = (app) => {
    for (const a of settings(app)) {
      if (namesSome(a.rules) && effectFor(a.rules, ["task", "subagent"], "e2e") === "deny") log(`  note: your agent "${a.name}" in ${short(a.file)} only calls the agents it lists, and e2e is not one. This installer does not change that file: add "e2e": "allow" as the last entry of its "task" permission (or, with "permissions", { "action": "subagent", "resource": "e2e", "effect": "allow" } at the end).`);
    }
  };

  const remove = (app) => {
    const dirs = [];
    for (const n of NAMES) {
      const file = path.join(app.dir, `${n}.md`), now = read(file);
      dirs.push(...(list[file]?.dirs ?? []));
      delete list[file];
      if (now === null) continue;
      if (!now.includes(MARK)) { log(`  kept your own ${short(file)}`); continue; }
      const installed = fs.readFileSync(path.join(HERE, app.name, `${n}.md`), "utf8");
      if (had === null || JSON.parse(had)[file]?.sha !== sha(now)) { if (now !== installed) backup(file, now); }
      fs.rmSync(file);
      log(`  removed ${short(file)}`);
    }
    for (const [file, entry] of Object.entries(list)) {
      if (file === DIRS || !entry.allow || !app.all.some((d) => file.startsWith(d + path.sep))) continue;
      const now = read(file);
      delete list[file];
      if (now === null) continue;
      if (sha(now) === entry.sha) { fs.writeFileSync(file, entry.original); log(`  put back ${short(file)}`); }
      else { bad = 1; log(`  kept ${short(file)}: it changed since e2e was allowed in it. Take out the e2e line by hand if you want to.`); }
    }
    for (const d of [...new Set(dirs)].sort((a, b) => b.length - a.length)) {
      try { fs.rmdirSync(d); } catch { /* not empty, or gone */ }
    }
  };

  const wanted = names.length ? names : Object.keys(at.apps);
  for (const name of wanted) {
    const app = at.apps[name];
    if (!app) { log(`Unknown tool: ${name} (opencode, kilo or claude)`); return 2; }
    if (!names.length && !undo && !has(name)) continue;
    log(name);
    try {
      if (undo) remove(app);
      else if (install(app)) { allow(app); report(app); reportSettings(app); }
    } catch (e) { bad = 1; log(`  not done: ${e.message}`); }
    // Written after each tool, so that what was done can be undone even when the next one fails.
    if (Object.keys(list).some((k) => k !== DIRS)) {
      const made = makeDirs(at.data);
      if (made.length) list[DIRS] = [...new Set([...(list[DIRS] ?? []), ...made])];
      fs.writeFileSync(listFile, `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 });
    } else {
      fs.rmSync(listFile, { force: true });
      for (const d of list[DIRS] ?? []) { try { fs.rmdirSync(d); } catch { /* holds backups or other things */ } }
      list = {};
    }
  }
  for (const agent of allowFrom) if (!undo && !allowed.has(agent)) { bad = 1; log(`--allow-from ${agent}: not changed, no agent file of that name was found. ${wanted.map((n) => `${n}: ${lineToAdd(n)}`).join("; ")}`); }
  if (!undo) log("Start a new session of each tool to use the agents.");
  return bad;
}

export function parseArgs(argv) {
  const o = { names: [], allowFrom: [], undo: false, project: undefined };
  const args = [...argv];
  while (args.length) {
    const a = args.shift();
    const value = () => { const v = args.shift(); if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`); return v; };
    if (a === "--undo") o.undo = true;
    else if (a === "--project") o.project = path.resolve(value());
    else if (a === "--allow-from") o.allowFrom.push(value());
    else if (a.startsWith("--")) throw new Error(`Unknown option ${a}`);
    else o.names.push(a);
  }
  return o;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const o = parseArgs(process.argv.slice(2));
    if (o.project && !fs.existsSync(o.project)) throw new Error(`no such folder: ${o.project}`);
    process.exit(connect(o));
  } catch (e) { console.error(e.message); process.exit(2); }
}
