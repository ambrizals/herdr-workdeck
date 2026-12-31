// What Herdr calls, with one argument in JSON; the answer is JSON too, {error} when it didn't work.
//   {do: "info", folder}                     the folder's diagrams, the templates, and whether draw.io is there
//   {do: "setup"}                            downloads it; info says how far
//   {do: "open", folder, file, theme}        the address of a diagram's page ("" or no file: the page's own list)
//   {do: "new", folder, name, template, theme}   a blank one or one from a template, and its address
//   {do: "versions", folder, file}           the earlier versions of a diagram
//   {do: "press", page, what}                a button of that page: save, reload, png, svg, copy, restore:<version>, mine, theirs, elsewhere, menu, dark, light
//   {do: "up"}                               starts the server when it isn't running: {started}
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { DATA, EARLIER, HERE, STATE, code, lock, rootOf, sign } from "./paths.mjs";
import { free, list, load, named, save, versions } from "./files.mjs";
import { blank, count } from "./xml.mjs";
import { installed } from "./setup.mjs";

const state = () => { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { return null; } };
const call = (s, op, init = {}) => fetch(`http://127.0.0.1:${s.port}/${s.token}/api/${op}`, { signal: AbortSignal.timeout(2000), ...init });
const health = async (s) => (s ? call(s, "health").then((r) => (r.ok ? r.json() : null), () => null) : null), up = async (s) => Boolean(await health(s));

async function ensure() {
  const now = await health(state());
  if (now) {
    if (now.tabs || now.code === code()) return false;
    const { ok } = await call(state(), "quit", { method: "POST" }).then((r) => r.json(), () => ({}));
    if (!ok) return false;
    for (let i = 0; i < 20 && (await up(state())); i++) await new Promise((r) => setTimeout(r, 50));
  }
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const log = fs.openSync(path.join(DATA, "server.log"), "w");
  spawn(process.execPath, [path.join(HERE, "server.mjs")], { detached: true, stdio: ["ignore", log, log], cwd: DATA }).unref();
  for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 100)); if (await up(state())) return true; }
  throw new Error("The diagram server didn't start. Its log is in data/workdeck-diagram/server.log");
}
/** A page's address. A diagram outside the folder gets its own folder instead. */
async function address(folder, file, theme) {
  await ensure();
  const top = rootOf(folder), full = file && path.resolve(top, file), root = full && path.relative(top, full).startsWith("..") ? path.dirname(full) : top;
  fs.mkdirSync(root, { recursive: true });
  const s = state(), real = fs.realpathSync(root), rel = full ? path.relative(root, full) : null;
  const q = new URLSearchParams({ tab: crypto.randomBytes(5).toString("hex"), root: real, key: sign(s.secret, real), ...(rel ? { file: rel } : {}), ...(theme ? { theme } : {}), bar: "1" });
  return { url: `http://127.0.0.1:${s.port}/${s.token}/diagram?${q}`, root: real, file: rel };
}
/** Saves a new diagram under a name that isn't taken. */
function put(folder, name, text) {
  const root = rootOf(folder);
  fs.mkdirSync(root, { recursive: true });
  return save(root, free(root, named(name)), text, { backups: EARLIER }).file;
}

const templates = () => JSON.parse(fs.readFileSync(path.join(HERE, "templates/index.json"), "utf8"));
const jobs = {
  async info({ folder }) {
    const root = rootOf(folder), s = state(), busy = !installed() && (await up(s)) ? await call(s, "setup").then((r) => r.json(), () => ({})) : {};
    return { root, name: path.basename(root), files: fs.existsSync(root) ? list(root) : [], templates: templates(), ready: Boolean(installed()), version: lock().version, download: Math.round(lock().download / 1e6), busy: Boolean(busy.busy), done: busy.done ?? 0, failed: busy.error ?? null };
  },
  async setup() { await ensure(); await call(state(), "setup", { method: "POST" }); return { ok: true }; },
  async up() { return { started: await ensure() }; },
  open: ({ folder, file, theme }) => address(folder, file, theme),
  new({ folder, name, template, theme }) {
    const from = template && templates().find((t) => t.id === template);
    if (template && !from) throw new Error("That template isn't there");
    return address(folder, put(folder, name || from?.file || "", from ? fs.readFileSync(path.join(HERE, "templates", `${from.id}.drawio`), "utf8") : blank()), theme);
  },
  versions({ folder, file }) {
    const now = load(folder, file), at = fs.statSync(path.join(folder, file)).mtimeMs;
    return { now: { at, ...count(now.text) }, versions: versions(folder, file, EARLIER) };
  },
  async press({ page, what }) {
    const s = state(), at = new URL(page);
    if (!s || at.host !== `127.0.0.1:${s.port}`) throw new Error("That page isn't open any more");
    const r = await call(s, `do?${new URLSearchParams({ tab: at.searchParams.get("tab") ?? "", what })}`, { method: "POST" });
    if (!r.ok) throw new Error("That page isn't open any more");
    return { ok: true };
  },
};
try {
  const o = JSON.parse(process.argv[2] ?? "{}");
  if (!Object.hasOwn(jobs, o.do)) throw new Error(`Unknown: ${o.do}. One of ${Object.keys(jobs).join(", ")}`);
  console.log(JSON.stringify(await jobs[o.do](o)));
} catch (e) { console.log(JSON.stringify({ error: e.message })); process.exitCode = 1; }
