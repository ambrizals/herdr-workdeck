// Runs the chosen cases of a project: the safety check first, then sign-ins, then each case in order (k6 for api, Playwright for ui).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { loadProject } from "./config.mjs";
import { choose, failedIn, order } from "./order.mjs";
import { createSecrets, notSet, SECRET_REF } from "./secrets.mjs";
import { askMessage, asksFor, readStore, storeDirOf, takeAllowance } from "./secrets-store.mjs";
import { needsByCase } from "./secrets-uses.mjs";
import { generate, newSeed } from "./data.mjs";
import { inspect } from "./playwright.mjs";
import { defaultDataDir, fileNameFor, gitFacts, latest, readRun, writeResult } from "./results.mjs";
import { k6Output, keepOutputs, playwrightOutput, whereOf } from "./output.mjs";
import { abortStartup, kindsOf, neededSteps, ownerOf, permissionLine, secretsOf, startUp, startupDirOf, startupLines, stopAfterRun } from "./startup.mjs";

const MARK = "@@TESTS-CASE@@";
const LIMIT = 4_000_000;
const EXIT = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
const ID_CHARS = "A-Za-z0-9_.-";
/** The children running now: a signal stops them before the run's folder is deleted. */
const live = new Set();

/** The hosts of an environment's addresses (ui, api and apis), in lower case, without a trailing dot. */
export function hostsOf(env) {
  return [env.ui, env.api, ...Object.values(env.apis ?? {})].filter(Boolean).map((a) => new URL(a).hostname.toLowerCase().replace(/\.$/, ""));
}

/** Why nothing may run in this environment, or null. Checked before the first request. */
export function safety(environments, name) {
  const env = environments[name];
  if (!env) return `unknown environment ${name}`;
  if (env.run === "never") return `${name} is marked run: never`;
  const mine = hostsOf(env);
  for (const [other, o] of Object.entries(environments)) {
    if (other === name || o.run !== "never") continue;
    const shared = hostsOf(o).filter((h) => mine.includes(h));
    if (shared.length) return `${name} uses the host ${shared.join(", ")}, which is also used by ${other} (marked run: never)`;
  }
  return null;
}

/** A regular expression source that matches one case id as a whole: not ORD-1 inside ORD-10, and the dot is a dot. */
export function idPattern(id) {
  return `(?<![${ID_CHARS}])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![${ID_CHARS}])`;
}

const dig = (obj, dotted) => dotted.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);
const lastLine = (text) => String(text ?? "").trim().split("\n").pop() ?? "";
/** Text without terminal colour codes (Playwright puts them in its error messages). */
export const plain = (text) => String(text ?? "").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
/** The checks a ui case recorded (tests/lib/ui.js writes checks.json into the evidence folder), or null when there is none. */
export function readChecks(dir) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, "checks.json"), "utf8"));
    return Array.isArray(list) ? list.map((x) => ({ name: String(x.name), expected: x.expected, actual: x.actual, ok: x.ok === true })) : null;
  } catch { return null; }
}
/** The evidence of a failed ui case: the page address, failed API requests, console errors and the screenshot's file, or null. */
export function readEvidence(dir) {
  let info = null;
  try { info = JSON.parse(fs.readFileSync(path.join(dir, "evidence.json"), "utf8")); } catch { /* no page info */ }
  const shot = path.join(dir, "screenshot.png");
  if (!info && !fs.existsSync(shot)) return null;
  return {
    page: info?.page ?? null,
    failed_requests: Array.isArray(info?.failed_requests) ? info.failed_requests : [],
    console_errors: Array.isArray(info?.console_errors) ? info.console_errors.map((x) => plain(x)) : [],
    screenshot: null,
    source: fs.existsSync(shot) ? shot : null,
  };
}
/** Kills a child's whole process group (the child leads it); falls back to the child itself. */
export function killGroup(child, signal = "SIGKILL") {
  try { process.kill(-child.pid, signal); } catch {
    try { child.kill(signal); } catch { /* already gone */ }
  }
}
const canRun = (program) => spawnSync(program, ["version"], { stdio: "ignore" }).status === 0;

/** A child process that a signal can stop. */
function start(program, args, options) {
  // Its own process group: a stop kills k6 or Playwright and everything they started (the browser, for one).
  const child = spawn(program, args, { ...options, detached: true });
  live.add(child);
  child.on("close", () => live.delete(child));
  child.on("error", () => live.delete(child));
  return child;
}

/** The value of a cookie from the Set-Cookie headers of an answer, or undefined. */
function cookieOf(res, name) {
  for (const line of res.headers.getSetCookie?.() ?? []) {
    const first = line.split(";")[0], i = first.indexOf("=");
    if (i > 0 && first.slice(0, i).trim() === name) return first.slice(i + 1).trim();
  }
  return undefined;
}

/**
 * The script's result from the console file of k6. k6 writes each console line as logfmt (msg="..." with Go escapes), so the
 * message is unescaped first. Returns null when there is no result line, undefined when it cannot be read.
 */
export function resultOf(text) {
  let found = null;
  for (const l of String(text).split("\n")) {
    let body = l;
    const m = /msg="((?:[^"\\]|\\.)*)"/.exec(l);
    if (m) { try { body = JSON.parse(`"${m[1]}"`); } catch { body = l; } }
    const i = body.indexOf(MARK);
    if (i >= 0) found = body.slice(i + MARK.length);
  }
  if (found === null) return null;
  try { return JSON.parse(found); } catch { return undefined; }
}

/** Walks a Playwright JSON report and gives every spec. */
function specsOf(suite, out = []) {
  for (const s of suite.specs ?? []) out.push(s);
  for (const child of suite.suites ?? []) specsOf(child, out);
  return out;
}

/** The seed of every place in earlier results (a place is a case, or a case's dependent or row, such as "ORD-004>ORD-001"). */
function collectSeeds(list, map = new Map()) {
  for (const r of list ?? []) {
    if (r.place && r.seed && !map.has(r.place)) map.set(r.place, r.seed);
    collectSeeds(r.needs, map);
    collectSeeds(r.rows, map);
  }
  return map;
}

const STATUS_RANK = { passed: 0, failed: 1, error: 2 };

/**
 * Runs the project's cases. Returns { code, lines, result, file }: code 0 when all passed, 1 when something failed,
 * blocked or errored, 2 when nothing could run. Every line and the result are free of secret values.
 * Options: root, env, ids, feature, failed, skipMissing, storeDir, sameValues, dataDir, here, keychain, k6, timeout, owner (a process id: when
 * that process is gone the run stops as for SIGTERM), noStart (the environment's startup steps are left out), startupDir.
 */
export async function run(opts = {}) {
  const root = path.resolve(opts.root ?? process.cwd());
  const here = opts.here;
  let secrets = createSecrets({ root, keychain: opts.keychain });
  const lines = [];
  const out = (s = "") => lines.push(s);
  const finish = (code, extra = [], result = null, file = null) => {
    for (const l of extra) out(l);
    return { code, lines: lines.map((l) => secrets.hide(l)), result: result ? secrets.hideResult(result) : null, file };
  };

  const loaded = loadProject(root);
  if (loaded.problems.length) {
    return finish(2, [`The test files have ${loaded.problems.length} problem(s); nothing ran:`, ...loaded.problems.map((p) => `  ${p.file}: ${p.message}`)]);
  }
  const envs = loaded.config.environments, signs = loaded.config.sign_ins;
  const envName = opts.env ?? (envs.local ? "local" : null);
  if (!envName) return finish(2, [`Choose an environment with --env. Known: ${Object.keys(envs).join(", ")}.`]);
  if (!envs[envName]) return finish(2, [`Unknown environment ${envName}. Known: ${Object.keys(envs).join(", ")}.`]);
  const blocked = safety(envs, envName);
  if (blocked) return finish(2, [`Not run: ${blocked}, so no request was made.`]);
  const env = envs[envName];

  const dataDir = opts.dataDir ?? defaultDataDir(here ?? path.dirname(fileURLToPath(import.meta.url)), root);
  let failed;
  if (opts.failed) {
    const last = latest(dataDir);
    if (!last) return finish(2, ["No earlier run to take the failed cases from."]);
    failed = failedIn(readRun(dataDir, last).result);
    if (!failed.length) return finish(0, ["Nothing failed in the last run."]);
  }
  const pick = choose(loaded.cases, { ids: opts.ids ?? [], feature: opts.feature, failed });
  if (pick.error) return finish(2, [pick.error]);
  if (!pick.ids.length) return finish(2, ["No cases selected."]);
  const plan = order(loaded.cases, pick.ids);
  const byId = new Map(loaded.cases.map((c) => [c.id, c]));
  const emit = (e) => { if (opts.onEvent) opts.onEvent(e); };
  emit({ event: "start", total: plan.length, order: plan });

  const k6 = opts.k6 ?? process.env.TESTS_K6 ?? "k6";
  // The project's own Playwright, else one installed for the whole computer (looked for only when a UI case runs).
  const pw = plan.some((id) => byId.get(id).type === "ui") ? inspect(root, { cache: here ? path.join(here, "../../data/workdeck-tests/npm-root.json") : undefined, ...opts.playwright }) : null;
  if (plan.some((id) => byId.get(id).type === "api") && !canRun(k6)) {
    return finish(2, [`k6 is not installed (tried "${k6}"). Install it, or set TESTS_K6 to its path. Nothing ran.`]);
  }

  let previous = new Map(), sameFrom = null;
  if (opts.sameValues) {
    try {
      const r = readRun(dataDir, opts.sameValues);
      sameFrom = path.basename(r.file);
      previous = collectSeeds(r.result.cases);
    } catch (e) { return finish(2, [e.message]); }
  }

  // The secrets: read now, so a missing one stops the run before the first request.
  secrets = createSecrets({ root, keychain: opts.keychain, environment: envName });
  const needs = needsByCase(loaded);
  // The startup steps this run needs (none when the environment has no `start:`, or with --no-start), and their secrets.
  const startDir = opts.startupDir ?? startupDirOf(here ?? path.dirname(fileURLToPath(import.meta.url)));
  const boot = !opts.noStart && (env.start ?? []).length ? { kinds: kindsOf(loaded.cases, signs, plan), ctl: {}, began: false } : null;
  const bootNames = boot ? secretsOf(neededSteps(env.start, boot.kinds)) : [];
  const names = new Set([...plan.flatMap((id) => [...(needs.get(id)?.names ?? [])]), ...bootNames]);
  // An environment can ask the person first: then only a run that they allowed on the screen goes on.
  const store = opts.storeDir ?? storeDirOf(here ?? path.dirname(fileURLToPath(import.meta.url)));
  if (names.size && asksFor(readStore(store, root).ask, envName) && !takeAllowance(store, root, envName)) return finish(2, [askMessage(envName), "Nothing ran."]);
  const values = new Map(), missing = [];
  for (const n of names) {
    try { values.set(n, await secrets.read(n)); } catch { missing.push(n); }
  }
  const forStart = missing.filter((n) => bootNames.includes(n));
  if (forStart.length) return finish(2, [...forStart.map(notSet), `Startup needs ${forStart.length === 1 ? "it" : "them"}. Or set the environment variable ${forStart.join(", ")}.`, "Nothing ran."]);
  if (missing.length && !opts.skipMissing) return finish(2, [...missing.map(notSet), `Or set the environment variable ${missing.join(", ")}.`, "Nothing ran."]);
  const lacking = (id) => missing.filter((n) => needs.get(id)?.names.has(n));
  const fill = (text) => String(text).replace(SECRET_REF, (_, n) => {
    if (!values.has(n)) throw new Error(`secret ${n} was not read`);
    return values.get(n);
  });
  const fillDeep = (v) => (typeof v === "string" ? fill(v)
    : Array.isArray(v) ? v.map(fillDeep)
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillDeep(x)])) : v);

  // The run's private folder: storage states and k6 consoles, with tokens in them. Deleted at the end, and on a signal.
  const privateDir = fs.mkdtempSync(path.join(os.tmpdir(), "tests-run-"));
  fs.chmodSync(privateDir, 0o700);
  const cleanup = () => {
    for (const c of live) killGroup(c);
    live.clear();
    fs.rmSync(privateDir, { recursive: true, force: true });
  };
  const onSignal = (sig) => {
    cleanup();
    const leave = () => process.exit(EXIT[sig]);
    // A step that is starting is not left half-started; with after_run: stop, what this run started goes too.
    const all = env.after_run === "stop";
    if (!boot || (!boot.ctl.current && !(all && boot.ctl.started?.length))) return leave();
    setTimeout(leave, 8000);
    abortStartup({ root, dir: startDir, envName, ctl: boot.ctl, all }).then(leave, leave);
  };
  const signals = Object.keys(EXIT).map((sig) => [sig, () => onSignal(sig)]);
  for (const [sig, fn] of signals) process.on(sig, fn);
  const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === "ESRCH"; } };
  const watch = opts.owner ? setInterval(() => { if (gone(opts.owner)) onSignal("SIGTERM"); }, 500) : null;
  watch?.unref();

  try {
    const started = new Date(), t0 = Date.now();
    const done = new Map(), results = [], saved = new Map(), copies = [], outputs = [];
    const uiCaseIds = new Set(Object.values(signs).map((s) => s.ui_case).filter(Boolean));
    const storagePaths = new Map();
    let counter = 0;
    /** The storage state file of a ui case that some sign-in uses: every run of that case writes it. */
    const storagePath = (id) => {
      if (!storagePaths.has(id)) storagePaths.set(id, path.join(privateDir, `storage-${++counter}.json`));
      return storagePaths.get(id);
    };
    const base = (c) => ({ id: c.id, title: c.title, feature: c.feature, type: c.type });
    const address = { ui: env.ui ?? null, api: env.api ?? null, apis: env.apis ?? {} };

    /** The request of a sign-in (when it has one), and the headers it sends with the values it takes. */
    async function signIn(name) {
      const s = signs[name];
      const takes = {};
      if (s.request) {
        const [method, p] = s.request.split(" ");
        if (!env.api) throw new Error(`environment ${envName} has no api address for sign-in ${name}`);
        const url = env.api.replace(/\/$/, "") + p;
        const body = s.body === undefined ? undefined : JSON.stringify(fillDeep(s.body));
        const headers = { Accept: "application/json" };
        if (body !== undefined) headers["Content-Type"] = "application/json";
        let res, text;
        try {
          res = await fetch(url, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(20_000) });
          text = await res.text();
        } catch (e) { throw new Error(`sign-in ${name}: could not reach ${new URL(url).origin} (${e.cause?.code ?? e.name})`); }
        if (!res.ok) throw new Error(`sign-in ${name} answered HTTP ${res.status}`);
        let json = null;
        try { json = JSON.parse(text); } catch { /* not JSON: only header and cookie takes work */ }
        for (const [n, from] of Object.entries(s.take)) {
          const v = from.startsWith("header.") ? res.headers.get(from.slice(7))
            : from.startsWith("cookie.") ? cookieOf(res, from.slice(7))
              : dig(json, from.slice(5));
          if (v === undefined || v === null || v === "") throw new Error(`sign-in ${name} did not answer with ${from}`);
          secrets.remember(String(v));
          takes[n] = String(v);
        }
      }
      return { headers: sendOf(s, takes) };
    }
    /** The headers a sign-in sends, with the values it took. */
    const sendOf = (s, takes) => Object.fromEntries(Object.entries(s.send ?? {}).map(([h, t]) => [h, fill(String(t).replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (m, n) => takes[n] ?? m))]));
    const cached = (map, key, make) => {
      if (!map.has(key)) map.set(key, make().then((v) => ({ ok: true, v }), (e) => ({ ok: false, message: e.message, blocked: e.blocked ?? null })));
      return map.get(key);
    };

    /**
     * One sign-in for a run. A sign-in with a request and a login page case would sign in twice in a run that has
     * both kinds of case, once for each, and an app that keeps one session per user then ends the first. So when the
     * page login runs in this run anyway, and the sign-in takes only cookies, the saved API cases use the cookies of
     * that one login and no request is sent. A fresh login is as it always was.
     */
    // A login page case that itself needs an API case of its own sign-in cannot be what that case waits for.
    const waitsForItself = (name, start) => {
      const seen = new Set(), todo = [start];
      while (todo.length) {
        const c = byId.get(todo.pop());
        if (!c || seen.has(c.id)) continue;
        seen.add(c.id);
        if (c.id !== start && c.type === "api" && c.signed_in_as === name && c.login !== "fresh") return true;
        for (const n of c.needs ?? []) todo.push(typeof n === "string" ? n : n.case);
      }
      return false;
    };
    const savedAs = (name, type) => plan.some((id) => { const c = byId.get(id); return c.type === type && c.signed_in_as === name && c.login !== "fresh"; });
    const shared = new Set(Object.entries(signs).filter(([name, s]) => s.request && s.ui_case && byId.get(s.ui_case)?.type === "ui"
      && Object.keys(s.take).length > 0 && Object.values(s.take).every((from) => from.startsWith("cookie."))
      && (plan.includes(s.ui_case) || savedAs(name, "ui")) && savedAs(name, "api") && !waitsForItself(name, s.ui_case)).map(([name]) => name));

    // A case with a fresh login of a shared sign-in signs in by itself, which in an app with one session per user
    // ends the shared one. It runs after the cases that share the login, unless one of those needs it.
    const needed = (id, seen = new Set()) => {
      for (const n of byId.get(id)?.needs ?? []) { const k = typeof n === "string" ? n : n.case; if (!seen.has(k)) { seen.add(k); needed(k, seen); } }
      return seen;
    };
    const late = new Set(plan.filter((id) => { const c = byId.get(id); return c.signed_in_as && c.login === "fresh" && shared.has(c.signed_in_as); }));
    for (let changed = true; changed;) {
      changed = false;
      for (const id of plan) if (!late.has(id)) for (const k of needed(id)) if (late.delete(k)) changed = true;
    }
    const inOrder = [...plan.filter((id) => !late.has(id)), ...plan.filter((id) => late.has(id))];

    /** The headers of a shared sign-in, from the cookies its login page case left. */
    async function fromPage(name) {
      const s = signs[name], st = await storageOf(name, false);
      if (st.failed) throw Object.assign(new Error(st.message), { blocked: st.failed });
      const cookies = JSON.parse(fs.readFileSync(st.path, "utf8")).cookies ?? [], takes = {};
      for (const [n, from] of Object.entries(s.take)) {
        const v = cookies.find((c) => c.name === from.slice(7))?.value;
        if (v === undefined || v === null || v === "") throw new Error(`sign-in ${name}: ${s.ui_case} logged in, but left no cookie called ${from.slice(7)}`);
        secrets.remember(String(v));
        takes[n] = String(v);
      }
      return { headers: sendOf(s, takes) };
    }

    /** The headers of a sign-in for an api case: saved once per run, or fresh. */
    async function headersOf(c) {
      if (!c.signed_in_as) return {};
      const res = c.login === "fresh"
        ? await signIn(c.signed_in_as).then((v) => ({ ok: true, v }), (e) => ({ ok: false, message: e.message }))
        : await cached(saved, c.signed_in_as, () => (shared.has(c.signed_in_as) ? fromPage(c.signed_in_as) : signIn(c.signed_in_as)));
      if (!res.ok) throw Object.assign(new Error(res.message), { blocked: res.blocked ?? null });
      return res.v;
    }

    /** The storage state of a UI sign-in: its ui_case runs once per run (saved) or for each case (fresh). */
    async function storageOf(name, fresh) {
      const uc = byId.get(signs[name].ui_case);
      let r, file;
      if (fresh) {
        file = path.join(privateDir, `storage-${++counter}.json`);
        r = await attempt(uc, { storageOut: file }, uc.id);
      } else {
        r = done.get(uc.id) ?? await runStore(uc.id);
        file = storagePath(uc.id);
      }
      if (r.status !== "passed") return { failed: r.status === "blocked" ? r.cause : uc.id, message: `sign-in ${name} needs ${uc.id}, which did not pass` };
      if (!fs.existsSync(file)) return { failed: uc.id, message: `${uc.id} did not save a storage state` };
      let state;
      try { state = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { failed: uc.id, message: `${uc.id} saved a storage state that cannot be read` }; }
      secrets.rememberStorage(state);
      return { path: file };
    }

    function runK6(c, data, me, given) {
      return new Promise((resolve) => {
        const dir = fs.mkdtempSync(path.join(privateDir, "k6-"));
        const consoleFile = path.join(dir, "console.txt");
        const childEnv = {
          PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG, TMPDIR: privateDir,
          // k6 sends usage reports and fetches extensions by itself unless told not to.
          K6_NO_USAGE_REPORT: "true", K6_AUTO_EXTENSION_RESOLUTION: "false",
          TEST_API: env.api ?? "", TEST_APIS: JSON.stringify(env.apis ?? {}), TEST_UI: env.ui ?? "",
          TEST_CASE_ID: c.id, TEST_DATA: JSON.stringify(data), TEST_ME: JSON.stringify(me), TEST_GIVEN: JSON.stringify(given),
        };
        const child = start(k6, ["run", "--quiet", "--console-output", consoleFile, path.join(root, c.script)], { cwd: root, env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
        let err = "", timedOut = false;
        child.stdout.on("data", (d) => { if (err.length < LIMIT) err += d; });
        child.stderr.on("data", (d) => { if (err.length < LIMIT) err += d; });
        const limit = opts.timeout ?? 180_000;
        const timer = setTimeout(() => { timedOut = true; killGroup(child); }, limit);
        child.on("error", (e) => { clearTimeout(timer); resolve({ status: "error", started: false, message: `could not start k6: ${e.message}` }); });
        child.on("close", (code) => {
          clearTimeout(timer);
          let text = "";
          try { text = fs.readFileSync(consoleFile, "utf8"); } catch { /* no console output */ }
          const rec = resultOf(text);
          // Everything k6 said goes with the result: the whole output is kept beside the run.
          const said = (r) => {
            const bad = (r.checks ?? []).findIndex((x) => !x.ok);
            const where = whereOf(bad >= 0 ? rec?.at?.[bad] : r.status === "passed" ? null : rec?.stack ?? err, root);
            return { ...r, where, output: k6Output({ root, id: c.id, script: c.script, consoleText: text, printed: err, code, checks: r.checks, error: rec?.error ?? null, stack: rec?.stack ?? null, note: timedOut ? `Tests stopped k6 after ${Math.round(limit / 1000)} s` : null }) };
          };
          const resolveAll = resolve;
          resolve = (r) => resolveAll(said(r));
          if (rec === null && timedOut) return resolve({ status: "error", started: true, message: `k6 was stopped after ${Math.round(limit / 1000)} s` });
          if (rec === null) return resolve({ status: "error", started: true, message: `the script did not finish (k6 exit ${code}): ${lastLine(err)}` });
          if (rec === undefined) return resolve({ status: "error", started: true, message: "the script's results could not be read" });
          const checks = rec.checks ?? [];
          const base = { started: true, checks, given: rec.given ?? {} };
          if (rec.error) return resolve({ ...base, status: "error", message: `the script failed: ${rec.error}` });
          if (!checks.length) return resolve({ ...base, status: "error", message: "the case made no checks" });
          if (checks.some((x) => !x.ok)) return resolve({ ...base, status: "failed" });
          if (code !== 0) return resolve({ ...base, status: "error", message: `k6 exited with code ${code} after the checks passed: ${lastLine(err)}` });
          resolve({ ...base, status: "passed" });
        });
      });
    }

    function runPlaywright(c, data, storage, storageOut, evidence) {
      return new Promise((resolve) => {
        if (!pw.run || (!pw.run.bin && !pw.run.cli)) return resolve({ status: "error", started: false, message: `${pw.why ?? "Playwright is not installed in this project."} Add it with: ${pw.add[pw.manager.name].command}. Nothing was installed.` });
        const childEnv = {
          PATH: process.env.PATH, HOME: process.env.HOME, LANG: process.env.LANG, TMPDIR: privateDir,
          TEST_UI: env.ui ?? "", TEST_API: env.api ?? "", TEST_APIS: JSON.stringify(env.apis ?? {}),
          TEST_CASE_ID: c.id, TEST_DATA: JSON.stringify(data), TEST_EVIDENCE_DIR: evidence,
        };
        if (process.env.PLAYWRIGHT_BROWSERS_PATH) childEnv.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH;
        // Only for this program: the packages installed for the whole computer.
        if (pw.run.nodePath) childEnv.NODE_PATH = pw.run.nodePath;
        if (storage) childEnv.TEST_STORAGE_STATE = storage;
        if (storageOut) childEnv.TEST_STORAGE_STATE_OUT = storageOut;
        // Playwright's own output (traces, reports) goes into the run's private folder, never into the project.
        const outDir = path.join(privateDir, `pw-out-${++counter}`);
        const [program, first] = pw.run.bin ? [pw.run.bin, []] : [process.execPath, [pw.run.cli]];
        const child = start(program, [...first, "test", "--grep", idPattern(c.id), "--reporter=json", `--output=${outDir}`], { cwd: root, env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
        let text = "", err = "", timedOut = false;
        child.stdout.on("data", (d) => { if (text.length < LIMIT) text += d; });
        child.stderr.on("data", (d) => { if (err.length < LIMIT) err += d; });
        const limit = opts.timeout ?? 180_000;
        const timer = setTimeout(() => { timedOut = true; killGroup(child); }, limit);
        child.on("error", (e) => { clearTimeout(timer); resolve({ status: "error", started: false, message: `could not start Playwright: ${e.message}` }); });
        child.on("close", (code) => {
          clearTimeout(timer);
          // What Playwright said, for the output that is kept (execute adds the evidence to it).
          const told = { err, code, raw: null, runs: [], errors: [], note: null };
          const resolveAll = resolve;
          resolve = (r) => resolveAll({ ...r, told });
          if (timedOut) { told.raw = text; told.note = `Tests stopped Playwright after ${Math.round(limit / 1000)} s`; return resolve({ status: "error", started: true, message: `Playwright was stopped after ${Math.round(limit / 1000)} s` }); }
          let report;
          try { report = JSON.parse(text); } catch { told.raw = text; return resolve({ status: "error", started: true, message: `Playwright did not print a report: ${plain(err).trim().slice(0, 400)}` }); }
          told.errors = report.errors ?? [];
          const whole = new RegExp(idPattern(c.id));
          const specs = (report.suites ?? []).flatMap((s) => specsOf(s)).filter((s) => whole.test(String(s.title)));
          if (!specs.length) {
            const why = (report.errors ?? []).map((e) => plain(e.message)).join(" ");
            return resolve({ status: "error", started: true, message: `no Playwright test title contains ${c.id}${why ? `: ${why}` : ""}` });
          }
          const runs = specs.flatMap((s) => (s.tests ?? []).map((t) => ({ title: s.title, t })));
          told.runs = runs;
          if (!runs.length) return resolve({ status: "error", started: true, message: `the Playwright test ${c.id} has no runs` });
          const errors = runs.flatMap(({ t }) => (t.results ?? []).map((x) => x.error?.message)).filter(Boolean).map((m) => plain(m).trim());
          if (errors.some((m) => /Executable doesn't exist|playwright install/i.test(m))) {
            return resolve({ status: "error", started: true, message: `the Chromium browser for Playwright is not installed: run ${pw.download?.command ?? (pw.state === "global" ? `node ${pw.run.cli} install chromium` : "npx playwright install chromium")} in the project (nothing was installed by the tests)` });
          }
          const recorded = readChecks(evidence);
          const allOk = runs.every(({ t }) => t.status === "expected");
          let checks;
          if (recorded) checks = recorded.map((x) => ({ step: null, name: x.name, expected: x.expected, actual: x.actual, ok: x.ok, message: null }));
          else {
            checks = runs.map(({ title, t }) => {
              const last = (t.results ?? []).at(-1), ok = t.status === "expected";
              return { step: null, name: title, expected: "passed", actual: ok ? "passed" : (last?.status ?? t.status), ok, message: ok ? null : plain(last?.error?.message).trim() || null };
            });
          }
          if (allOk && !checks.length) return resolve({ status: "error", started: true, checks, message: "the case made no checks" });
          if (allOk && checks.some((x) => !x.ok)) return resolve({ status: "failed", started: true, checks, message: null });
          resolve({ started: true, checks, given: {}, status: allOk ? "passed" : "failed", message: allOk ? null : (errors[0] ?? null) });
        });
      });
    }

    /** One execution of a case: its values (for a row, the row's values too), its sign-in, and the program. */
    async function execute(c, { place, rowValues, given, storageOut }) {
      const t = Date.now();
      const seed = previous.get(place) ?? newSeed();
      const make = (r) => ({ ...base(c), place, seed, data: {}, at: new Date(t).toISOString(), duration_ms: Date.now() - t, checks: [], given: {}, cause: null, message: null, started: false, signed_in: null, ...r });
      let vals;
      try { vals = fillDeep(generate({ ...c.data, ...(rowValues ?? {}) }, seed)); } catch (e) { return make({ status: "error", message: e.message }); }
      const all = { ...vals, ...given };
      let me = {}, storage = null, signed = null;
      try {
        if (c.signed_in_as && c.type === "api") {
          me = await headersOf(c);
          signed = { as: c.signed_in_as, login: c.login, via: c.login !== "fresh" && shared.has(c.signed_in_as) ? signs[c.signed_in_as].ui_case : signs[c.signed_in_as].request ? "request" : "headers" };
        }
        if (c.signed_in_as && c.type === "ui") {
          const st = await storageOf(c.signed_in_as, c.login === "fresh");
          if (st.failed) return make({ status: "blocked", cause: st.failed, message: st.message, data: all });
          storage = st.path;
          signed = { as: c.signed_in_as, login: c.login, via: signs[c.signed_in_as].ui_case };
        }
      } catch (e) {
        // The one login of the run did not pass: this case was not run, and says which case caused it.
        if (e.blocked) return make({ status: "blocked", cause: e.blocked, message: e.message, data: all });
        return make({ status: "error", message: e.message, data: all });
      }
      if (c.type === "api" && !env.api) return make({ status: "error", data: all, message: `environment ${envName} has no api address` });
      if (c.type === "ui" && !env.ui) return make({ status: "error", data: all, message: `environment ${envName} has no ui address` });
      const evidenceDir = path.join(privateDir, `evidence-${++counter}`);
      fs.mkdirSync(evidenceDir, { mode: 0o700 });
      const { told, output: said, ...r } = c.type === "api" ? await runK6(c, all, me, given) : await runPlaywright(c, all, storage, storageOut, evidenceDir);
      let evidence = null;
      if (c.type === "ui" && r.status !== "passed") {
        evidence = readEvidence(evidenceDir);
        if (evidence?.source) copies.push({ obj: evidence, src: evidence.source, name: `${place.replace(/[^A-Za-z0-9_.-]/g, "_")}.png` });
        if (evidence) delete evidence.source;
      }
      // The whole output of this execution: written beside the run at the end, when every secret is known.
      const text = said ?? (told ? playwrightOutput({ id: c.id, ...told, checks: r.checks, evidence, root }) : null);
      let output = null, where = r.where ?? null;
      if (text !== null) { output = {}; outputs.push({ obj: output, place, text }); }
      if (told && r.status !== "passed") {
        const errors = told.runs.flatMap(({ t: x }) => (x.results ?? []).flatMap((y) => (y.errors?.length ? y.errors : y.error ? [y.error] : [])));
        where = errors.map((e) => whereOf(`${e.stack ?? ""}\n${e.location ? `${e.location.file}:${e.location.line}:${e.location.column ?? 0}` : ""}`, root)).find(Boolean) ?? null;
      }
      return make({ ...r, data: all, signed_in: signed, evidence, where, output, message: r.message ?? (r.checks ?? []).find((x) => !x.ok)?.message ?? null });
    }

    /** One case with its needs: blocked when a needed case did not pass; else run once, or once per row. */
    async function attempt(c, extra, place) {
      const t = Date.now(), needs = [], given = {};
      const blockedWith = (r) => ({ ...base(c), place, seed: null, data: {}, needs, duration_ms: Date.now() - t, checks: [], given: {}, message: null, started: false, signed_in: null, ...r });
      for (const n of c.needs) {
        const target = byId.get(n.case);
        const r = n.run === "every" ? await attempt(target, {}, `${place}>${n.case}`) : await runStore(n.case);
        needs.push({ ...r, case: n.case, run: n.run });
        if (r.status !== "passed") {
          const why = r.status === "blocked" ? "was blocked" : r.status === "failed" ? "failed" : "errored";
          return blockedWith({ status: "blocked", cause: r.status === "blocked" ? r.cause : n.case, message: `needs ${n.case}, which ${why}` });
        }
        if (n.take) {
          if (!(n.take in r.given)) return blockedWith({ status: "error", message: `${n.case} did not give ${n.take}` });
          given[n.take] = r.given[n.take];
        }
      }
      const storageOut = extra.storageOut ?? (c.type === "ui" && uiCaseIds.has(c.id) ? storagePath(c.id) : undefined);
      if (!c.rows) return { ...(await execute(c, { place, rowValues: null, given, storageOut })), needs };
      const rows = [];
      for (let i = 0; i < c.rows.length; i++) {
        rows.push({ row: i + 1, ...(await execute(c, { place: `${place}#row${i + 1}`, rowValues: c.rows[i], given, storageOut })) });
      }
      const bad = rows.filter((x) => x.status !== "passed");
      // One output for the case: its rows one after the other.
      const whole = {};
      if (rows.some((x) => x.output)) outputs.push({ obj: whole, place, join: rows.filter((x) => x.output).map((x) => ({ head: `row ${x.row}: ${x.status}`, from: x.output })) });
      return {
        output: rows.some((x) => x.output) ? whole : null, where: bad.find((x) => x.where)?.where ?? null, at: new Date(t).toISOString(),
        ...base(c), place, seed: null, data: null, needs, duration_ms: Date.now() - t, given: {}, cause: null, signed_in: null,
        status: bad.length === 0 ? "passed" : bad.reduce((w, x) => (STATUS_RANK[x.status] > STATUS_RANK[w] ? x.status : w), "failed"),
        started: rows.some((x) => x.started),
        checks: rows.flatMap((x) => x.checks.map((k) => ({ ...k, row: x.row }))),
        message: bad.length ? bad.map((x) => `row ${x.row}: ${x.message ?? x.status}`).join("; ") : null,
        rows,
      };
    }

    /** A case that cannot run for lack of a value (with --skip-missing): blocked, and nothing is sent for it. */
    function without(c, names) {
      const why = needs.get(c.id).why.get(names[0]);
      return { ...base(c), place: c.id, seed: null, data: {}, needs: [], duration_ms: 0, checks: [], given: {}, cause: null, started: false, signed_in: null,
        status: "blocked", missing: names, message: `Not run: ${names.join(", ")} ${names.length === 1 ? "is" : "are"} not set, and ${why}. No request was sent.` };
    }

    /** A case that the plan asks for, once: kept for the cases that need it. */
    async function runStore(id) {
      if (done.has(id)) return done.get(id);
      const lack = lacking(id);
      if (lack.length) {
        const r = without(byId.get(id), lack);
        emit({ event: "case", id, state: r.status, ms: 0 });
        done.set(id, r);
        results.push({ ...r, steps: byId.get(id).steps });
        return r;
      }
      emit({ event: "case", id, state: "running", ms: 0 });
      const r = await attempt(byId.get(id), {}, id);
      emit({ event: "case", id, state: r.status, ms: r.duration_ms });
      done.set(id, r);
      // The steps as they were when the case ran: an old run can be read after the case changed or went away.
      results.push({ ...r, steps: byId.get(id).steps });
      return r;
    }

    // Startup: permission, a look at what already answers, then the rest one by one. Only then sign-ins and cases.
    let startup = null;
    if (boot) {
      boot.began = true;
      const up = await startUp({ root, dir: startDir, envName, env, kinds: boot.kinds, values, owner: ownerOf(startDir, opts.owner), emit: (e) => emit(secrets.hideData(e)), ctl: boot.ctl, keep: env.after_run === "keep" });
      if (boot.ctl.stopped) await new Promise(() => {}); // a signal came: its handler ends the run
      if (up.permission) return { ...finish(2, [permissionLine(up.permission)]), permission: up.permission };
      startup = secrets.hideData({ steps: up.rows });
      for (const l of startupLines(up.rows)) out(l);
      if (!up.ok) {
        // No case ran: none counts as failed, and the earlier results stay as they are.
        const bad = startup.steps.find((r) => r.state === "failed");
        const git = gitFacts(root);
        const result = {
          project: path.basename(root), environment: envName, addresses: address,
          commit: git.commit, branch: git.branch, uncommitted: git.uncommitted,
          started: started.toISOString(), duration_ms: Date.now() - t0, values_from: sameFrom,
          selection: { ids: opts.ids ?? [], feature: opts.feature ?? null, failed: Boolean(opts.failed) },
          counts: { passed: 0, failed: 0, blocked: 0, error: 0 }, cases: [], startup,
          not_begun: { step: bad?.name ?? null, message: bad?.message ?? null, cases: plan.length },
        };
        const name = fileNameFor(started, envName);
        result.output = keepOutputs(dataDir, name, [], secrets.hide([...lines, ...(bad?.lines?.length ? [`The last lines of ${bad.name}:`, ...bad.lines.map((l) => `  ${l}`)] : [])].join("\n")));
        const file = writeResult(dataDir, secrets.hideResult(result), started, envName, name);
        out(`${bad?.name ?? "A step"} did not start, so ${plan.length} case${plan.length === 1 ? " was" : "s were"} not run. None of them counts as failed.`);
        out(`Results: ${file}`);
        return finish(2, [], result, file);
      }
    }

    // The saved UI sign-ins of the plan first: their ui_case runs once, so that the UI cases after it get its storage
    // state, and the API cases of a shared sign-in its cookies.
    let stopped = null;
    try {
      for (const id of plan) {
        const c = byId.get(id);
        if (c.signed_in_as && c.login !== "fresh" && (c.type === "ui" || shared.has(c.signed_in_as)) && !lacking(id).length) await storageOf(c.signed_in_as, false);
      }
      for (const id of inOrder) await runStore(id);
    } catch (e) {
      stopped = String(e?.message ?? e);
      out(`Stopped: ${stopped}`);
    }

    const counts = { passed: 0, failed: 0, blocked: 0, error: 0 };
    for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
    const git = gitFacts(root);
    const result = {
      project: path.basename(root), environment: envName, addresses: address,
      commit: git.commit, branch: git.branch, uncommitted: git.uncommitted,
      started: started.toISOString(), duration_ms: Date.now() - t0, values_from: sameFrom,
      selection: { ids: opts.ids ?? [], feature: opts.feature ?? null, failed: Boolean(opts.failed) },
      counts, cases: results, ...(startup ? { startup } : {}),
      // The runner stopped before the end of its plan: the cases after it were not run, and none of them counts as failed.
      ...(stopped ? { stopped: { message: stopped, done: results.length, total: plan.length } } : {}),
    };
    for (const r of results) {
      out(`${r.id.padEnd(10)} ${r.status.padEnd(8)} ${String(r.duration_ms).padStart(6)} ms  ${r.title}`);
      if (r.status === "blocked") out(`             ${r.missing ? r.message : `blocked by ${r.cause}`}`);
      for (const x of r.rows ?? []) out(`             row ${x.row}: ${x.status}`);
      for (const c of r.checks ?? []) {
        if (!c.ok) out(`             ${c.row ? `row ${c.row} ` : ""}${c.step != null ? `step ${c.step} ` : ""}${c.name}: expected ${JSON.stringify(c.expected)}, got ${JSON.stringify(c.actual)}`);
      }
      if (r.message && r.status !== "passed" && r.status !== "blocked" && !r.rows && !(r.checks ?? []).some((c) => !c.ok)) out(`             ${plain(r.message)}`);
      if (r.evidence) out(`             page ${r.evidence.page ?? "-"}; ${r.evidence.failed_requests.length} failed API request(s); ${r.evidence.console_errors.length} console error(s)`);
    }
    // The screenshots go beside the run's JSON (in a folder with the same name), never into the project.
    const name = results.length || stopped ? fileNameFor(started, envName) : null;
    if (name && copies.length) {
      const folder = path.join(dataDir, name.replace(/\.json$/, ""));
      fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
      for (const cp of copies) {
        fs.copyFileSync(cp.src, path.join(folder, cp.name));
        cp.obj.screenshot = path.join(path.basename(folder), cp.name);
      }
    }
    out(`Passed ${counts.passed}, failed ${counts.failed}, blocked ${counts.blocked}, errors ${counts.error}.`);
    if (name) {
      // Every output with the secrets as dots: one file per execution, and all of them in run.log.
      const texts = new Map();
      for (const o of outputs) if (!o.join) texts.set(o.obj, secrets.hide(o.text));
      for (const o of outputs) o.text = o.join ? o.join.map((j) => `---- ${j.head} ----\n${texts.get(j.from) ?? ""}`).join("\n") : texts.get(o.obj);
      const byPlace = new Map(outputs.map((o) => [o.place, o.text]));
      const whole = [`Run of ${started.toISOString()} on ${envName}: ${path.basename(root)}`, ...(startup ? startupLines(startup.steps) : []),
        ...results.flatMap((r) => [`==== ${r.id} ${r.title}: ${r.status} (${r.duration_ms} ms) ====`, ...(byPlace.has(r.place) ? [byPlace.get(r.place)] : [r.message ?? "no output"])]),
        ...(stopped ? [`Stopped: ${stopped}`] : []), lines.at(-1)].join("\n");
      result.output = keepOutputs(dataDir, name, outputs, secrets.hide(whole));
    }
    const file = name ? writeResult(dataDir, secrets.hideResult(result), started, envName, name) : null;
    if (file) out(`Results: ${file}`);
    const ran = results.some((r) => r.started || (r.rows ?? []).some((x) => x.started));
    const code = stopped || !results.length || !ran ? 2 : results.every((r) => r.status === "passed") ? 0 : 1;
    return finish(code, [], result, file);
  } finally {
    clearInterval(watch);
    cleanup();
    if (boot?.began && env.after_run === "stop") await stopAfterRun({ root, dir: startDir, envName, names: boot.ctl.started ?? [] });
    for (const [sig, fn] of signals) process.off(sig, fn);
  }
}
