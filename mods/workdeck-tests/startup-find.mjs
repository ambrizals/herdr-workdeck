// Looks for commands a project could start before its tests: the scripts of package.json files and the services of
// compose files, in the project's folder and one or two folders deep. It only reads files; it runs nothing.
import fs from "node:fs";
import path from "node:path";

const SKIP = new Set(["node_modules", "dist", "build", "out", "coverage", "vendor", "target", "tests"]);
const COMPOSE = ["docker-compose.yml", "docker-compose.yaml", "compose.yml", "compose.yaml"];
const SERVICE = /^(dev|start|serve|server|preview|storybook)$/;
const TASK = /^(db:)?(seed|migrate|reset|setup|prepare-db)$|^db:/;
const FRONT = /^(front|frontend|web|client|ui|app|site)$/i, BACK = /^(back|backend|api|server|service)$/i;
const DATABASE = /postgres|mysql|mariadb|mongo|redis|mssql|cockroach/i;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/[^A-Za-z0-9 ._-]+/g, " ");

function folders(root, depth = 2, rel = "") {
  const out = [rel];
  if (depth === 0) return out;
  let names = [];
  try { names = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return out; }
  for (const d of names) if (d.isDirectory() && !d.name.startsWith(".") && !SKIP.has(d.name)) out.push(...folders(root, depth - 1, path.join(rel, d.name)));
  return out;
}

/** The program that runs a package's scripts, from its lock file (also the one of the project's top folder). */
function runner(root, rel) {
  for (const dir of [path.join(root, rel), root]) {
    if (fs.existsSync(path.join(dir, "pnpm-lock.yaml"))) return "pnpm run";
    if (fs.existsSync(path.join(dir, "yarn.lock"))) return "yarn";
    if (fs.existsSync(path.join(dir, "bun.lockb")) || fs.existsSync(path.join(dir, "bun.lock"))) return "bun run";
  }
  return "npm run";
}

const portIn = (text) => { const m = /(?:--port[= ]|-p |PORT=|:)(\d{4,5})\b/.exec(text); return m ? Number(m[1]) : null; };

function fromPackage(root, rel, env) {
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, rel, "package.json"), "utf8")); } catch { return []; }
  const source = path.join(rel, "package.json"), run = runner(root, rel), base = path.basename(rel || root);
  return Object.entries(pkg?.scripts ?? {}).filter(([k, v]) => typeof v === "string" && (SERVICE.test(k) || TASK.test(k))).map(([script, text]) => {
    const kind = SERVICE.test(script) ? "service" : "task";
    const front = FRONT.test(base) || /vite|next|webpack|react-scripts|nuxt|astro/.test(text);
    const port = portIn(text);
    const name = script === "storybook" ? "Storybook" : kind === "task" ? (/seed/.test(script) ? "Test data" : cap(script.replace(/:/g, " "))) : front ? "Frontend" : BACK.test(base) ? "Backend" : cap(base);
    const ready = kind === "task" ? null : port ? `http://localhost:${port}` : script === "storybook" ? "http://localhost:6006" : (front ? env?.ui : env?.api) ?? null;
    return { name, kind, command: `${run} ${script}`, in: rel, source, ready, for: kind === "service" && front && script !== "storybook" ? "ui" : null, suggested: script !== "storybook" && script !== "preview" };
  });
}

/** The services of a compose file, read line by line: name, image and the first published port. */
function fromCompose(root, rel, file) {
  let text;
  try { text = fs.readFileSync(path.join(root, rel, file), "utf8"); } catch { return []; }
  const out = [];
  let inside = false, indent = null, now = null;
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) { inside = /^services:\s*(#.*)?$/.test(line); continue; }
    if (!inside || line.trim() === "" || line.trim().startsWith("#")) continue;
    const at = line.length - line.trimStart().length;
    indent ??= at;
    const head = at === indent ? /^([A-Za-z0-9._-]+):\s*(#.*)?$/.exec(line.trim()) : null;
    if (head) { now = { service: head[1], image: "", port: null }; out.push(now); continue; }
    if (!now) continue;
    const image = /^image:\s*["']?([^"'\s#]+)/.exec(line.trim());
    if (image) now.image = image[1];
    const port = /^-\s*["']?(?:[\d.]+:)?(\d{2,5}):\d{2,5}/.exec(line.trim());
    if (port && now.port === null) now.port = Number(port[1]);
  }
  return out.map((s) => ({
    name: DATABASE.test(`${s.service} ${s.image}`) ? "Database" : cap(s.service), kind: "service", command: `docker compose up ${s.service}`, in: rel,
    source: path.join(rel, file), ready: s.port ? `port ${s.port}` : null, for: null, suggested: true,
  }));
}

/**
 * The commands found: [{ name, kind, command, in, source, ready, for, suggested }], services of compose files first,
 * then tasks, then services, the frontend last. Names are made unique. `env` (the environment's addresses) helps to
 * suggest `ready`.
 */
export function findCommands(root, env = null) {
  const found = [];
  for (const rel of folders(root)) {
    for (const file of COMPOSE) found.push(...fromCompose(root, rel, file));
    found.push(...fromPackage(root, rel, env));
  }
  const rank = (c) => (c.command.startsWith("docker compose") ? 0 : c.kind === "task" ? 1 : c.name === "Storybook" ? 4 : c.for === "ui" ? 3 : 2);
  found.sort((a, b) => rank(a) - rank(b));
  const seen = new Map();
  for (const c of found) {
    const n = (seen.get(c.name) ?? 0) + 1;
    seen.set(c.name, n);
    if (n > 1) c.name = `${c.name} ${n}`.slice(0, 40);
  }
  return found;
}
