// Shows FigCraft's web version in a page and keeps designs in the project's folder. Only this computer reaches it, and
// only with the key in the address (data/<mod>/server.json).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { DATA, HERE, STATE, VERSION, partDir } from "./paths.mjs";
import { exported, free, hash, inside, keep, list, save, thumbnail } from "./files.mjs";
import { install, installed } from "./setup.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".bin": "application/octet-stream", ".wasm": "application/wasm" };
const BACKUPS = path.join(DATA, "versions"), LIMIT = 300e6;
const IDLE = 10 * 60_000; // without a page; the top bar starts it again (workdeck-topbar/main.js)
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
let state = {};
try { state = JSON.parse(fs.readFileSync(STATE, "utf8")); } catch {}
const token = /^[0-9a-f]{32}$/.test(state.token ?? "") ? state.token : crypto.randomBytes(16).toString("hex");
const tabs = new Map(); // the open pages: {tab: {res, root, file, hash, bytes, at}}
let used = Date.now(), setup = null;

const send = (res, code, body, type = "application/json", more = {}) => {
  res.writeHead(code, { "content-type": type, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": "frame-ancestors 'self'", "cache-control": "no-store", ...more });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
};
const body = (req) => new Promise((done, bad) => {
  const parts = []; let size = 0;
  req.on("data", (d) => { size += d.length; if (size > LIMIT) { bad(Object.assign(new Error("Too large"), { code: 413 })); req.destroy(); } else parts.push(d); });
  req.on("end", () => done(Buffer.concat(parts))); req.on("error", bad);
});
const event = (tab, data) => tab.res.write(`data: ${JSON.stringify(data)}\n\n`);
const theRoot = (q) => {
  const root = q.get("root");
  if (!root || !path.isAbsolute(root) || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw Object.assign(new Error("That folder isn't there"), { code: 404 });
  return fs.realpathSync(root);
};

async function answer(req, res) {
  const url = new URL(req.url, "http://127.0.0.1"), q = url.searchParams, [, key, what, ...rest] = url.pathname.split("/");
  const host = `127.0.0.1:${server.address().port}`;
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`)) return send(res, 403, { error: "Not from here" });
  if (key?.length !== token.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(token))) return send(res, 404, { error: "Nothing here" });
  used = Date.now();
  const get = req.method === "GET";
  if (get && what === "edit") return send(res, 200, fs.readFileSync(path.join(HERE, "page.html")), TYPES[".html"]);
  if (get && what === "page.js") return send(res, 200, fs.readFileSync(path.join(HERE, "page.js")), TYPES[".js"]);
  if (get && what === "app") { // FigCraft itself, as it was downloaded
    const top = partDir("web"), full = path.resolve(top, decodeURIComponent(rest.join("/")) || "index.html");
    if (!full.startsWith(top + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return send(res, 404, { error: "Nothing here" });
    return send(res, 200, fs.readFileSync(full), TYPES[path.extname(full)] ?? "text/plain", /\.(bin|js)$/.test(full) ? { "cache-control": "private, max-age=31536000, immutable" } : {});
  }
  if (what !== "api") return send(res, 404, { error: "Nothing here" });
  const op = rest[0];
  if (get && op === "health") return send(res, 200, { ok: true, pid: process.pid, version: VERSION, tabs: tabs.size });
  if (get && op === "setup") return send(res, 200, { version: VERSION, web: installed("web"), cli: installed("cli"), ...(setup ?? {}) });
  if (!get && op === "setup") {
    if (!setup || setup.error) {
      setup = { busy: true, part: "web", done: 0 };
      (async () => { for (const part of ["web", "cli"]) { setup.part = part; await install(part, (n) => { setup.done = n; }); } setup = null; })().catch((e) => { setup = { error: e.message }; });
    }
    return send(res, 200, { ok: true });
  }
  if (!get && op === "do") { // a button of Herdr's top bar
    const tab = tabs.get(q.get("tab"));
    if (tab) event(tab, { do: q.get("what") });
    return send(res, tab ? 200 : 404, { ok: Boolean(tab) });
  }
  const root = theRoot(q);
  if (get && op === "list") return send(res, 200, { root, name: path.basename(root), files: list(root) });
  if (get && op === "thumb") {
    const png = thumbnail(fs.readFileSync(inside(root, q.get("file"))));
    return png ? send(res, 200, png, "image/png") : send(res, 404, { error: "No picture" });
  }
  if (get && op === "file") {
    const full = inside(root, q.get("file"));
    if (!fs.existsSync(full)) return send(res, 404, { error: "That design isn't there any more" });
    const bytes = fs.readFileSync(full);
    return send(res, 200, bytes, "application/octet-stream", { "x-hash": hash(bytes) });
  }
  if (get && op === "free") return send(res, 200, { file: free(root, q.get("dir") ?? "", q.get("name")) });
  if (get && op === "watch") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    const id = q.get("tab"), tab = { res, root, file: q.get("file") || null, hash: q.get("hash") || null, bytes: null, at: 0 };
    tabs.get(id)?.res.end();
    tabs.set(id, tab);
    event(tab, { hello: true });
    req.on("close", () => { if (tabs.get(id) === tab) tabs.delete(id); });
    return;
  }
  if (!get && op === "new") {
    const file = free(root, "", "Untitled.figcraft");
    return send(res, 200, save(root, file, fs.readFileSync(path.join(HERE, "blank.figcraft")), { backups: BACKUPS }));
  }
  if (!get && op === "save") {
    const done = save(root, q.get("file"), await body(req), { base: q.get("base"), force: q.get("force") === "1", backups: BACKUPS });
    const tab = tabs.get(q.get("tab"));
    if (tab) Object.assign(tab, { file: done.file, hash: done.hash, bytes: null, at: 0 });
    return send(res, 200, done);
  }
  if (!get && op === "export") return send(res, 200, exported(root, q.get("dir") ?? "", q.get("name"), await body(req)));
  send(res, 404, { error: "Nothing here" });
}

const server = http.createServer((req, res) => answer(req, res).catch((e) => {
  if (!res.headersSent) send(res, Number.isInteger(e.code) ? e.code : 500, { error: e.message, ...(e.hash ? { hash: e.hash } : {}) }); else res.end();
}));

// The designs on screen: when an agent writes one, its page is told, and the version it replaced is kept.
setInterval(() => {
  for (const tab of tabs.values()) {
    if (!tab.file) continue;
    try {
      const full = inside(tab.root, tab.file), s = fs.statSync(full, { throwIfNoEntry: false });
      if (!s) { if (!tab.gone) { tab.gone = true; event(tab, { gone: true }); } continue; }
      tab.gone = false;
      if (s.mtimeMs === tab.at || Date.now() - s.mtimeMs < 150) continue;
      const bytes = fs.readFileSync(full), now = hash(bytes);
      if (tab.bytes && now !== hash(tab.bytes)) keep(BACKUPS, full, tab.bytes, { soon: true });
      Object.assign(tab, { at: s.mtimeMs, bytes });
      if (tab.hash !== now) { tab.hash = now; event(tab, { changed: now }); }
    } catch { /* the next look */ }
  }
}, 500);
setInterval(() => { for (const tab of tabs.values()) tab.res.write(": still here\n\n"); if (tabs.size || setup?.busy) used = Date.now(); else if (Date.now() - used > IDLE) process.exit(0); }, 20_000);

const ready = () => {
  fs.writeFileSync(STATE, JSON.stringify({ port: server.address().port, token, pid: process.pid }), { mode: 0o600 });
  fs.chmodSync(STATE, 0o600);
};
server.once("error", (e) => {
  if (e.code !== "EADDRINUSE" || !state.port) throw e;
  // Another copy of this server has the port, or something else took it: then a new one.
  fetch(`http://127.0.0.1:${state.port}/${token}/api/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false).then((ours) => (ours ? process.exit(0) : server.listen(0, "127.0.0.1", ready)));
});
server.listen(state.port ?? 0, "127.0.0.1", ready);
