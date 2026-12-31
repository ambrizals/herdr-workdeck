// Startup: what a run starts before the tests (database, test data, backend, frontend), in order, each until it is
// ready. It is optional: a project without `start:` has none of this. Here: who allowed which command, which steps a
// run needs, the "ready" checks, and talking to the keeper (startup-keeper.mjs), which holds the services. The rules
// are in README.md, "Startup".
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { leavesProject } from "./config.mjs";
import { hashOf, secretNames, SECRET_REF } from "./secrets.mjs";
import { logName } from "./startup-keeper.mjs";
import { alive, startOf, stopProcess } from "./startup-proc.mjs";

const KEEPER = path.join(path.dirname(fileURLToPath(import.meta.url)), "startup-keeper.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const real = (root) => { try { return fs.realpathSync(root); } catch { return path.resolve(root); } };
const tenth = (ms) => Math.round(ms / 100) / 10;
const readJson = (file, or) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return or; } };
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${file}.${process.pid}`, JSON.stringify(value, null, 1) + "\n", { mode: 0o600 });
  fs.renameSync(`${file}.${process.pid}`, file);
}

/** data/my-tests-startup in the Herdr folder (`here` is this mod's folder); TESTS_STARTUP_DATA changes it, for tests. */
export const startupDirOf = (here, env = process.env) => env.TESTS_STARTUP_DATA || path.resolve(here, "../../data/my-tests-startup");
const projectDir = (dir, root) => path.join(dir, `${path.basename(path.resolve(root))}-${hashOf(root)}`);
/** Where the keeper of one project and environment lives: its address, what it started, the output. */
export const envDirOf = (dir, root, envName) => path.join(projectDir(dir, root), encodeURIComponent(envName));

// ---------------------------------------------------------------- permission

/** What of a step must be allowed: a change in any of it asks again. */
export const specOf = (s) => ({ kind: s.kind, command: s.command, in: s.in ?? "", env: Object.fromEntries(Object.entries(s.env ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))) });
/** One mark for this project folder, environment, name and what specOf gives. */
export const printOf = (root, envName, s) => crypto.createHash("sha256").update(JSON.stringify([real(root), envName, s.name, specOf(s)])).digest("hex");

const allowedFile = (dir, root) => path.join(projectDir(dir, root), "allowed.json");
/** { environment: { name: { print, kind, command, in, env, at } } }: kept outside the project, on this computer. */
export const readAllowed = (dir, root) => readJson(allowedFile(dir, root), {});

/**
 * Remembers that the person allowed these steps as they were shown. Only startup-allow.mjs calls it, for the Tests tab;
 * no command of tests.mjs does.
 */
export function allowSteps(dir, root, envName, steps, at = new Date().toISOString()) {
  const all = readAllowed(dir, root);
  all[envName] = { ...(all[envName] ?? {}) };
  for (const s of steps) all[envName][s.name] = { print: printOf(root, envName, s), ...specOf(s), at };
  writeJson(allowedFile(dir, root), all);
}

/** For each step: { allowed, was } where `was` is what was allowed under this name before (null when never). */
export function permission(dir, root, envName, steps) {
  const mine = readAllowed(dir, root)[envName] ?? {};
  return new Map(steps.map((s) => {
    const a = Object.hasOwn(mine, s.name) ? mine[s.name] : null;
    const allowed = a?.print === printOf(root, envName, s);
    return [s.name, { allowed, was: a && !allowed ? { kind: a.kind, command: a.command, in: a.in, env: a.env } : null }];
  }));
}

export const permissionLine = (names) => `Startup needs your permission: ${names.join(", ")}. They are new or have changed. Allow them in Tests, Startup. Nothing was started.`;

// ---------------------------------------------------------------- what a run needs

/** "api" and "ui": the kinds of the chosen cases, of the cases they need, and of the cases that sign them in. */
export function kindsOf(cases, signs, ids) {
  const byId = new Map(cases.map((c) => [c.id, c])), kinds = new Set(), seen = new Set(), todo = [...ids];
  while (todo.length) {
    const c = byId.get(todo.pop());
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    kinds.add(c.type);
    todo.push(...(c.needs ?? []).map((n) => n.case));
    const sign = c.signed_in_as ? signs[c.signed_in_as] : null;
    if (sign?.request) kinds.add("api");
    if (c.type === "ui" && sign?.ui_case) todo.push(sign.ui_case);
  }
  return kinds;
}

/** The steps a run of these kinds starts; `only` names one step instead. */
export const neededSteps = (steps, kinds, only = null) => steps.filter((s) => (only ? s.name === only : !s.for || kinds.has(s.for)));
/** The secrets the steps' env names. */
export const secretsOf = (steps) => [...new Set(steps.flatMap((s) => secretNames(Object.values(s.env ?? {}).join("\n"))))];

// ---------------------------------------------------------------- ready checks

/**
 * Whether an address answers: one GET, no body read, redirects not followed, a short wait. Any answer below 500 counts
 * (a sign-in page or a 404 comes from a server that is up; 500 and above from one that is not ready).
 */
export async function answers(url, timeout = 1500) {
  try {
    const res = await fetch(url, { method: "GET", redirect: "manual", headers: { Accept: "*/*" }, signal: AbortSignal.timeout(timeout) });
    res.body?.cancel().catch(() => {});
    return res.status < 500;
  } catch { return false; }
}

const connects = (port, host, timeout) => new Promise((resolve) => {
  const socket = net.connect({ port, host });
  const end = (ok) => { socket.destroy(); resolve(ok); };
  socket.setTimeout(timeout, () => end(false));
  socket.on("connect", () => end(true));
  socket.on("error", () => end(false));
});
/** Whether something listens on a port of this computer: a connection that is closed at once, nothing is sent. */
export const portOpen = async (port, timeout = 800) => (await connects(port, "127.0.0.1", timeout)) || connects(port, "::1", timeout);

export async function isReady(ready, seen = null) {
  if (ready.type === "http") return answers(ready.url);
  if (ready.type === "port") return portOpen(ready.port);
  return seen?.sawText === true;
}

/** The port of a ready address on this computer, or null. */
export function localPort(ready) {
  if (ready?.type !== "http") return null;
  const u = new URL(ready.url);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return null;
  return Number(u.port) || (u.protocol === "https:" ? 443 : 80);
}

/** The name of the program that listens on a port, or null. Only asks lsof; nothing is sent to the program. */
export function programOn(port) {
  const lsof = ["/usr/sbin/lsof", "/usr/bin/lsof"].find((f) => fs.existsSync(f)); // macOS, Linux
  if (!lsof) return null;
  const r = spawnSync(lsof, ["+c", "0", "-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fc"], { encoding: "utf8", timeout: 5000 });
  const line = String(r.stdout ?? "").split("\n").find((l) => l.startsWith("c"));
  return line ? line.slice(1).replace(/\\x20/g, " ") : null;
}

const readyWords = (ready) => (ready.type === "http" ? ready.url : ready.type === "port" ? `port ${ready.port}` : `the text "${ready.text}"`);
const lateWords = (ready, s) => (ready.type === "http" ? `${ready.url} gave no answer in ${s} s` : ready.type === "port" ? `port ${ready.port} did not open in ${s} s` : `the text "${ready.text}" did not appear in its output in ${s} s`);

// ---------------------------------------------------------------- the keeper

async function ask(k, route, body = {}, timeout = 30_000) {
  const res = await fetch(`http://127.0.0.1:${k.port}${route}`, { method: "POST", headers: { "x-token": k.token }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  return res.json();
}

/** The keeper of this folder when it is there and answers, with what it holds: { port, token, steps }. */
export async function findKeeper(edir) {
  const k = readJson(path.join(edir, "keeper.json"), null);
  if (!k || !alive(k.pid, k.pstart)) return null;
  try {
    const r = await ask(k, "/state", {}, 3000);
    return r.ok ? { ...k, steps: r.steps } : null;
  } catch { return null; }
}

export async function ensureKeeper(edir) {
  let k = await findKeeper(edir);
  if (k) return k;
  fs.mkdirSync(edir, { recursive: true, mode: 0o700 });
  // On its own, so that it outlives this run. It gets no secrets: they come with each start, over this computer only.
  spawn(process.execPath, [KEEPER, edir], { detached: true, stdio: "ignore", env: { PATH: process.env.PATH, HOME: process.env.HOME, ...(process.env.TESTS_KEEPER_IDLE ? { TESTS_KEEPER_IDLE: process.env.TESTS_KEEPER_IDLE } : {}) } }).unref();
  for (let i = 0; i < 80; i++) {
    await sleep(100);
    if ((k = await findKeeper(edir))) return k;
  }
  throw new Error("The helper that keeps the services did not start.");
}

/** What was started here, from the keeper's file (no request): each with `live`, checked by number and start time. */
export function recorded(edir) {
  const s = readJson(path.join(edir, "state.json"), null);
  return (s?.steps ?? []).map((x) => ({ ...x, live: x.state !== "ended" && alive(x.pid, x.pstart) }));
}

/** Who the services live for: the app when it is known, else the terminal that called. */
export function ownerOf(dir, given = null) {
  if (given) return { pid: given, kind: "app" };
  const app = readJson(path.join(dir, "app.json"), null);
  if (app && alive(app.pid, app.pstart)) return { pid: app.pid, kind: "app" };
  return { pid: process.ppid, kind: "shell" };
}
/** The Tests tab's commands say which process the app is; it is kept so that a run from a terminal knows it too. */
export function noteApp(dir, pid) {
  const now = readJson(path.join(dir, "app.json"), null);
  if (now?.pid === pid && alive(now.pid, now.pstart)) return;
  const pstart = startOf(pid);
  if (pstart) try { writeJson(path.join(dir, "app.json"), { pid, pstart }); } catch { /* a convenience */ }
}

/** The last lines of a step's output (secrets are already dots in the file). */
/** How many of its last lines a step that did not start keeps in the result: enough to hold the error above a stack. */
export const FAILED_LINES = 30;
export function tailOf(edir, name, count = 8) {
  const file = path.join(edir, "logs", logName(name));
  try {
    const size = fs.statSync(file).size, from = Math.max(0, size - 64_000);
    const fd = fs.openSync(file, "r"), buf = Buffer.alloc(size - from);
    try { fs.readSync(fd, buf, 0, buf.length, from); } finally { fs.closeSync(fd); }
    const lines = buf.toString("utf8").split("\n");
    if (lines.at(-1) === "") lines.pop();
    return { ran: true, file, lines: lines.slice(-count) };
  } catch { return { ran: false, file, lines: [] }; }
}

const lastFile = (edir) => path.join(edir, "last.json");

// ---------------------------------------------------------------- starting

/** What the program gets: this run's environment (without Tests' own settings) and the step's env, secrets filled in. */
function childEnv(step, values) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("TESTS_")));
  for (const [k, v] of Object.entries(step.env)) {
    env[k] = v.replace(SECRET_REF, (_, n) => {
      if (!values.has(n)) throw new Error(`secret ${n} was not read`);
      return values.get(n);
    });
  }
  return env;
}

/**
 * Gets the environment ready: permission first, then a look at what already answers, then the rest one by one, each
 * until it is ready. Returns { ok, rows, permission, started }; `rows` has one { name, kind, state, seconds, message }
 * per step. Options: root, dir (startupDirOf), envName, env (the checked environment), kinds (Set of "api", "ui"),
 * only (one step's name), wait (seconds, instead of each step's), values (Map of secret values), owner, emit, ctl
 * (filled with `current` and `started`, read for `stopped`).
 */
export async function startUp({ root, dir, envName, env, kinds = new Set(["api", "ui"]), only = null, wait = null, values = new Map(), owner, emit = () => {}, ctl = {}, keep = false }) {
  const edir = envDirOf(dir, root, envName);
  const steps = env.start ?? [];
  const need = new Set(neededSteps(steps, kinds, only).map((s) => s.name));
  const rows = steps.map((s) => ({ name: s.name, kind: s.kind, state: need.has(s.name) ? "waiting" : "not_needed", seconds: null, message: null }));
  const started = ctl.started = [];
  const tell = () => emit({ event: "startup", steps: rows.map((r) => ({ ...r })) });
  const end = (ok, more = {}) => {
    for (const r of rows) { delete r.since; delete r.wait; }
    if (need.size && !more.permission) try { writeJson(lastFile(edir), { at: new Date().toISOString(), steps: rows.map((r, i) => ({ ...r, print: printOf(root, envName, steps[i]) })) }); } catch { /* shown as not started */ }
    tell();
    return { ok, rows, started, ...more };
  };
  if (!need.size) return end(true);

  const perm = permission(dir, root, envName, steps);
  const unasked = steps.filter((s) => need.has(s.name) && !perm.get(s.name).allowed).map((s) => s.name);
  if (unasked.length) {
    for (const r of rows) if (need.has(r.name)) r.state = unasked.includes(r.name) ? "not_allowed" : "off";
    return end(false, { permission: unasked });
  }

  const fail = (i, why, message, more = {}) => {
    Object.assign(rows[i], { state: "failed", why, message, ...more, lines: tailOf(edir, rows[i].name, FAILED_LINES).lines });
    for (const r of rows.slice(i + 1)) if (r.state === "waiting") r.state = "off";
  };
  let keeper = await findKeeper(edir);
  // What a killed keeper left can't be listened to any more: it is stopped (each process checked) and started again.
  if (!keeper && recorded(edir).some((x) => x.live)) await stopAll({ root, dir, envName });
  const mine = (s) => keeper?.steps.find((x) => x.name === s.name && x.state !== "ended" && x.print === printOf(root, envName, s)) ?? null;

  // A look first: what already answers is used as it is.
  await Promise.all(steps.map(async (s, i) => {
    if (!need.has(s.name) || s.kind !== "service") return;
    const own = mine(s);
    if (own?.state === "running") Object.assign(rows[i], { state: "running", seconds: tenth(own.readyMs ?? 0) });
    else if (!own && s.ready.type !== "text" && await isReady(s.ready)) Object.assign(rows[i], { state: "was_running", message: `${readyWords(s.ready)} answered` });
  }));
  tell();

  for (let i = 0; i < steps.length && !ctl.stopped; i++) {
    const s = steps[i], r = rows[i];
    if (r.state !== "waiting") continue;
    const cwd = path.join(real(root), s.in);
    if (leavesProject(root, s.in)) { fail(i, "folder", `the folder ${s.in} is outside the project`); break; }
    if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) { fail(i, "folder", `the folder ${s.in} is not there`); break; }
    const limit = (wait ?? s.wait) * 1000;
    if (keeper) keeper = await findKeeper(edir);
    const own = mine(s);
    if (s.kind === "service" && !own) {
      if (s.ready.type !== "text" && await isReady(s.ready)) { Object.assign(r, { state: "was_running", message: `${readyWords(s.ready)} answered` }); tell(); continue; }
      const port = localPort(s.ready);
      if (port && await portOpen(port)) {
        const program = programOn(port), at = new URL(s.ready.url).pathname;
        fail(i, "port", `port ${port} is used by ${program ? `a program called "${program}"` : "another program"}, which does not answer at ${at}. Tests leaves it alone`, { port, program });
        break;
      }
    }
    try {
      keeper ??= await ensureKeeper(edir);
      await ask(keeper, "/hello", { run: process.pid, owner });
      Object.assign(r, { state: "starting", since: own?.since ?? Date.now(), wait: limit / 1000 });
      ctl.current = s.name;
      tell();
      const begun = Date.now();
      const used = secretsOf([s]);
      const res = await ask(keeper, "/start", {
        run: process.pid, env: childEnv(s, values), hide: used.map((n) => values.get(n)),
        spec: { name: s.name, kind: s.kind, command: s.command, cwd, print: printOf(root, envName, s), text: s.ready?.type === "text" ? s.ready.text : null },
      });
      if (!res.ok) throw new Error(res.message ?? "the keeper refused");
      if (!res.already) started.push(s.name);
      let how = null, st = null;
      while (!how) {
        if (ctl.stopped) { how = "stopped"; break; }
        st = (await ask(keeper, "/state")).steps.find((x) => x.name === s.name) ?? null;
        if (!st || st.state === "ended") how = s.kind === "task" && st?.code === 0 && !st.stopped ? "ok" : "ended";
        else if (s.kind === "service" && (st.state === "running" || await isReady(s.ready, st))) how = "ok";
        else if (Date.now() - begun > limit) how = "late";
        else await sleep(150);
      }
      if (how === "ok" && s.kind === "service") {
        await ask(keeper, "/ready", { name: s.name });
        Object.assign(r, { state: "running", seconds: tenth(Date.now() - (st?.since ?? begun)) });
      } else if (how === "ok") Object.assign(r, { state: "finished", seconds: tenth(st.ended - st.since) });
      else if (how === "ended") {
        const took = tenth((st?.ended ?? Date.now()) - (st?.since ?? begun));
        fail(i, s.kind === "task" ? "task" : "ended", `ended after ${took} s ${st?.code == null ? (st?.signal ? `(${st.signal})` : "(stopped)") : `with code ${st.code}`}`, { code: st?.code ?? null, seconds: took });
      } else if (how === "late") {
        // Nothing half-started is left: what did not get ready in time is stopped.
        await ask(keeper, "/stop", { names: [s.name] });
        fail(i, "late", s.kind === "task" ? `did not end in ${limit / 1000} s` : lateWords(s.ready, limit / 1000), { seconds: limit / 1000 });
      }
    } catch (e) {
      fail(i, "keeper", String(e?.message ?? e));
    }
    ctl.current = null;
    if (r.state === "failed" || ctl.stopped) break;
    tell();
  }
  ctl.current = null;
  // A step failed: what this start had started is stopped too, unless the person chose to keep it (after_run: keep).
  if (!keep && started.length && rows.some((r) => r.state === "failed")) {
    const stopped = (await ask(keeper, "/stop", { names: started }).catch(() => ({}))).stopped ?? [];
    for (const r of rows) if (stopped.includes(r.name) && r.state === "running") Object.assign(r, { state: "off", message: "stopped, because a later step did not start" });
  }
  return end(rows.every((r) => !["failed", "starting", "waiting"].includes(r.state)) && !ctl.stopped);
}

/** On a signal: the step that is starting is stopped, and with `all` also what this run started before it. */
export async function abortStartup({ root, dir, envName, ctl, all = false }) {
  const names = [...new Set([ctl.current, ...(all ? ctl.started ?? [] : [])].filter(Boolean))];
  ctl.stopped = true;
  if (!names.length) return;
  const k = await findKeeper(envDirOf(dir, root, envName));
  if (k) await ask(k, "/stop", { names }).catch(() => {});
}

/** after_run: stop. What this run started (`names`) is stopped, unless another run is still using the keeper. */
export async function stopAfterRun({ root, dir, envName, names }) {
  const k = names.length ? await findKeeper(envDirOf(dir, root, envName)) : null;
  if (k) await ask(k, "/stop", { run: process.pid, unlessOthers: true, names }).catch(() => {});
}

/**
 * Stops what Tests started in this environment (`names`: only those). With no keeper there, what a killed keeper left
 * is stopped here, each process checked by its number and start time. Returns the names that were stopped.
 */
export async function stopAll({ root, dir, envName, names = null }) {
  const edir = envDirOf(dir, root, envName);
  const k = await findKeeper(edir);
  if (k) return (await ask(k, names ? "/stop" : "/quit", names ? { names } : {}, 60_000)).stopped ?? [];
  const file = path.join(edir, "state.json"), state = readJson(file, null), stopped = [];
  if (!state) return stopped;
  for (const s of state.steps ?? []) {
    if (names && !names.includes(s.name)) continue;
    if ((s.kind === "service" || s.state !== "ended") && await stopProcess(s)) stopped.push(s.name);
    Object.assign(s, { state: "ended", ended: s.ended ?? Date.now(), members: [], stopped: true });
  }
  writeJson(file, { ...state, keeper: null });
  return stopped;
}

// ---------------------------------------------------------------- what is shown

/**
 * The steps of an environment for the screen and the agents, each with its state and whether it is allowed. With
 * `look`, a service that Tests did not start is asked whether it answers, and so are the environment's own addresses;
 * without it nothing is sent anywhere.
 */
export async function listStartup({ root, dir, envName, env, look = true }) {
  const edir = envDirOf(dir, root, envName), steps = env.start ?? [];
  const perm = permission(dir, root, envName, steps), held = steps.length ? recorded(edir) : [], last = readJson(lastFile(edir), { steps: [] });
  const out = await Promise.all(steps.map(async (s) => {
    const print = printOf(root, envName, s), p = perm.get(s.name);
    const own = held.find((x) => x.name === s.name && x.print === print && x.live);
    const was = (last.steps ?? []).find((x) => x.name === s.name && x.print === print);
    let state = "off", seconds = null, message = null, since = null, more = {};
    if (own) { state = own.state; since = own.since; seconds = own.state === "running" ? tenth(own.readyMs ?? 0) : null; }
    else if (look && s.kind === "service" && s.ready.type !== "text" && await isReady(s.ready)) { state = "was_running"; message = `${readyWords(s.ready)} answered`; }
    else if (!p.allowed) state = "not_allowed";
    else if (was && (was.state === "failed" || was.state === "finished")) { state = was.state; seconds = was.seconds; message = was.message; more = { why: was.why, lines: was.lines, port: was.port, program: was.program, code: was.code }; }
    return { name: s.name, kind: s.kind, state, seconds, message, allowed: p.allowed, changed: p.was, command: s.command, in: s.in, ready: s.readyText, wait: s.wait, for: s.for, env: s.env, file: s.file, local: s.local, since, ...more };
  }));
  const addresses = [];
  for (const [name, url] of [["ui", env.ui], ["api", env.api], ...Object.entries(env.apis ?? {})]) if (url) addresses.push({ name, url, answers: look ? await answers(url) : null });
  const asking = out.filter((s) => !s.allowed).length;
  return {
    environment: envName, after_run: env.after_run ?? "keep", steps: out, addresses,
    line: out.length ? `${out.length} startup step${out.length === 1 ? "" : "s"} on ${envName}${asking ? `; ${asking} need${asking === 1 ? "s" : ""} your permission in Herdr: Tests, Startup` : ""}.` : null,
  };
}

const WORDS = { was_running: "was running", running: "running", starting: "starting", waiting: "waiting", not_needed: "not needed", not_allowed: "needs your permission", off: "not started" };
/** The lines of the steps as a terminal shows them: "Startup  Backend  ready in 2.4 s". */
export function startupLines(rows) {
  const width = Math.max(0, ...rows.map((r) => r.name.length));
  return rows.flatMap((r) => {
    const words = r.state === "failed" ? `did not start: ${r.message}` : r.state === "finished" ? `finished${r.seconds == null ? "" : ` in ${r.seconds} s`}`
      : r.state === "running" && r.seconds != null ? `ready in ${r.seconds} s` : r.state === "off" && r.message ? r.message : WORDS[r.state] ?? r.state;
    return [`Startup  ${r.name.padEnd(width)}  ${words}`, ...(r.state === "failed" ? (r.lines ?? []).map((l) => `    ${l}`) : [])];
  });
}
