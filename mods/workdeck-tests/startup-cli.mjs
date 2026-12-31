// The `startup` commands of tests.mjs: the steps and their state, what the project could start, starting and stopping
// without a test run, and a step's output. Nothing here can allow a command: that is the person's, in the Tests tab.
import { loadProject } from "./config.mjs";
import { safety } from "./run.mjs";
import { createSecrets, notSet } from "./secrets.mjs";
import { findCommands } from "./startup-find.mjs";
import { sharedSteps } from "./startup-save.mjs";
import { abortStartup, envDirOf, listStartup, neededSteps, ownerOf, permissionLine, secretsOf, startUp, startupDirOf, startupLines, stopAll, tailOf } from "./startup.mjs";

const EXIT = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
const andList = (names) => names.join(", ");

/** What `state` adds for a project that has steps (null without any): their state without a request, and one line. */
export async function stateStartup(root, here, envName) {
  const envs = loadProject(root).config.environments;
  const name = envName ?? (envs.local ? "local" : Object.keys(envs)[0]);
  const env = envs[name];
  if (!env || !(env.start ?? []).length) return null;
  const list = await listStartup({ root, dir: startupDirOf(here), envName: name, env, look: false });
  return { environment: name, line: list.line, steps: list.steps.map(({ name: n, kind, state, seconds, message, allowed }) => ({ name: n, kind, state, seconds, message, allowed })) };
}

function listText(list, blocked) {
  const lines = [];
  if (!list.steps.length) lines.push(`No startup steps on ${list.environment}. They are optional: without them a run tests what is already running.`);
  else {
    lines.push(...startupLines(list.steps.map((s) => (s.state === "running" ? { ...s, seconds: null } : s))));
    const ask = list.steps.filter((s) => !s.allowed).map((s) => s.name);
    if (ask.length) lines.push(`Needs your permission: ${andList(ask)}. Allow them in Tests, Startup.`);
  }
  const width = Math.max(0, ...list.addresses.map((a) => a.name.length));
  for (const a of list.addresses) lines.push(`Address  ${a.name.padEnd(width)}  ${a.url}  ${a.answers === null ? "not asked" : a.answers ? "answers" : "does not answer"}`);
  if (blocked) lines.push(`Nothing is sent to ${list.environment}: ${blocked}.`);
  return lines;
}

export async function startupCommand(root, o, here) {
  const json = (obj, code = 0) => ({ code, lines: [JSON.stringify(obj, null, o.events ? 0 : 2)] });
  const say = (code, ...lines) => (o.json ? json({ ok: code === 0, message: lines.join("\n") }, code) : { code, lines });
  const loaded = loadProject(root);
  const envs = loaded.config.environments;
  const envName = o.env ?? (envs.local ? "local" : null);
  if (o.sub === "find") {
    const found = findCommands(root, envs[envName] ?? null);
    if (o.json) return json({ ok: true, found });
    if (!found.length) return { code: 0, lines: ["No commands were found in this project (package.json scripts and compose files were looked at). Nothing was run."] };
    return { code: 0, lines: [...found.map((c) => `${c.kind.padEnd(7)}  ${c.name.padEnd(12)}  ${c.command}${c.in ? `  in ${c.in}` : ""}  (${c.source})${c.ready ? `  ready: ${c.ready}` : ""}`), "Nothing was run."] };
  }
  if (loaded.problems.length) return say(2, `The test files have ${loaded.problems.length} problem(s):`, ...loaded.problems.map((p) => `  ${p.file}: ${p.message}`));
  if (!envName) return say(2, `Choose an environment with --env. Known: ${Object.keys(envs).join(", ")}.`);
  const env = envs[envName];
  if (!env) return say(2, `Unknown environment ${envName}. Known: ${Object.keys(envs).join(", ")}.`);
  const dir = startupDirOf(here), blocked = safety(envs, envName);
  const steps = env.start ?? [];
  const named = (name) => steps.find((s) => s.name === name);

  if (!o.sub) {
    const list = await listStartup({ root, dir, envName, env, look: !blocked });
    if (o.json) return json({ ok: true, ...list, allowed: !blocked, why: blocked, edit: sharedSteps(root, envName) });
    return { code: 0, lines: listText(list, blocked) };
  }
  if (o.sub === "output") {
    if (!named(o.name)) return say(2, `No startup step called ${o.name} on ${envName}.${steps.length ? ` There is: ${andList(steps.map((s) => s.name))}.` : ""}`);
    const tail = tailOf(envDirOf(dir, root, envName), o.name, o.lines ?? 40);
    if (o.json) return json({ ok: true, name: o.name, ran: tail.ran, file: tail.ran ? tail.file : null, lines: tail.lines });
    return { code: 0, lines: tail.ran ? (tail.lines.length ? tail.lines : [`${o.name} has printed nothing.`]) : [`${o.name} has no output yet: Tests has not started it.`] };
  }
  if (o.step && !named(o.step)) return say(2, `No startup step called ${o.step} on ${envName}.`);
  if (o.sub === "stop") {
    const stopped = await stopAll({ root, dir, envName, names: o.step ? [o.step] : null });
    return say(0, stopped.length ? `Stopped ${andList(stopped)}.` : "Nothing was running that Tests started.");
  }

  // start
  const emit = o.events ? (e) => process.stdout.write(`${JSON.stringify(e)}\n`) : () => {};
  const done = (code, lines, more = {}) => {
    if (o.events) { emit({ event: "end", code, message: lines.join("\n"), ...more }); return { code, lines: [] }; }
    return o.json ? json({ ok: code === 0, message: lines.join("\n"), ...more }, code) : { code, lines };
  };
  if (blocked) return done(2, [`Not started: ${blocked}.`]);
  if (!steps.length) return done(0, [`No startup steps on ${envName}. Nothing to start.`]);
  const kinds = new Set(o.for ? [o.for] : ["api", "ui"]);
  const secrets = createSecrets({ root, environment: envName });
  const values = new Map(), missing = [];
  for (const n of secretsOf(neededSteps(steps, kinds, o.step))) { try { values.set(n, await secrets.read(n)); } catch { missing.push(n); } }
  if (missing.length) return done(2, [...missing.map(notSet), "Nothing was started."]);
  const ctl = {};
  const onSignal = (sig) => { const leave = () => process.exit(EXIT[sig]); setTimeout(leave, 8000); abortStartup({ root, dir, envName, ctl }).then(leave, leave); };
  const signals = Object.keys(EXIT).map((sig) => [sig, () => onSignal(sig)]);
  for (const [sig, fn] of signals) process.on(sig, fn);
  try {
    const up = await startUp({ root, dir, envName, env, kinds, only: o.step ?? null, wait: o.wait ?? null, values, owner: ownerOf(dir, Number(process.env.TESTS_OWNER_PID) || null), emit: (e) => emit(secrets.hideData(e)), ctl, keep: env.after_run === "keep" });
    if (ctl.stopped) await new Promise(() => {}); // a signal came: its handler ends the command
    const rows = secrets.hideData(up.rows);
    if (up.permission) return done(2, [permissionLine(up.permission)], { permission: up.permission, steps: rows });
    const bad = rows.find((r) => r.state === "failed");
    return done(up.ok ? 0 : 2, [...startupLines(rows), ...(bad ? ["The steps after it were not started."] : [])].map((l) => secrets.hide(l)), { steps: rows });
  } finally {
    for (const [sig, fn] of signals) process.off(sig, fn);
  }
}
