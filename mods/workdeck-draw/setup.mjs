// Downloads Excalidraw and what it is built on from npm's registry, checked against the checksums in lock.json, and
// joins the files so that a page can load them as they are. Nothing that was downloaded is run here.
//   node setup.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DATA, HERE, lock, versionDir } from "./paths.mjs";
import { address, linkAll } from "./link.mjs";

const ready = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "ready.json"), "utf8")); } catch { return null; } };
// Another list of files, or another way of joining them, is another installation.
const mark = (l) => crypto.createHash("sha256").update(JSON.stringify(l)).update(fs.readFileSync(path.join(HERE, "link.mjs"))).digest("hex").slice(0, 16);
export const installed = (l = lock()) => ready(versionDir(l.version))?.lock === mark(l);

/** The files `wanted` of a package (a gzipped tar), by their path in it. Names come from the lock, never from the package. */
export function unpack(bytes, wanted) {
  const tar = zlib.gunzipSync(bytes, { maxOutputLength: 200e6 }), out = new Map(), field = (at, n) => tar.toString("utf8", at, at + n).replace(/\0.*$/s, "");
  for (let at = 0; at + 512 <= tar.length && tar[at];) {
    const size = parseInt(field(at + 124, 12).trim() || "0", 8), prefix = field(at + 345, 155), type = field(at + 156, 1);
    const name = (prefix ? `${prefix}/` : "") + field(at, 100), inner = name.slice(name.indexOf("/") + 1); // the first folder is "package"
    if (!Number.isFinite(size) || size < 0) throw new Error("A package couldn't be read");
    if ((type === "0" || type === "") && wanted.has(inner)) out.set(inner, tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  for (const f of wanted) if (!out.has(f)) throw new Error(`A package has no ${f}`);
  return out;
}

async function get(p, tell) {
  if (!p.url.startsWith("https://registry.npmjs.org/")) throw new Error(`Not npm's registry: ${p.url}`);
  const r = await fetch(p.url, { redirect: "error", signal: AbortSignal.timeout(10 * 60_000) }).catch((e) => { throw new Error(`${p.name} couldn't be downloaded (${e.cause?.code ?? e.name}). Check your internet connection`); });
  if (!r.ok) throw new Error(`npm's registry answered ${r.status} for ${p.name}`);
  const total = Number(r.headers.get("content-length")) || 0, parts = [];
  let got = 0;
  for await (const c of r.body) { parts.push(c); got += c.length; if (got > 100e6) throw new Error(`${p.name} is larger than expected`); if (total) tell(got / total); }
  const bytes = Buffer.concat(parts), [kind, sum] = p.integrity.split("-");
  if (kind !== "sha512" || crypto.createHash("sha512").update(bytes).digest("base64") !== sum) throw new Error(`${p.name} doesn't match its checksum, so it was thrown away`);
  return bytes;
}

/** `tell(0 to 1)` as it goes. */
export async function install(tell = () => {}, l = lock()) {
  const dir = versionDir(l.version);
  if (installed(l)) return dir;
  const work = path.join(DATA, `.setup-${process.pid}`), all = Object.entries(l.packages), files = {};
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  try {
    // Nearly all of the download is one package, so that one is most of the bar.
    let small = 0, big = 0;
    const main = "@excalidraw/excalidraw", show = () => tell(Math.min(0.99, big * 0.9 + (small / all.length) * 0.1));
    const one = async ([at, p]) => {
      const want = new Map(Object.entries(p.files)), found = unpack(await get(p, (n) => { if (p.name === main) { big = n; show(); } }), new Set(want.keys()));
      for (const [f, x] of want) {
        const bytes = found.get(f), rel = path.posix.join(at, f), to = path.join(work, rel);
        if (rel.split("/").includes("..") || crypto.createHash("sha256").update(bytes).digest("hex") !== x.sha256) throw new Error(`${p.name} isn't what was expected`);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.writeFileSync(to, bytes);
        files[rel] = x;
      }
      small++; show();
    };
    const queue = [...all].sort((a) => (a[1].name === main ? -1 : 1));
    await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.shift()); }));
    const texts = new Map(), read = (f) => { if (!texts.has(f)) texts.set(f, fs.readFileSync(path.join(work, f), "utf8")); return texts.get(f); };
    linkAll(files, read, (f, text) => fs.writeFileSync(path.join(work, f), text));
    const top = "node_modules/@excalidraw/excalidraw/dist/prod/index.js";
    if (Object.keys(files).some((f) => files[f].kind === "esm" && fs.readFileSync(path.join(work, f), "utf8").includes("https://esm.sh/"))) throw new Error("Excalidraw still asks another server for fonts");
    fs.writeFileSync(path.join(work, "main.js"), `import React from ${JSON.stringify(address("main.js", "node_modules/react/index.js"))};\nimport { createRoot } from ${JSON.stringify(address("main.js", "node_modules/react-dom/client.js"))};\nexport * from ${JSON.stringify(address("main.js", top))};\nexport { React, createRoot };\n`);
    fs.writeFileSync(path.join(work, "LICENSES.txt"), all.map(([, p]) => `${p.name} ${p.version}: ${p.license ?? "see its page on npm"}`).join("\n") + "\n");
    fs.writeFileSync(path.join(work, "ready.json"), JSON.stringify({ version: l.version, lock: mark(l), files: Object.keys(files).length }));
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(work, dir);
    tell(1);
    return dir;
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const { version } = lock();
  console.log(installed() ? `Excalidraw ${version} is already there` : `Downloading Excalidraw ${version}…`);
  try { console.log(await install()); } catch (e) { console.error(`${e.message}. Nothing was changed.`); process.exit(1); }
}
