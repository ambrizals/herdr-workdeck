// What Herdr calls, with one argument in JSON; the answer is JSON too, {error} when it didn't work.
//   {do: "info", folder}                     the folder's drawings and whether Excalidraw is there
//   {do: "setup"}                            downloads it; info says how far
//   {do: "open", folder, file, theme}        the address of a drawing's page ("" or no file: the page's own list)
//   {do: "new", folder, name, theme}         a blank one, and its address
//   {do: "from", folder, diagram, theme}     one from a database diagram (it, or the path of a file with its JSON)
//   {do: "press", page, what}                a button of that page: save, reload, png, svg, copy-png, copy-svg, dark, light
//   {do: "up"}                               starts the server when it isn't running: {started}
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { DATA, HERE, STATE, code, lock, rootOf, sign } from "./paths.mjs";
import { free, list, named, save } from "./files.mjs";
import { blank, toText } from "./scene.mjs";
import { tables } from "./build.mjs";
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
  throw new Error("The drawing server didn't start. Its log is in data/workdeck-draw/server.log");
}
/** A page's address. A drawing outside the folder gets its own folder instead. */
async function address(folder, file, theme) {
  await ensure();
  const top = rootOf(folder), full = file && path.resolve(top, file), root = full && path.relative(top, full).startsWith("..") ? path.dirname(full) : top;
  fs.mkdirSync(root, { recursive: true });
  const s = state(), real = fs.realpathSync(root), rel = full ? path.relative(root, full) : null;
  const q = new URLSearchParams({ tab: crypto.randomBytes(5).toString("hex"), root: real, key: sign(s.secret, real), ...(rel ? { file: rel } : {}), ...(theme ? { theme } : {}), bar: "1" });
  return { url: `http://127.0.0.1:${s.port}/${s.token}/draw?${q}`, root: real, file: rel };
}
/** Saves a new drawing under a name that isn't taken. */
function put(folder, name, scene) {
  const root = rootOf(folder);
  fs.mkdirSync(root, { recursive: true });
  return save(root, free(root, named(name)), toText(scene), { backups: path.join(DATA, "earlier") }).file;
}

const jobs = {
  async info({ folder }) {
    const root = rootOf(folder), s = state(), busy = !installed() && (await up(s)) ? await call(s, "setup").then((r) => r.json(), () => ({})) : {};
    return { root, name: path.basename(root), files: fs.existsSync(root) ? list(root) : [], ready: Boolean(installed()), version: lock().version, busy: Boolean(busy.busy), done: busy.done ?? 0, failed: busy.error ?? null };
  },
  async setup() { await ensure(); await call(state(), "setup", { method: "POST" }); return { ok: true }; },
  async up() { return { started: await ensure() }; },
  open: ({ folder, file, theme }) => address(folder, file, theme),
  new: ({ folder, name, theme }) => address(folder, put(folder, name, blank()), theme),
  from({ folder, diagram, theme }) {
    const d = typeof diagram === "string" ? JSON.parse(fs.readFileSync(diagram, "utf8")) : diagram;
    return address(folder, put(folder, `${d.title || "database"} tables`.replaceAll("/", "-"), tables(d)), theme);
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
