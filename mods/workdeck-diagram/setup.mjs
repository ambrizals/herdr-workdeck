// Downloads draw.io from its own repository on GitHub: one commit, and of that only the files in lock.json, each checked
// against its checksum. Nothing that was downloaded is run here.
//   node setup.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { DATA, lock, versionDir } from "./paths.mjs";
import { untar } from "./tar.mjs";

const ready = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "ready.json"), "utf8")); } catch { return null; } };
const mark = (l) => crypto.createHash("sha256").update(JSON.stringify(l)).digest("hex").slice(0, 16);
export const installed = (l = lock()) => ready(versionDir(l.version))?.lock === mark(l);

async function* body(l, tell, get) {
  if (!l.url.startsWith("https://codeload.github.com/jgraph/drawio/tar.gz/")) throw new Error(`Not draw.io's own address: ${l.url}`);
  const r = await get(l.url, { redirect: "error", signal: AbortSignal.timeout(20 * 60_000) }).catch((e) => { throw new Error(`draw.io couldn't be downloaded (${e.cause?.code ?? e.name}). Check your internet connection`); });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  let got = 0;
  try {
    for await (const c of r.body) { got += c.length; if (got > l.download * 1.5 + 1e6) throw new Error("The download is larger than expected"); tell(Math.min(0.98, got / l.download)); yield c; }
  } catch (e) { throw /larger/.test(e.message) ? e : new Error("The download stopped halfway. Check your internet connection"); }
}

/** `tell(0 to 1)` as it goes. */
export async function install(tell = () => {}, l = lock(), get = fetch) {
  const dir = versionDir(l.version);
  if (installed(l)) return dir;
  const work = path.join(DATA, `.setup-${process.pid}`), top = `drawio-${l.commit}/`, web = `${top}src/main/webapp/`, left = new Set(Object.keys(l.files));
  const rel = (n) => (n === `${top}LICENSE` ? "LICENSE" : n.startsWith(web) ? n.slice(web.length) : null);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  try {
    const zip = zlib.createGunzip(), from = Readable.from(body(l, tell, get));
    from.on("error", (e) => zip.destroy(e));
    await untar(from.pipe(zip), (n) => left.has(rel(n)), (n, bytes) => {
      const f = rel(n), to = path.join(work, f);
      if (!to.startsWith(work + path.sep) || f.split("/").includes("..") || crypto.createHash("sha256").update(bytes).digest("base64").replace(/=+$/, "") !== l.files[f]) throw new Error(`${f} doesn't match its checksum, so the download was thrown away`);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, bytes);
      left.delete(f);
    });
    if (left.size) throw new Error(`The download has no ${[...left][0]}`);
    fs.writeFileSync(path.join(work, "ready.json"), JSON.stringify({ version: l.version, lock: mark(l), files: Object.keys(l.files).length }));
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(work, dir);
    // An older version isn't used any more.
    for (const old of fs.readdirSync(path.dirname(dir))) if (old !== path.basename(dir)) fs.rmSync(path.join(path.dirname(dir), old), { recursive: true, force: true });
    tell(1);
    return dir;
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const { version, download } = lock();
  console.log(installed() ? `draw.io ${version} is already there` : `Downloading draw.io ${version}, about ${Math.round(download / 1e6)} MB…`);
  try { console.log(await install()); } catch (e) { console.error(`${e.message}. Nothing was changed.`); process.exit(1); }
}
