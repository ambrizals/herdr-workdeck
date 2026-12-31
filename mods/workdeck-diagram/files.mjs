// Diagrams on disk: listing, reading, saving with a conflict check, and earlier versions kept aside.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { count, normal } from "./xml.mjs";

const SKIP = new Set(["node_modules", "vendor", "target", "dist", "build", "Library"]), OURS = [".drawio"], PICTURES = [".png", ".svg"];
export const LIMIT = 50e6;
export const hash = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 32);
const fail = (code, message) => Object.assign(new Error(message), { code });

/** The real path of `rel` in `root`; refuses anything that leaves it, links included, and hidden folders. */
export function inside(root, rel, { ext = OURS } = {}) {
  if (typeof rel !== "string" || !rel || rel.includes("\0") || path.isAbsolute(rel)) throw fail(400, "Not a file of this folder");
  const top = fs.realpathSync(root), full = path.resolve(top, rel);
  if (!full.startsWith(top + path.sep) || path.relative(top, full).split(path.sep).some((x) => x.startsWith("."))) throw fail(403, "Outside this folder");
  if (!ext.includes(path.extname(full).toLowerCase())) throw fail(400, "Not a diagram");
  // Every step is looked at, not only the last that is there: a link to something missing would be written through.
  let at = top;
  for (const part of path.relative(top, full).split(path.sep)) {
    at = path.join(at, part);
    const s = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!s) break;
    if (!s.isSymbolicLink()) continue;
    const real = fs.existsSync(at) ? fs.realpathSync(at) : null;
    if (!real || (real !== top && !real.startsWith(top + path.sep))) throw fail(403, "Outside this folder");
  }
  return full;
}

/** The diagrams of a folder, newest first. */
export function list(root, { depth = 5, max = 200 } = {}) {
  const out = [];
  let seen = 0;
  const walk = (dir, left) => {
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of names) {
      if (e.name.startsWith(".") || ++seen > 20000) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (left > 0 && !SKIP.has(e.name)) walk(full, left - 1); }
      else if (e.isFile() && e.name.toLowerCase().endsWith(".drawio")) { const s = fs.statSync(full, { throwIfNoEntry: false }); if (s) out.push({ file: path.relative(root, full), at: s.mtimeMs, size: s.size }); }
    }
  };
  walk(root, depth);
  return out.sort((a, b) => b.at - a.at).slice(0, max);
}

export function load(root, rel) {
  const full = inside(root, rel), s = fs.statSync(full, { throwIfNoEntry: false });
  if (!s?.isFile()) throw fail(404, "That diagram isn't there any more");
  if (s.size > LIMIT) throw fail(413, "This diagram is too large to open (more than 50 MB)");
  const text = fs.readFileSync(full, "utf8");
  return { text, hash: hash(text) };
}

/** Written beside the file and moved over it, so a diagram is never half saved. */
function put(full, bytes) {
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const part = path.join(path.dirname(full), `.${path.basename(full)}.${process.pid}.${Date.now()}.part`);
  try { fs.writeFileSync(part, bytes, { flag: "wx" }); fs.renameSync(part, full); } catch (e) { fs.rmSync(part, { force: true }); throw e; }
}

const KEEP = 30, GAP = 5 * 60_000;
/** Keeps an earlier version. `soon`: also when one was kept in the last minutes (someone else wrote the file). */
export function keep(backups, full, bytes, { soon = false, now = Date.now() } = {}) {
  const dir = path.join(backups, `${path.basename(full, ".drawio")}-${hash(full).slice(0, 8)}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const had = fs.readdirSync(dir).filter((x) => x.endsWith(".drawio")).sort(), last = had.at(-1);
  if (last && (hash(fs.readFileSync(path.join(dir, last))) === hash(bytes) || (!soon && now - fs.statSync(path.join(dir, last)).mtimeMs < GAP))) return null;
  const name = `${new Date(now).toISOString().replace(/[:.]/g, "-")}.drawio`;
  fs.writeFileSync(path.join(dir, name), bytes, { mode: 0o600 });
  for (const old of had.slice(0, Math.max(0, had.length + 1 - KEEP))) fs.rmSync(path.join(dir, old));
  return path.join(dir, name);
}

/** Saves a diagram. `base` is the version the editor started from (null: a new file): when the file is another one by now, nothing is written. */
export function save(root, rel, text, { base = null, force = false, backups }) {
  const full = inside(root, rel);
  if (Buffer.byteLength(text) > LIMIT) throw fail(413, "This diagram is too large to save (more than 50 MB). Use smaller pictures");
  try { text = normal(text); } catch (e) { throw fail(400, e.message); }
  const old = fs.existsSync(full) ? fs.readFileSync(full) : null;
  if (old && !force && hash(old) !== base) throw Object.assign(fail(409, "The file was changed meanwhile"), { hash: hash(old) });
  if (old && old.length) keep(backups, full, old, { soon: hash(old) !== base });
  put(full, text);
  return { file: path.relative(fs.realpathSync(root), full), hash: hash(text) };
}

/** What someone typed as a file of this folder: "order flow" is diagrams/order-flow.drawio. */
export function named(name, dir = "diagrams") {
  const parts = String(name ?? "").trim().replace(/\.drawio$/i, "").split("/").map((x) => x.trim().replace(/[\u0000-\u001f\\:*?"<>|]/g, "-").replace(/\s+/g, "-").replace(/^\.+/, "").slice(0, 100)).filter(Boolean);
  const file = `${parts.join("/") || "untitled"}.drawio`;
  return parts.length > 1 ? file : path.join(dir, file);
}
/** `rel`, or with a number behind it when that is taken. */
export function free(root, rel, ext = OURS) {
  const end = path.extname(rel), stem = rel.slice(0, rel.length - end.length);
  for (let n = 1; ; n++) { const at = n === 1 ? rel : `${stem}-${n}${end}`; if (!fs.existsSync(inside(root, at, { ext }))) return at; }
}

/** A picture goes beside its diagram, never over an existing file. */
export function exported(root, rel, ext, bytes) {
  if (!PICTURES.includes(ext)) throw fail(400, "Not a picture");
  inside(root, rel);
  const at = free(root, rel.replace(/\.drawio$/i, ext), PICTURES);
  put(inside(root, at, { ext: PICTURES }), bytes);
  return { file: at };
}

const place = (backups, full) => path.join(backups, `${path.basename(full, ".drawio")}-${hash(full).slice(0, 8)}`), ID = /^[\dTZ-]{24}\.drawio$/;
/** The earlier versions of a diagram, newest first. */
export function versions(root, rel, backups) {
  const dir = place(backups, inside(root, rel));
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((x) => ID.test(x)).sort().reverse().map((id) => ({ id, at: Date.parse(id.slice(0, 24).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z$/, "T$1:$2:$3.$4Z")) || fs.statSync(path.join(dir, id)).mtimeMs, ...count(fs.readFileSync(path.join(dir, id), "utf8")) }));
}
export function version(root, rel, id, backups) {
  const file = path.join(place(backups, inside(root, rel)), String(id));
  if (!ID.test(id ?? "") || !fs.existsSync(file)) throw fail(404, "That version isn't there any more");
  return fs.readFileSync(file, "utf8");
}
/** What someone had on screen and gave up for another version: kept among the earlier ones. */
export const aside = (root, rel, text, backups) => ({ kept: Boolean(keep(backups, inside(root, rel), normal(text), { soon: true })) });
