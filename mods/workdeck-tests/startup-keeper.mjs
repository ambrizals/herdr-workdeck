// The keeper: one small process per project and environment that holds the services Startup started. A service must
// outlive the run that started it, its output must have secrets replaced before it reaches the disk, and it must stop
// when Herdr closes; the keeper does those three things. It is started by startup.mjs: node startup-keeper.mjs <folder>.
// It listens on this computer only, with a one-time word that is kept in a file only this user can read.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createSecrets } from "./secrets.mjs";
import { alive, groupMembers, startOf, stopProcess, there } from "./startup-proc.mjs";

export const LOG_LIMIT = 1_000_000;
const LINE_LIMIT = 16_384;
const IDLE_MS = Number(process.env.TESTS_KEEPER_IDLE) || 15_000;
const plain = (text) => String(text).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");
/** One log per step: a space and an underscore stay apart. */
export const logName = (name) => `${encodeURIComponent(name)}.log`;

/** Adds lines to a step's log. Over the limit, the older half goes. */
export function appendLog(file, text, limit = LOG_LIMIT) {
  fs.appendFileSync(file, text, { mode: 0o600 });
  if (fs.statSync(file).size <= limit) return false;
  const all = fs.readFileSync(file);
  const from = all.indexOf(10, all.length - Math.floor(limit / 2));
  fs.writeFileSync(file, Buffer.concat([Buffer.from("(older output was removed)\n"), all.subarray(from < 0 ? all.length : from + 1)]), { mode: 0o600 });
  return true;
}

/** The file beside a log that has one line per line of the log: the moment it was written (ms), or "-" when unknown. */
export const timesName = (log) => `${log}.times`;

/** Notes the moment of the line just added. `cut`: the log lost its older half, so the times lose the same lines. */
export function noteTime(log, cut = false, now = Date.now()) {
  const file = timesName(log);
  fs.appendFileSync(file, `${now}\n`, { mode: 0o600 });
  if (!cut) return;
  const lines = fs.readFileSync(log, "utf8").split("\n").length - 1, times = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  fs.writeFileSync(file, ["-", ...times.slice(-(lines - 1))].join("\n") + "\n", { mode: 0o600 });
}

async function keep(dir) {
  fs.mkdirSync(path.join(dir, "logs"), { recursive: true, mode: 0o700 });
  const me = { pid: process.pid, pstart: startOf(process.pid) };
  const lock = path.join(dir, "lock"), stateFile = path.join(dir, "state.json"), keeperFile = path.join(dir, "keeper.json");
  // One keeper per folder: the lock names its holder, and a holder that is gone is replaced.
  for (let i = 0; ; i++) {
    try { fs.writeFileSync(lock, JSON.stringify(me), { flag: "wx", mode: 0o600 }); break; } catch {
      let holder = null;
      try { holder = JSON.parse(fs.readFileSync(lock, "utf8")); } catch { /* being written, or damaged */ }
      if ((holder && alive(holder.pid, holder.pstart)) || i >= 3) return;
      if (!holder) await new Promise((r) => setTimeout(r, 150));
      try { if (!holder || !alive(holder.pid, holder.pstart)) fs.rmSync(lock, { force: true }); } catch { /* another one did */ }
    }
  }
  const secrets = createSecrets({ root: dir });
  const steps = new Map(); // name -> what is known of a step that was started here
  const runs = new Set();
  let owner = null, last = Date.now(), closing = false;
  const token = crypto.randomBytes(24).toString("hex");

  const shown = (s) => ({ name: s.name, kind: s.kind, print: s.print, pid: s.pid, pstart: s.pstart, state: s.state, code: s.code, signal: s.signal, since: s.since, ended: s.ended, readyMs: s.readyMs, sawText: s.sawText, members: s.members, log: s.log });
  const save = () => {
    const tmp = `${stateFile}.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ keeper: closing ? null : me, steps: [...steps.values()].map(shown) }), { mode: 0o600 });
    fs.renameSync(tmp, stateFile);
  };
  const running = (s) => s.state !== "ended" || (s.kind === "service" && (s.members ?? []).some((m) => alive(m.pid, m.pstart)));

  // What a keeper that was killed left behind: it can't be listened to any more, so it is stopped (each one checked).
  try {
    for (const s of JSON.parse(fs.readFileSync(stateFile, "utf8")).steps ?? []) {
      if (s.kind === "service" || s.state !== "ended") await stopProcess(s, { grace: 3000 });
      steps.set(s.name, { ...s, state: "ended", ended: s.ended ?? Date.now(), code: s.code ?? null, lost: true });
    }
  } catch { /* nothing was left */ }

  function write(s, line) {
    const text = secrets.hide(plain(line));
    if (s.text && !s.sawText && text.includes(s.text)) { s.sawText = true; save(); }
    // Beside the log, the moment of each line: so a line can be placed beside a case that ran then.
    try { noteTime(s.log, appendLog(s.log, `${text}\n`)); } catch { /* the disk is full or the folder is gone: the service goes on */ }
  }
  function listen(s, stream) {
    let buf = "";
    stream.setEncoding("utf8");
    stream.on("data", (d) => {
      buf += d;
      for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) write(s, buf.slice(0, i));
      if (buf.length > LINE_LIMIT) { write(s, buf); buf = ""; }
    });
    stream.on("end", () => { if (buf) write(s, buf); buf = ""; });
    stream.on("error", () => {});
  }

  async function stop(s) {
    if (!running(s)) return false;
    s.stopping = true;
    const did = await stopProcess(s);
    s.members = [];
    if (s.state !== "ended") Object.assign(s, { state: "ended", ended: Date.now(), code: s.code ?? null });
    s.stopped = true;
    save();
    return did;
  }

  async function start(body) {
    const spec = body.spec;
    for (const v of body.hide ?? []) secrets.remember(v);
    const old = steps.get(spec.name);
    if (old && running(old)) {
      if (old.print === spec.print && old.state !== "ended" && !old.stopping) { old.starters.add(body.run); return { ok: true, already: true, pid: old.pid }; }
      await stop(old); // ours, but started from another command: the new one takes its place
    }
    const log = path.join(dir, "logs", logName(spec.name));
    fs.rmSync(timesName(log), { force: true });
    fs.rmSync(`${log}.1`, { force: true });
    try { fs.renameSync(log, `${log}.1`); } catch { /* no earlier output */ }
    fs.writeFileSync(log, "", { mode: 0o600 });
    const s = { name: spec.name, kind: spec.kind, print: spec.print, text: spec.text ?? null, state: "starting", since: Date.now(), code: null, signal: null, sawText: false, members: [], log, starters: new Set([body.run]) };
    steps.set(s.name, s);
    return new Promise((resolve) => {
      // Its own group, so that a stop reaches everything the command started. The command is the project's own text, given to sh as it is.
      const child = spawn("/bin/sh", ["-c", spec.command], { cwd: spec.cwd, env: body.env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
      child.on("error", (e) => {
        Object.assign(s, { state: "ended", ended: Date.now(), code: 127 });
        write(s, `could not start: ${e.message}`);
        save();
        resolve({ ok: true, pid: null });
      });
      child.on("spawn", () => {
        s.pid = child.pid;
        s.pstart = startOf(child.pid);
        listen(s, child.stdout);
        listen(s, child.stderr);
        save();
        resolve({ ok: true, pid: s.pid });
      });
      let end = null;
      const ended = () => { if (!end) return; Object.assign(s, { state: "ended", ...end }); end = null; save(); };
      child.on("exit", (code, signal) => {
        // What stays of its group is remembered now, while the group's number can't have been given to another.
        s.members = s.kind === "service" && !s.stopping ? groupMembers(child.pid).filter((m) => m.pid !== child.pid) : [];
        end = { ended: Date.now(), code, signal };
        setTimeout(ended, 400); // its last lines first, unless something it started keeps the output open
      });
      child.on("close", ended);
    });
  }

  async function shutdown() {
    if (closing) return;
    closing = true;
    await Promise.all([...steps.values()].map((s) => stop(s)));
    save();
    fs.rmSync(keeperFile, { force: true });
    fs.rmSync(lock, { force: true });
    process.exit(0);
  }

  const routes = {
    "/state": () => ({ ok: true, steps: [...steps.values()].map(shown), owner }),
    "/hello": (b) => {
      runs.add(b.run);
      // The app outranks a terminal: once the app is known, the services live as long as it does.
      if (b.owner && (!owner || (owner.kind !== "app" && b.owner.kind === "app") || !there(owner.pid))) owner = b.owner;
      return { ok: true };
    },
    "/start": start,
    "/ready": (b) => { const s = steps.get(b.name); if (s && s.state === "starting") { s.state = "running"; s.readyMs = Date.now() - s.since; save(); } return { ok: true }; },
    "/stop": async (b) => {
      runs.delete(b.run);
      if (b.unlessOthers && [...runs].some((p) => p !== b.run && there(p))) return { ok: true, stopped: [], others: true };
      const stopped = [];
      for (const s of steps.values()) if ((!b.names || b.names.includes(s.name)) && await stop(s)) stopped.push(s.name);
      return { ok: true, stopped };
    },
    "/quit": async () => {
      const stopped = [...steps.values()].filter(running).map((s) => s.name);
      await Promise.all([...steps.values()].map((s) => stop(s)));
      return { ok: true, stopped, quit: true };
    },
  };

  const server = http.createServer((req, res) => {
    const answer = (status, body) => { res.writeHead(status, { "Content-Type": "application/json", Connection: "close" }); res.end(JSON.stringify(body)); };
    const route = routes[req.url];
    if (req.method !== "POST" || !route || req.headers["x-token"] !== token) return answer(403, { ok: false });
    const chunks = [];
    let size = 0;
    req.on("data", (d) => { size += d.length; if (size > 4_000_000) req.destroy(); else chunks.push(d); });
    req.on("end", async () => {
      last = Date.now();
      try {
        const result = await route(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
        if (result.quit) res.on("finish", shutdown);
        answer(200, result);
      } catch (e) { answer(500, { ok: false, message: String(e?.message ?? e) }); }
      last = Date.now();
    });
  });
  for (const sig of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(sig, shutdown);
  setInterval(() => {
    if (closing) return;
    if (owner && !there(owner.pid)) return shutdown(); // Herdr closed, or the terminal that started it
    // A step that nobody waits for any more (its run was killed) is not left half-started.
    for (const s of steps.values()) if (s.state === "starting" && ![...s.starters].some((p) => there(p))) stop(s);
    if (![...steps.values()].some(running) && Date.now() - last > IDLE_MS) shutdown();
  }, 1000);
  server.listen(0, "127.0.0.1", () => {
    fs.writeFileSync(`${keeperFile}.tmp`, JSON.stringify({ ...me, port: server.address().port, token }), { mode: 0o600 });
    fs.renameSync(`${keeperFile}.tmp`, keeperFile);
    save();
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) await keep(path.resolve(process.argv[2]));
