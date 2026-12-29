// Design files on disk: listing, reading, saving with a conflict check, and earlier versions kept aside.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const SKIP = new Set(["node_modules", "vendor", "target", "dist", "build", "Library"]);
const EXPORTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".svg", ".pdf", ".xml", ".json", ".fig", ".css", ".gif", ".zip", ".figcraft"]);
export const hash = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 32);
const fail = (code, message) => Object.assign(new Error(message), { code });

/** The real path of `rel` in `root`; refuses anything that leaves it, links included, and hidden folders. */
export function inside(root, rel, { ext = [".figcraft"] } = {}) {
  if (typeof rel !== "string" || !rel || rel.includes("\0") || path.isAbsolute(rel)) throw fail(400, "Not a file of this folder");
  const top = fs.realpathSync(root), full = path.resolve(top, rel);
  if (!full.startsWith(top + path.sep) || path.relative(top, full).split(path.sep).some((x) => x.startsWith("."))) throw fail(403, "Outside this folder");
  if (!ext.includes(path.extname(full).toLowerCase())) throw fail(400, "Not a design file");
  let at = full;
  while (!fs.existsSync(at)) at = path.dirname(at);
  const real = fs.realpathSync(at);
  if (real !== top && !real.startsWith(top + path.sep)) throw fail(403, "Outside this folder");
  return full;
}

/** The designs of a folder, newest first. */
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
      else if (e.isFile() && e.name.toLowerCase().endsWith(".figcraft")) { const s = fs.statSync(full); out.push({ file: path.relative(root, full), at: s.mtimeMs, size: s.size }); }
    }
  };
  walk(root, depth);
  return out.sort((a, b) => b.at - a.at).slice(0, max);
}

/** The picture inside a .figcraft file (a zip), or null. */
export function thumbnail(bytes) {
  let end = bytes.length - 22;
  while (end >= 0 && bytes.length - end < 66000 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || bytes.readUInt32LE(end) !== 0x06054b50) return null;
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0 && at + 46 <= bytes.length && bytes.readUInt32LE(at) === 0x02014b50; n--) {
    const len = bytes.readUInt16LE(at + 28), name = bytes.toString("utf8", at + 46, at + 46 + len);
    if (name === "thumbnail.png") {
      const local = bytes.readUInt32LE(at + 42), size = bytes.readUInt32LE(at + 20);
      const from = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28), part = bytes.subarray(from, from + size);
      return bytes.readUInt16LE(at + 10) === 8 ? zlib.inflateRawSync(part, { maxOutputLength: 20e6 }) : part;
    }
    at += 46 + len + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
  }
  return null;
}

/** Written beside the file and moved over it, so a design is never half saved. */
function put(full, bytes) {
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const part = path.join(path.dirname(full), `.${path.basename(full)}.${process.pid}.${Date.now()}.part`);
  try { fs.writeFileSync(part, bytes); fs.renameSync(part, full); } catch (e) { fs.rmSync(part, { force: true }); throw e; }
}

const KEEP = 30, GAP = 5 * 60_000;
/** Keeps an earlier version. `soon`: also when one was kept in the last minutes (someone else wrote the file). */
export function keep(backups, full, bytes, { soon = false, now = Date.now() } = {}) {
  const dir = path.join(backups, `${path.basename(full, ".figcraft")}-${hash(full).slice(0, 8)}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const had = fs.readdirSync(dir).filter((x) => x.endsWith(".figcraft")).sort();
  const last = had.at(-1);
  if (last && (hash(fs.readFileSync(path.join(dir, last))) === hash(bytes) || (!soon && now - fs.statSync(path.join(dir, last)).mtimeMs < GAP))) return null;
  const name = `${new Date(now).toISOString().replace(/[:.]/g, "-")}.figcraft`;
  fs.writeFileSync(path.join(dir, name), bytes, { mode: 0o600 });
  for (const old of had.slice(0, Math.max(0, had.length + 1 - KEEP))) fs.rmSync(path.join(dir, old));
  return path.join(dir, name);
}

/** Saves a design. `base` is the version the editor started from: when the file is another one by now, nothing is written. */
export function save(root, rel, bytes, { base = null, force = false, backups }) {
  const full = inside(root, rel);
  if (bytes.length < 4 || bytes.readUInt32LE(0) !== 0x04034b50) throw fail(400, "Not a design file");
  const old = fs.existsSync(full) ? fs.readFileSync(full) : null;
  if (old && !force && hash(old) !== base) throw Object.assign(fail(409, "The file was changed meanwhile"), { hash: hash(old) });
  if (old) keep(backups, full, old, { soon: hash(old) !== base });
  put(full, bytes);
  return { file: path.relative(fs.realpathSync(root), full), hash: hash(bytes) };
}

/** A file name that isn't taken, in `dir` of `root`. */
export function free(root, dir, name, ext = [".figcraft"]) {
  const clean = path.basename(String(name)).replace(/[\u0000-\u001f/\\:]/g, "-").replace(/^\.+/, "").slice(0, 120) || "Untitled.figcraft";
  const end = path.extname(clean), stem = clean.slice(0, clean.length - end.length);
  for (let n = 1; ; n++) {
    const rel = path.join(dir, n === 1 ? clean : `${stem}-${n}${end}`);
    if (!fs.existsSync(inside(root, rel, { ext }))) return rel;
  }
}

/** Pictures and other copies go to `exports` beside the design, never over an existing file. */
export function exported(root, dir, name, bytes) {
  const rel = free(root, path.join(dir, "exports"), name, [...EXPORTS]);
  put(inside(root, rel, { ext: [...EXPORTS] }), bytes);
  return { file: rel };
}
