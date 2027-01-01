// The command: node tests.mjs init|check|list|run|why|secrets|startup, inside a project that has tests/config.yaml. Exit 0 all passed, 1 something failed, 2 nothing could run.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CASES, CONFIG, LIB, loadProject } from "./config.mjs";
import { run } from "./run.mjs";
import { projectState } from "./state.mjs";
import { saveCase, addCase, removeCase, newFeature } from "./save.mjs";
import { saveStartup } from "./startup-save.mjs";
import { listSignIns, saveSignIn, useSignIn } from "./signins-save.mjs";
import { fingerprint, confirm as confirmCase } from "./fingerprint.mjs";
import { defaultDataDir } from "./results.mjs";
import { KEEP, listRuns, oldRuns, removeRuns, runDetail } from "./runs.mjs";
import { inspect } from "./playwright.mjs";
import { agentList } from "./secrets-list.mjs";
import { storeDirOf } from "./secrets-store.mjs";
import { startupCommand, stateStartup } from "./startup-cli.mjs";
import { noteApp, startupDirOf } from "./startup.mjs";
import { contextOf, passedBefore, whyCommand } from "./why.mjs";
import { keepEnded, runsDirOf } from "./ended.mjs";
import { addSent, listSent, sentDirOf } from "./sent.mjs";

/** The commands that print one JSON object, and read their input as JSON: the argument after the command, else standard input (save and the rest). */
const JSON_COMMANDS = ["secrets", "playwright", "state", "save", "add", "remove", "new-feature", "confirm", "runs", "run-detail", "remove-runs", "startup-save", "sign-ins", "signin-save", "signin-use", "ended", "sent", "sent-add"];

const TAKES_JSON = ["save", "add", "remove", "new-feature", "confirm", "startup-save", "signin-save", "signin-use", "sent-add"];
/** The input as JSON: the argument, else standard input; a bad input is returned as { __error }. */
function readInput(given) {
  try { return JSON.parse(given ?? fs.readFileSync(0, "utf8")); } catch (e) { return { __error: e.message }; }
}

async function jsonCommand(root, o) {
  const out = (obj, code = obj.ok === false ? 1 : 0) => ({ code, lines: [JSON.stringify(obj)] });
  const dataDir = o.data ?? defaultDataDir(HERE, root);
  if (o.command === "state") {
    const state = projectState(root, { dataDir, brief: o.brief, cache: NPM_CACHE });
    // Only a project with startup steps hears of them: without `start:` the answer is what it always was.
    const startup = state.empty ? null : await stateStartup(root, HERE, o.env);
    return out(startup ? { ...state, startup } : state, 0);
  }
  if (o.command === "playwright") return out(playwrightOf(root), 0);
  if (o.command === "runs") return out({ ok: true, runs: listRuns(dataDir), results: dataDir });
  if (o.command === "run-detail") {
    try {
      const run = runDetail(dataDir, o.file);
      // What "What happened" needs beside the run: whether the environment has startup steps, and when each case last passed.
      const before = passedBefore(dataDir, o.file, run.cases.filter((c) => c.status !== "passed").map((c) => c.id));
      for (const c of run.cases) if (before.has(c.id)) c.before = before.get(c.id);
      return out({ ok: true, run, context: { startup: contextOf(root, run).startup } });
    } catch (e) { return out({ ok: false, reason: "missing", messages: [e.message] }); }
  }
  // A run that went away without a result: the tab hands over its folder, and it is kept as a run that ended early.
  if (o.command === "ended") return out(keepEnded({ root, dataDir, runsDir: runsDirOf(HERE), dir: o.file, env: o.env ?? "local" }));
  // What was sent to an agent, with what happened since. Outside the project.
  if (o.command === "sent") return out({ ok: true, marks: listSent(sentDirOf(HERE), root, dataDir) });
  if (o.command === "sent-add") {
    const m = readInput(o.input);
    if (m.__error) return out({ ok: false, reason: "invalid", messages: [`the input is not JSON: ${m.__error}`] }, 2);
    try { addSent(sentDirOf(HERE), root, m); } catch (e) { return out({ ok: false, reason: "invalid", messages: [e.message] }); }
    return out({ ok: true, marks: listSent(sentDirOf(HERE), root, dataDir) });
  }
  if (o.command === "remove-runs") {
    const ask = readInput();
    if (ask.__error) return out({ ok: false, reason: "invalid", messages: [`the input is not JSON: ${ask.__error}`] }, 2);
    return out(ask.dry ? { ok: true, files: oldRuns(dataDir, ask.keep ?? KEEP) } : { ok: true, removed: removeRuns(dataDir, ask.files) });
  }
  if (!fs.existsSync(path.join(root, CONFIG))) return out({ ok: false, reason: "missing", messages: ["no tests/config.yaml in this project"] }, 2);
  // For agents: names and where they come from. Entries are looked up, never read.
  if (o.command === "secrets") return out(await agentList({ root, storeDir: storeDirOf(HERE) }), 0);
  // The sign-ins with the cases that use each; only what the files say ($NAME for a secret, never a value).
  if (o.command === "sign-ins") return out(listSignIns(root));
  const input = o.command === "confirm" && /^[\w.-]+$/.test(o.input ?? "") ? { id: o.input } : readInput(o.input);
  if (input.__error) return out({ ok: false, reason: "invalid", messages: [`the input is not JSON: ${input.__error}`] }, 2);
  if (o.command === "startup-save") return out(saveStartup({ root, ...input }));
  if (o.command === "signin-save") return out(saveSignIn({ root, seen: input.seen, name: input.name, was: input.was ?? null, next: input.next ?? null }));
  if (o.command === "signin-use") return out(useSignIn({ root, name: input.name, use: input.use ?? [], drop: input.drop ?? [], fresh: input.fresh ?? [], seen: input.seen ?? {} }));
  if (o.command === "save") return out(saveCase({ root, file: input.file, id: input.id, next: input.next, seen: input.seen }));
  if (o.command === "add") return out(addCase({ root, file: input.file, next: input.next, seen: input.seen, after: input.after ?? null }));
  if (o.command === "remove") return out(removeCase({ root, file: input.file, id: input.id, seen: input.seen }));
  if (o.command === "new-feature") return out(newFeature({ root, file: input.file, feature: input.feature, next: input.next }));
  // confirm: the fingerprint of the case as it is in the files now, kept in the results folder.
  const c = loadProject(root).cases.find((x) => x.id === input.id);
  if (!c) return out({ ok: false, reason: "missing", messages: [`no case ${input.id}`] });
  const fp = fingerprint(c);
  const r = confirmCase(dataDir, c.id, fp);
  return out({ ok: true, fingerprint: fp, kept: r.kept });
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Where npm's answer about its global folder is kept for a while.
const NPM_CACHE = path.join(HERE, "../../data/workdeck-tests/npm-root.json");

/** What a space's page shows: nothing without tests/config.yaml or without a UI case. */
export function playwrightOf(root, options = {}) {
  if (!fs.existsSync(path.join(root, CONFIG))) return { show: false };
  const uiCases = loadProject(root).cases.filter((c) => c.type === "ui").length;
  if (!uiCases) return { show: false };
  return { show: true, uiCases, project: path.basename(path.resolve(root)), ...inspect(root, { cache: NPM_CACHE, ...options }) };
}
const SAMPLE = `# Where the tests may run. Never put secrets in this file.
environments:
  local:
    ui: http://localhost:3000
    api: http://localhost:8080
`;

/** Reads the options: --env, --feature, --case (repeatable or comma-separated), --failed, --same-values, --json, --project, --data. */
export function parseArgs(argv) {
  const o = { command: null, ids: [], json: false, events: false, brief: false, failed: false, skipMissing: false, noStart: false, sub: null, id: undefined, run: undefined, output: false, name: undefined, for: undefined, step: undefined, wait: undefined, lines: undefined, env: undefined, feature: undefined, sameValues: undefined, project: undefined, data: undefined };
  const args = [...argv];
  o.command = args.shift() ?? null;
  if ((o.command === "run-detail" || o.command === "ended") && args.length && !args[0].startsWith("--")) o.file = args.shift();
  if (o.command === "why" && args.length && !args[0].startsWith("--")) o.id = args.shift();
  if (o.command === "startup" && args.length && !args[0].startsWith("--")) {
    o.sub = args.shift();
    if (!["find", "start", "stop", "output"].includes(o.sub)) throw new Error(`unknown startup command ${o.sub}`);
    if (o.sub === "output") { if (!args.length || args[0].startsWith("--")) throw new Error("startup output needs the name of a step"); o.name = args.shift(); }
  }
  if (TAKES_JSON.includes(o.command) && args.length && !args[0].startsWith("--")) o.input = args.shift();
  const need = (flag) => { const v = args.shift(); if (v === undefined || v.startsWith("--")) throw new Error(`${flag} needs a value`); return v; };
  while (args.length) {
    const a = args.shift();
    if (a === "--json") o.json = true;
    else if (a === "--events") o.events = true;
    else if (a === "--brief") o.brief = true;
    else if (a === "--failed") o.failed = true;
    else if (a === "--output" && o.command === "why") o.output = true;
    else if (a === "--run" && o.command === "why") o.run = need(a);
    else if (a === "--skip-missing") o.skipMissing = true;
    else if (a === "--no-start") o.noStart = true;
    else if (a === "--for") { o.for = need(a); if (!["api", "ui"].includes(o.for)) throw new Error("--for needs api or ui"); }
    else if (a === "--step") o.step = need(a);
    else if (a === "--wait" || a === "--lines") { const n = Number(need(a)); if (!Number.isInteger(n) || n < 1) throw new Error(`${a} needs a whole number`); o[a.slice(2)] = n; }
    else if (a === "--env") o.env = need(a);
    else if (a === "--feature") o.feature = need(a);
    else if (a === "--same-values") o.sameValues = need(a);
    else if (a === "--project") o.project = need(a);
    else if (a === "--data") o.data = need(a);
    else if (a === "--case") o.ids.push(...need(a).split(",").map((s) => s.trim()).filter(Boolean));
    else throw new Error(`unknown option ${a}`);
  }
  return o;
}

/** The project: --project, else the nearest folder from here that has tests/config.yaml, else here. */
export function findProject(start, given) {
  if (given) return path.resolve(given);
  for (let at = path.resolve(start); ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, CONFIG))) return at;
    if (path.dirname(at) === at) return path.resolve(start);
  }
}

function init(root) {
  const lines = [];
  fs.mkdirSync(path.join(root, CASES), { recursive: true });
  const libDir = path.join(root, path.dirname(LIB));
  fs.mkdirSync(libDir, { recursive: true });
  for (const file of ["case.js", "ui.js"]) {
    const src = fs.readFileSync(path.join(HERE, "lib", file), "utf8");
    const rel = path.join(path.dirname(LIB), file);
    const dst = path.join(root, rel);
    const had = fs.existsSync(dst);
    if (had && fs.readFileSync(dst, "utf8") === src) lines.push(`${rel} is up to date.`);
    else { fs.writeFileSync(dst, src); lines.push(`${had ? "Updated" : "Created"} ${rel}.`); }
  }
  if (!fs.existsSync(path.join(root, CONFIG))) { fs.writeFileSync(path.join(root, CONFIG), SAMPLE); lines.push(`Created ${CONFIG} (one environment: local).`); }
  else lines.push(`${CONFIG} exists; left as it is.`);
  const ignore = path.join(root, ".gitignore"), rule = "tests/config.local.yaml";
  const text = fs.existsSync(ignore) ? fs.readFileSync(ignore, "utf8") : "";
  if (!text.split("\n").includes(rule)) {
    fs.writeFileSync(ignore, text + (text && !text.endsWith("\n") ? "\n" : "") + rule + "\n");
    lines.push(`Added ${rule} to .gitignore.`);
  }
  lines.push(`Write cases in ${CASES}/<feature>.yaml.`);
  return { code: 0, lines };
}

function check(root, o) {
  const r = loadProject(root);
  const problems = [...r.problems];
  if (o.env && !r.config.environments[o.env]) problems.push({ file: CONFIG, message: `unknown environment ${o.env}. Known: ${Object.keys(r.config.environments).join(", ")}` });
  if (o.json) return { code: problems.length ? 1 : 0, lines: [JSON.stringify({ ok: !problems.length, problems, cases: r.cases.map((c) => c.id) }, null, 2)] };
  if (problems.length) return { code: 1, lines: [...problems.map((p) => `${p.file}: ${p.message}`), `${problems.length} problem(s). Nothing runs until they are fixed.`] };
  const files = new Set(r.cases.map((c) => c.file));
  const lines = [`OK: ${r.cases.length} cases in ${files.size} file(s). Environments: ${Object.keys(r.config.environments).join(", ")}.`];
  if (r.secrets.length) lines.push(`Secrets used (not read by check): ${r.secrets.map((n) => `$${n}`).join(", ")}.`);
  return { code: 0, lines };
}

function list(root, o) {
  const r = loadProject(root);
  if (o.json) return { code: 0, lines: [JSON.stringify(r.cases.map(({ id, title, type, feature, needs, data, file }) => ({ id, title, type, feature, needs, data, file })), null, 2)] };
  const lines = [];
  const groups = new Map();
  for (const c of r.cases) { if (!groups.has(c.feature)) groups.set(c.feature, []); groups.get(c.feature).push(c); }
  for (const [feature, cs] of groups) {
    lines.push(`${feature}`);
    for (const c of cs) lines.push(`  ${c.id.padEnd(10)} ${c.type.padEnd(4)} ${c.title}${c.needs.length ? `  (needs ${c.needs.map((n) => n.case).join(", ")})` : ""}`);
  }
  if (!r.cases.length) lines.push("No cases yet.");
  if (r.problems.length) lines.push(`${r.problems.length} problem(s) in the files. Run: node tests.mjs check`);
  return { code: 0, lines };
}

async function runCommand(root, o) {
  // With --events, one JSON line per event as it happens (nothing else is printed by the run's own lines).
  const onEvent = o.events ? (e) => process.stdout.write(`${JSON.stringify(e)}\n`) : undefined;
  const r = await run({ root, here: HERE, env: o.env, ids: o.ids, feature: o.feature, failed: o.failed, skipMissing: o.skipMissing, noStart: o.noStart, sameValues: o.sameValues, dataDir: o.data, onEvent, owner: Number(process.env.TESTS_OWNER_PID) || null });
  if (o.events) {
    // When nothing could run, the reason goes with the end event: the other lines are not printed.
    onEvent({ event: "end", code: r.code, file: r.file, ...(r.code === 2 ? { message: r.lines.join("\n") } : {}), ...(r.permission ? { permission: r.permission } : {}) });
    return { code: r.code, lines: [] };
  }
  if (o.json) return { code: r.code, lines: [JSON.stringify(r.result ?? { error: r.lines.join("\n") }, null, 2)] };
  return { code: r.code, lines: r.lines };
}

const USAGE = "Usage: node tests.mjs init|check|list|run|why|secrets|startup [--env local] [--feature orders] [--case ORD-004] [--failed] [--skip-missing] [--no-start] [--same-values <run>] [--json]";

/** Runs one command; returns { code, lines } (the caller prints them). */
export async function main(argv, cwd = process.cwd()) {
  let o;
  try { o = parseArgs(argv); } catch (e) { return { code: 2, lines: [e.message, USAGE] }; }
  const root = findProject(cwd, o.project);
  // The Tests tab says which process the app is: services that are kept stop when it is gone.
  if (Number(process.env.TESTS_OWNER_PID)) noteApp(startupDirOf(HERE), Number(process.env.TESTS_OWNER_PID));
  try {
    if (o.command === "init") return init(root);
    if (o.command === "check") return check(root, o);
    if (o.command === "list") return list(root, o);
    if (o.command === "run") return await runCommand(root, o);
    if (o.command === "startup") return await startupCommand(root, o, HERE);
    if (o.command === "why") return whyCommand(root, o, HERE, process.env.TESTS_COMMAND || "node tests.mjs");
    if (JSON_COMMANDS.includes(o.command)) return await jsonCommand(root, o);
  } catch (e) {
    return { code: 2, lines: [e.message] };
  }
  return { code: 2, lines: [USAGE] };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const r = await main(process.argv.slice(2));
  for (const l of r.lines) process.stdout.write(l + "\n");
  process.exitCode = r.code;
}
