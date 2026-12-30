// For changing the Excalidraw version, not for everyday use. Works out which files of which npm packages the editor
// needs and how they find each other, and writes lock.json: addresses, checksums, files and links.
//   mkdir tree && cd tree && npm init -y && npm install --ignore-scripts @excalidraw/excalidraw@… react@18 react-dom@18
//   node make-lock.mjs tree
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { HERE } from "./paths.mjs";
import { requires } from "./link.mjs";

const top = fs.realpathSync(process.argv[2]), lock = JSON.parse(fs.readFileSync(path.join(top, "package-lock.json"), "utf8")).packages;
// Mermaid is several megabytes of parsers for a menu entry this page doesn't show.
const LEFT_OUT = new Set(["@excalidraw/mermaid-to-excalidraw"]);
const read = (f) => fs.readFileSync(f, "utf8"), rel = (f) => path.relative(top, f), isFile = (f) => fs.existsSync(f) && fs.statSync(f).isFile();
const asFile = (f) => {
  const found = [f, `${f}.mjs`, `${f}.js`, `${f}.json`].find(isFile), inner = path.join(f, "package.json");
  if (found) return found;
  if (!isFile(inner)) return asPlain(path.join(f, "index.js"));
  const p = JSON.parse(read(inner));
  return asPlain(path.join(f, p.module ?? p.main ?? "index.js"));
};
const asPlain = (f) => (isFile(f) ? f : undefined);
const ESM = (f, text) => f.endsWith(".mjs") || /^\s*(import[\s{*"']|export[\s{*])|[;}]\s*(export\s*\{|import\s*[{*"'\w][^;()]*from\s*["'])/m.test(text);

/** What a package answers to `sub` for a page (not for Node), import first unless a `require` asks. */
function entry(dir, sub, cjs) {
  const p = JSON.parse(read(path.join(dir, "package.json"))), want = cjs ? ["production", "browser", "require", "default"] : ["production", "browser", "module", "import", "default"];
  // "./*" stands for any part.
  const star = () => { const s = sub && p.exports["./*"]; return s ? JSON.parse(JSON.stringify(s).replaceAll("*", sub)) : null; };
  // A package can name another file for a page: {"./node.js": "./browser.js"}.
  const page = (f) => { const to = !cjs && typeof p.browser === "object" && f ? p.browser[`./${path.relative(dir, f)}`] : null; return to ? path.join(dir, to) : f; };
  const pick = (x) => (typeof x === "string" ? x : x && Object.keys(x).filter((k) => want.includes(k)).map((k) => pick(x[k])).find(Boolean));
  if (p.exports && typeof p.exports !== "string") {
    const hit = pick(p.exports[sub ? `./${sub}` : "."] ?? (sub ? star() : p.exports));
    if (hit) return asFile(path.join(dir, hit));
  }
  if (sub) return asFile(path.join(dir, sub));
  if (typeof p.exports === "string") return asFile(path.join(dir, p.exports));
  const main = (cjs ? p.main : (typeof p.browser === "string" ? p.browser : null) ?? p.module ?? p.main) ?? "index.js";
  return page(asFile(path.join(dir, main)));
}
function resolve(from, spec, cjs) {
  if (spec.startsWith(".")) return asFile(path.resolve(path.dirname(from), spec));
  const parts = spec.split("/"), name = parts.splice(0, spec.startsWith("@") ? 2 : 1).join("/");
  for (let d = path.dirname(from); d.startsWith(top); d = path.dirname(d)) { const at = path.join(d, "node_modules", name); if (fs.existsSync(at)) return entry(at, parts.join("/"), cjs); }
  return null;
}
const imports = (text) => [...new Set([...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']([^"'\s]+)["']/g)].map((m) => m[1]))].filter((x) => /^(\.{1,2}\/|@?[a-z])[\w@./-]*$/i.test(x));

const files = {}, todo = [resolve(path.join(top, "x"), "@excalidraw/excalidraw"), resolve(path.join(top, "x"), "react"), resolve(path.join(top, "x"), "react-dom/client")];
while (todo.length) {
  const f = todo.pop();
  if (files[rel(f)]) continue;
  const text = read(f), kind = f.endsWith(".json") ? "json" : ESM(f, text) ? "esm" : "cjs", links = {};
  for (const spec of kind === "json" ? [] : kind === "esm" ? imports(text) : requires(text)) {
    if (LEFT_OUT.has(spec) || /\.development(\.js)?$/.test(spec)) continue;
    const to = resolve(f, spec, kind === "cjs");
    if (!to) { if (/^\.|^[a-z@]/.test(spec)) console.error(`not found: ${spec} in ${rel(f)}`); continue; }
    links[spec] = rel(to); todo.push(to);
  }
  files[rel(f)] = { kind, links };
}
// Fonts and the style sheet aren't imported by a module.
const ex = "node_modules/@excalidraw/excalidraw/dist/prod";
for (const d of fs.readdirSync(path.join(top, ex, "fonts"))) for (const x of fs.readdirSync(path.join(top, ex, "fonts", d))) files[`${ex}/fonts/${d}/${x}`] = { kind: "asset", links: {} };
files[`${ex}/index.css`] = { kind: "asset", links: {} };

const packages = {};
for (const [f, x] of Object.entries(files)) {
  const dir = f.slice(0, f.lastIndexOf("node_modules/") + 13) + f.slice(f.lastIndexOf("node_modules/") + 13).split("/").slice(0, f.slice(f.lastIndexOf("node_modules/") + 13).startsWith("@") ? 2 : 1).join("/"), p = lock[dir];
  if (!p) throw new Error(`Not in package-lock.json: ${dir}`);
  // Only the links a page wouldn't follow by itself.
  const bare = Object.fromEntries(Object.entries(x.links).filter(([spec, to]) => !(x.kind === "esm" && spec.startsWith(".") && path.join(path.dirname(f), spec) === to)));
  (packages[dir] ??= { name: dir.split("node_modules/").pop(), version: p.version, license: p.license, url: p.resolved, integrity: p.integrity, files: {} }).files[f.slice(dir.length + 1)] = {
    kind: x.kind, sha256: crypto.createHash("sha256").update(fs.readFileSync(path.join(top, f))).digest("hex"), ...(Object.keys(bare).length ? { links: bare } : {}) };
}
const sorted = Object.fromEntries(Object.entries(packages).sort(([a], [b]) => (a < b ? -1 : 1)));
fs.writeFileSync(path.join(HERE, "lock.json"), JSON.stringify({ version: lock["node_modules/@excalidraw/excalidraw"].version, react: lock["node_modules/react"].version, packages: sorted }, null, 1) + "\n");
console.log(`${Object.keys(packages).length} packages, ${Object.keys(files).length} files`);
for (const p of Object.values(sorted)) console.log(p.name, p.version, p.license, Object.entries(p.files).filter(([, x]) => x.kind !== "asset").map(([f, x]) => `${f}:${x.kind}`).slice(0, 6).join(" "));
