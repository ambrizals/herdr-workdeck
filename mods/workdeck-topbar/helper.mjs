// One small server for what the mods read again and again (context, cost, subagents, questions, sessions): starting
// Node for every look costs more than the look. Only this computer reaches it, and only with the key in its address
// (data/workdeck-topbar/helper.json, readable by this user alone). It only runs the jobs below.
//   node helper.mjs start    starts it in the background, unless it runs already
//   node helper.mjs          runs it
// It ends when nobody has asked for a while, and when one of its files changed: the next question starts a new one.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ME = fileURLToPath(import.meta.url), HERE = path.dirname(ME), MODS = path.dirname(HERE);
const DATA = path.join(path.dirname(MODS), "data", "workdeck-topbar"), STATE = path.join(DATA, "helper.json");
const FILES = [ME, ...["workdeck-topbar/fill.mjs", "workdeck-pane-controls/context.mjs", "workdeck-pane-controls/claude-subs.mjs", "workdeck-asks/asks.mjs", "workdeck-spaces/sessions.mjs", "workdeck-spaces/closed.mjs", "workdeck-spaces/talks.mjs", "workdeck-subagents/history.mjs"].map((x) => path.join(MODS, x))];
const IDLE = 3 * 60_000, LIMIT = 15_000;
const NAME = /^\w[\w.-]{0,63}$/;
/** What the files are now; another answer later means they changed. */
export const stamp = (files = FILES) => files.map((f) => { try { const s = fs.statSync(f); return `${s.size}:${s.mtimeMs}`; } catch { return "-"; } }).join("|");
/** Only terminal names pass, and never more than a screenful. */
export const namesOf = (list) => (Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === "string" && NAME.test(x)))].slice(0, 100) : []);
/** A folder is a whole path, or nothing. */
export const folderOf = (f) => (typeof f === "string" && f.startsWith("/") && f.length < 1000 && !f.includes("\0") ? f : undefined);
/** A state file is one of ours, by its short name. */
export const fileOf = (name, data = path.dirname(DATA)) => ({ topbar: path.join(data, "workdeck-topbar/context.json"), agents: path.join(data, "workdeck-agents/context.json"), fill: path.join(data, "workdeck-topbar/fill.json") })[name] ?? null;

/** One at a time for each file, and the same question asked meanwhile gets the same answer. */
export function lanes() {
  const last = new Map(), open = new Map();
  return (lane, question, work) => {
    const same = open.get(question);
    if (same) return same;
    const mine = (last.get(lane) ?? Promise.resolve()).catch(() => {}).then(work).finally(() => { open.delete(question); if (last.get(lane) === mine) last.delete(lane); });
    last.set(lane, mine); open.set(question, mine);
    return mine;
  };
}
const within = (work, ms) => { let t; return Promise.race([work, new Promise((_, bad) => { t = setTimeout(() => bad(Object.assign(new Error("Too slow"), { code: 504 })), ms); })]).finally(() => clearTimeout(t)); };
const state = () => { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { return null; } };

async function serve() {
  const [{ contexts }, { asks }, { sessions }, { fill }, { closed }, { talks, talk }] = await Promise.all([import("../workdeck-pane-controls/context.mjs"), import("../workdeck-asks/asks.mjs"), import("../workdeck-spaces/sessions.mjs"), import("./fill.mjs"), import("../workdeck-spaces/closed.mjs"), import("../workdeck-spaces/talks.mjs")]);
  const jobs = { context: (o) => contexts(o.names, fileOf(o.file), o.all), asks: (o) => asks(o.names), sessions: (o) => sessions(o.names), closed: (o) => closed(o.names), talks: (o) => (o.folder ? talks(o.folder) : { rows: [], failed: [] }), talk: (o) => talk(...o.names), fill: async (o) => { await fill(fileOf("fill"), o.names); return {}; } };
  const token = crypto.randomBytes(16).toString("hex"), mine = stamp(), lane = lanes();
  let used = Date.now(), busy = 0;
  const server = http.createServer((req, res) => {
    const send = (code, body) => { res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" }); res.end(JSON.stringify(body)); };
    const [, key, what] = (req.url ?? "").split("/");
    // Never for a web page: those send an origin, and can't know the key.
    if (req.headers.host !== `127.0.0.1:${server.address().port}` || req.headers.origin || req.headers["sec-fetch-site"]) return send(403, {});
    if (key?.length !== token.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(token))) return send(404, {});
    if (what === "health") return send(200, { pid: process.pid });
    if (req.method !== "POST" || !Object.hasOwn(jobs, what)) return send(404, {});
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (d) => { text += d; if (text.length > 20_000) req.destroy(); });
    req.on("end", async () => {
      used = Date.now(); busy++;
      try {
        const o = JSON.parse(text || "{}"), ask = { names: namesOf(o.names), ...(o.all && { all: namesOf(o.all) }), file: o.file, folder: folderOf(o.folder) };
        send(200, await within(lane(`${what} ${ask.file ?? ""}`, `${what} ${JSON.stringify(ask)}`, () => jobs[what](ask)), LIMIT));
      } catch (e) { send(e.code === 504 ? 504 : 500, { error: "It didn't work" }); } finally { busy--; used = Date.now(); }
    });
  });
  const end = () => { if (state()?.pid === process.pid) fs.rmSync(STATE, { force: true }); process.exit(0); };
  server.listen(0, "127.0.0.1", () => {
    fs.mkdirSync(DATA, { recursive: true });
    fs.writeFileSync(`${STATE}.${process.pid}`, JSON.stringify({ port: server.address().port, token, pid: process.pid }), { mode: 0o600 });
    fs.renameSync(`${STATE}.${process.pid}`, STATE);
  });
  // Another one took over (two windows started at once), nobody asks, or the files changed: then it goes.
  setInterval(() => { if (!busy && (Date.now() - used > IDLE || stamp() !== mine || (state()?.pid ?? process.pid) !== process.pid)) end(); }, 5000);
  for (const s of ["SIGTERM", "SIGINT"]) process.on(s, end);
}
async function start() {
  const s = state(), up = s && await fetch(`http://127.0.0.1:${s.port}/${s.token}/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);
  if (!up) spawn(process.execPath, [ME], { detached: true, stdio: "ignore", cwd: path.dirname(MODS) }).unref();
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(ME)) await (process.argv[2] === "start" ? start() : serve());
