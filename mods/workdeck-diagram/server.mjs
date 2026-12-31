// Shows draw.io in a page and keeps diagrams in the project's folder. Only this computer reaches it, and only with
// the key in the address. Each folder has a key of its own too, so a page can't ask for another project.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFile } from "node:child_process";
import os from "node:os";
import { DATA, EARLIER, HERE, STATE, code, lock, sign, versionDir } from "./paths.mjs";
import { LIMIT, aside, exported, free, hash, inside, keep, list, load, named, save, version, versions } from "./files.mjs";
import { blank } from "./xml.mjs";
import { install, installed } from "./setup.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".gif": "image/gif", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".xml": "text/xml", ".woff": "font/woff", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
const OURS = new Set(["page.js", "editor.js", "xml.mjs"]), IDLE = 10 * 60_000; // without a page; the top bar starts it again (workdeck-topbar/diagram-tab.js)
// Nothing from outside: no script, picture, font, frame or request that isn't this server's or in the page itself.
const POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
// draw.io itself is a frame of that page: only our own page may show it.
const FRAME = POLICY.replace("frame-ancestors 'none'", "frame-ancestors 'self'");
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
let state = {};
try { state = JSON.parse(fs.readFileSync(STATE, "utf8")); } catch {}
const good = (x) => /^[0-9a-f]{32}$/.test(x ?? ""), random = () => crypto.randomBytes(16).toString("hex");
const token = good(state.token) ? state.token : random(), secret = good(state.secret) ? state.secret : random();
const tabs = new Map(); // the open pages: {tab: {res, root, file, hash, text, at}}
const mine = code();
let used = Date.now(), setup = null, app = null;

const send = (res, code, body, type = "application/json", more = {}) => {
  res.writeHead(code, { "content-type": type, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "content-security-policy": POLICY, "cross-origin-resource-policy": "same-origin", "cross-origin-opener-policy": "same-origin", "cache-control": "no-store", ...more });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
};
const fail = (code, message) => Object.assign(new Error(message), { code });
const body = (req) => new Promise((done, bad) => {
  const parts = []; let size = 0;
  req.on("data", (d) => { size += d.length; if (size > LIMIT) { bad(fail(413, "This diagram is too large to save (more than 50 MB). Use smaller pictures")); req.resume(); parts.length = 0; } else parts.push(d); });
  req.on("end", () => done(Buffer.concat(parts))); req.on("error", bad);
});
const event = (tab, data) => tab.res.write(`data: ${JSON.stringify(data)}\n\n`);
const equal = (a, b) => typeof a === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const theRoot = (q) => {
  const root = q.get("root");
  if (!root || !equal(q.get("key"), sign(secret, root))) throw fail(403, "Not a folder that was opened here");
  if (!path.isAbsolute(root) || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw fail(404, "That folder isn't there");
  return fs.realpathSync(root);
};
/** A picture or its text to the clipboard. The page can't always do it itself: that needs a click in the page. */
const clip = (kind, bytes) => new Promise((done, bad) => {
  const say = (e) => (e ? bad(fail(500, "The clipboard didn't take it")) : done({ ok: true }));
  const feed = (cmd, args) => { const p = execFile(cmd, args, { timeout: 8000 }, say); p.stdin.on("error", () => {}); p.stdin.end(bytes); };
  if (process.platform !== "darwin") return kind === "svg" ? feed("sh", ["-c", "command -v wl-copy >/dev/null && exec wl-copy || exec xclip -selection clipboard"]) : feed("sh", ["-c", "command -v wl-copy >/dev/null && exec wl-copy -t image/png || exec xclip -selection clipboard -t image/png"]);
  if (kind === "svg") return feed("/usr/bin/pbcopy", []);
  const file = path.join(DATA, `clip-${process.pid}.png`);
  fs.writeFileSync(file, bytes, { mode: 0o600 });
  execFile("/usr/bin/osascript", ["-e", "on run a", "-e", "set the clipboard to (read (POSIX file (item 1 of a)) as «class PNGf»)", "-e", "end run", file], { timeout: 8000 }, (e) => { fs.rmSync(file, { force: true }); say(e); });
});

async function answer(req, res) {
  const url = new URL(req.url, "http://127.0.0.1"), q = url.searchParams, [, key, what, ...rest] = url.pathname.split("/");
  const host = `127.0.0.1:${server.address().port}`;
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`) || !["same-origin", "none", undefined].includes(req.headers["sec-fetch-site"])) return send(res, 403, { error: "Not from here" });
  if (!equal(key, token)) return send(res, 404, { error: "Nothing here" });
  used = Date.now();
  const get = req.method === "GET";
  if (!get && req.method !== "POST") return send(res, 405, { error: "Not that way" });
  if (get && what === "diagram") return send(res, 200, fs.readFileSync(path.join(HERE, "page.html")), TYPES[".html"]);
  if (get && OURS.has(what) && !rest.length) return send(res, 200, fs.readFileSync(path.join(HERE, what)), TYPES[".js"]);
  if (get && what === "app") { // draw.io, as setup.mjs left it; its start page is ours
    const top = app ?? versionDir(lock().version), rel = decodeURIComponent(rest.join("/"));
    if (rel === "index.html") return send(res, 200, fs.readFileSync(path.join(HERE, "editor.html")), TYPES[".html"], { "content-security-policy": FRAME });
    const full = path.resolve(top, rel);
    if (!installed() || !full.startsWith(top + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return send(res, 404, { error: "Nothing here" });
    app = top;
    // Kept by the browser, asked again each time: another version has the same address.
    const s = fs.statSync(full), tag = `"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"`, more = { "cache-control": "no-cache", etag: tag };
    return req.headers["if-none-match"] === tag ? (res.writeHead(304, more), res.end()) : send(res, 200, fs.readFileSync(full), TYPES[path.extname(full)] ?? "text/plain", more);
  }
  if (what !== "api") return send(res, 404, { error: "Nothing here" });
  const op = rest[0];
  if (get && op === "health") return send(res, 200, { ok: true, pid: process.pid, tabs: tabs.size, code: mine });
  if (!get && op === "quit") { send(res, 200, { ok: !tabs.size && !setup?.busy }); if (!tabs.size && !setup?.busy) setTimeout(() => process.exit(0), 50); return; }
  if (get && op === "setup") return send(res, 200, { version: lock().version, download: Math.round(lock().download / 1e6), ready: Boolean(installed()), ...(setup ?? {}) });
  if (!get && op === "setup") {
    if (!setup || setup.error) { setup = { busy: true, done: 0 }; install((n) => { setup.done = n; }).then(() => { setup = null; }, (e) => { setup = { error: e.message }; }); }
    return send(res, 200, { ok: true });
  }
  if (!get && op === "do") { // a button of Herdr's top bar
    const tab = tabs.get(q.get("tab"));
    if (tab) event(tab, { do: q.get("what") });
    return send(res, tab ? 200 : 404, { ok: Boolean(tab) });
  }
  const root = theRoot(q);
  if (get && op === "list") return send(res, 200, { name: path.basename(root), files: list(root) });
  if (get && op === "file") {
    const { text, hash: now } = load(root, q.get("file"));
    return send(res, 200, text, "text/plain; charset=utf-8", { "x-hash": now });
  }
  if (get && op === "watch") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    const id = q.get("tab"), tab = { res, root, file: q.get("file") || null, hash: q.get("hash") || null, text: null, at: 0 };
    tabs.get(id)?.res.end();
    tabs.set(id, tab);
    event(tab, { hello: true });
    req.on("close", () => { if (tabs.get(id) === tab) tabs.delete(id); });
    return;
  }
  if (!get && op === "new") return send(res, 200, save(root, free(root, named(q.get("name"))), blank(), { backups: EARLIER }));
  if (!get && op === "save") {
    const at = q.get("copy") === "1" ? free(root, q.get("file")) : q.get("file");
    const done = save(root, at, (await body(req)).toString("utf8"), { base: q.get("base"), force: q.get("force") === "1", backups: EARLIER }), tab = tabs.get(q.get("tab"));
    if (tab && q.get("copy") !== "1") Object.assign(tab, { file: done.file, hash: done.hash, text: null, at: 0 });
    return send(res, 200, done);
  }
  if (!get && op === "aside") return send(res, 200, aside(root, q.get("file"), (await body(req)).toString("utf8"), EARLIER));
  if (!get && op === "elsewhere") { // the project's folder can't be written: beside the other diagrams of this computer
    const home = path.join(os.homedir(), "Diagrams");
    fs.mkdirSync(home, { recursive: true });
    const at = save(home, free(home, path.basename(q.get("file"))), (await body(req)).toString("utf8"), { backups: EARLIER });
    return send(res, 200, { file: path.join("~/Diagrams", at.file) });
  }
  if (get && op === "versions") return send(res, 200, { versions: versions(root, q.get("file"), EARLIER) });
  if (get && op === "version") return send(res, 200, version(root, q.get("file"), q.get("id"), EARLIER), "text/plain; charset=utf-8");
  if (!get && op === "export") return send(res, 200, exported(root, q.get("file"), q.get("ext"), await body(req)));
  if (!get && op === "clip") return send(res, 200, await clip(q.get("kind"), await body(req)));
  send(res, 404, { error: "Nothing here" });
}

const server = http.createServer((req, res) => answer(req, res).catch((e) => {
  if (!res.headersSent) send(res, Number.isInteger(e.code) ? e.code : 500, { error: e.message, ...(e.hash ? { hash: e.hash } : {}) }); else res.end();
}));

// The diagrams on screen: when an agent writes one, its page is told, and the version it replaced is kept.
setInterval(() => {
  for (const tab of tabs.values()) {
    if (!tab.file) continue;
    try {
      const full = inside(tab.root, tab.file), s = fs.statSync(full, { throwIfNoEntry: false });
      if (!s) { if (!tab.gone) { tab.gone = true; event(tab, { gone: true }); } continue; }
      tab.gone = false;
      if (s.mtimeMs === tab.at || Date.now() - s.mtimeMs < 150) continue;
      const text = fs.readFileSync(full, "utf8"), now = hash(text);
      if (tab.text && now !== hash(tab.text)) keep(EARLIER, full, tab.text, { soon: true });
      Object.assign(tab, { at: s.mtimeMs, text });
      if (tab.hash !== now) { tab.hash = now; event(tab, { changed: now }); }
    } catch { /* the next look */ }
  }
}, 500);
setInterval(() => { for (const tab of tabs.values()) tab.res.write(": still here\n\n"); if (tabs.size || setup?.busy) used = Date.now(); else if (Date.now() - used > IDLE) process.exit(0); }, 20_000);

const ready = () => {
  fs.writeFileSync(STATE, JSON.stringify({ port: server.address().port, token, secret, pid: process.pid }), { mode: 0o600 });
  fs.chmodSync(STATE, 0o600);
};
server.once("error", (e) => {
  if (e.code !== "EADDRINUSE" || !state.port) throw e;
  // Another copy of this server has the port, or something else took it: then a new one.
  fetch(`http://127.0.0.1:${state.port}/${token}/api/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false).then((ours) => (ours ? process.exit(0) : server.listen(0, "127.0.0.1", ready)));
});
server.listen(state.port ?? 0, "127.0.0.1", ready);
