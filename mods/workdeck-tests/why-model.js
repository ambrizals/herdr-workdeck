// "What happened", in words, with nothing drawn and no AI: the kind of a case that did not pass, one headline, one
// sentence with what came instead, whether it is about the app or the test, and one thing to try. The same for a
// startup step that did not start and for a run that ended early. Only what the result holds is said: a fact that is
// not there is left out. Used by the screen and by `tests why`. Tested in why-model.test.mjs.
import { errorOf } from "./output-model.js";

/** The kinds, with the words shown as "Kind" and the tag beside the title. */
export const KINDS = {
  check: { words: "A check failed", tag: "Failed" },
  test: { words: "The test itself broke", tag: "Error" },
  no_answer: { words: "Nothing answers", tag: "Error" },
  slow: { words: "Too slow", tag: "Failed" },
  sign_in: { words: "A sign-in was refused", tag: "Blocked" },
  secret: { words: "A secret is not set", tag: "Blocked" },
  blocked: { words: "Not run", tag: "Blocked" },
  ended: { words: "The run ended early", tag: "Error" },
  startup: { words: "A startup step failed", tag: "Blocked" },
  error: { words: "Error", tag: "Error" },
};

const REFUSED = /connection refused|ECONNREFUSED|ERR_CONNECTION_REFUSED|no such host|ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED|could not reach/i;
const SLOW = /request timeout|timeout (of )?\d+ ?ms|\d+ ?ms exceeded|timed out|deadline exceeded|ETIMEDOUT|was stopped after \d+ s/i;
const show = (v) => (typeof v === "string" ? `"${v}"` : JSON.stringify(v ?? null));
const short = (s, n = 160) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const firstLine = (s) => String(s ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const pathOf = (url) => String(url ?? "").replace(/^https?:\/\/[^/]+/, "") || "/";
/** ":8080" of the first address in a text, or of `fallback`. */
function portOf(text, fallback) {
  for (const s of [text, fallback]) {
    const m = /https?:\/\/[^/\s:"]+:(\d{2,5})\b/.exec(String(s ?? "")) ?? /\b(?:localhost|\d+\.\d+\.\d+\.\d+|\[::1\]):(\d{2,5})\b/.exec(String(s ?? ""));
    if (m) return `:${m[1]}`;
    const host = /https?:\/\/([^/\s:"]+)/.exec(String(s ?? ""));
    if (host) return host[1];
  }
  return null;
}
/** A line of the output as it is quoted: without the time and the level in front. */
const quoted = (line, n = 160) => short(firstLine(line).replace(/^\d\d:\d\d:\d\d (\w+: )?/, ""), n);

/** Every text of a result that can say why: the message, the failed checks' messages and the output's error lines. */
function said(c) {
  return [c.message, ...(c.checks ?? []).filter((k) => !k.ok).map((k) => k.message), ...(c.output?.errors ?? []).map((e) => e.text),
    ...(c.evidence?.failed_requests ?? []).map((r) => r.error), ...(c.rows ?? []).map((r) => r.message)].filter(Boolean).map(String);
}

/** What was seen just before, for a ui case: the request that failed and what the console said. Empty when nothing. */
export function seenBefore(c) {
  const e = c.evidence, out = [];
  const r = e?.failed_requests?.[0];
  if (r) out.push(r.status ? `the page asked ${r.method} ${pathOf(r.url)} and the API answered ${r.status}` : `the page asked ${r.method} ${pathOf(r.url)} and got no answer (${short(r.error, 60)})`);
  if (e?.console_errors?.length) out.push(`the browser console said "${short(firstLine(e.console_errors[0]), 100)}"`);
  return out;
}

/** The first check that did not pass, with the step it belongs to: { check, step (the step's words or null), more }. */
export function failedCheck(c) {
  const bad = (c.checks ?? []).filter((k) => k.ok === false);
  if (!bad.length) return null;
  const k = bad[0];
  return { check: k, step: k.step ? c.steps?.[k.step - 1]?.do ?? null : null, more: bad.length - 1 };
}

function checkHeadline(k) {
  const at = `${k.row ? `Row ${k.row}, ` : ""}${k.step ? `${k.row ? "step" : "Step"} ${k.step}` : k.row ? "a check" : "A check"} did not pass`;
  if (k.expected === "visible" && k.actual === "not visible") return `${at}: the page never showed ${/^["“]/.test(k.name) ? k.name : `"${k.name}"`}.`;
  if (k.expected === "passed" && typeof k.actual === "string") return `${at}: ${short(firstLine(k.message) || `the test ${k.actual}`, 140)}`;
  return `${at}: ${k.name} was ${short(show(k.actual), 60)}, not ${short(show(k.expected), 60)}.`;
}

/**
 * A case of a run that did not pass, explained: { kind, words, tag, headline, sentence, about, try, where, before,
 * action } or null for a passed one. `ctx`: { environment, api, ui (addresses), startup (true when the environment has
 * startup steps, false when not, undefined when unknown), needs (how many cases of the run use the same sign-in),
 * before ({ file, started } of the last run in which it passed, when known), cases (of the run, for a cause's title) }.
 * action: "fix" (Explain and fix), "startup" (Open Startup), "secrets" (Open Secrets) or "cause" (go to the case that blocked it).
 */
export function explain(c, ctx = {}) {
  if (!c || c.status === "passed" || c.status === "running" || c.status === "none") return null;
  const texts = said(c), all = texts.join("\n");
  const make = (kind, r) => ({ kind, ...KINDS[kind], sentence: null, about: null, try: null, action: "fix", where: c.where ?? null, before: ctx.before ?? null, ...r });
  const before = seenBefore(c);

  if (c.status === "blocked" && c.missing?.length) {
    const n = c.missing;
    return make("secret", { headline: `${n.join(", ")} ${n.length === 1 ? "is" : "are"} not set, so ${c.id} was not run.`, sentence: "No request was sent.", about: "This says nothing about your app. The case does not count as failed.", try: `Set ${n[0]} in Secrets.`, action: "secrets", where: null });
  }
  if (c.status === "blocked") {
    const cause = ctx.cases?.find((x) => x.id === c.cause);
    return make("blocked", { headline: `${c.id} was not run, because ${c.cause ?? "another case"}${cause?.title ? ` ${cause.title}` : ""} did not pass.`, sentence: c.message ? `${short(c.message)}.`.replace(/\.\.$/, ".") : null, about: "This says nothing about the case itself. It does not count as failed.", try: c.cause ? `Look at ${c.cause} first.` : null, action: c.cause ? "cause" : null, where: null });
  }

  const sign = /sign-in (\S+?)(?::| answered| did not| needs)/.exec(c.message ?? "");
  if (sign && c.status === "error" && !(c.checks ?? []).length) {
    const name = sign[1], code = /answered HTTP (\d+)/.exec(c.message)?.[1], others = ctx.needs > 1 ? ` ${many(ctx.needs, "case")} of this run use this sign-in.` : "";
    if (REFUSED.test(c.message)) return make("no_answer", noAnswer(c, ctx, `The sign-in "${name}" could not be made, so this case did not start.`));
    return make("sign_in", {
      headline: code ? `Sign-in "${name}" was refused: the API answered ${code}.` : `Sign-in "${name}" did not work.`,
      sentence: `${short(c.message)}, so this case could not start.${others}`,
      about: "The case itself was not tried. It is listed as an error, not as a failed check.",
      try: code === "401" || code === "403" ? `Check the secret that "${name}" signs in with, for ${ctx.environment ?? "this environment"}.` : `Look at the sign-in "${name}" in tests/config.yaml.`,
      action: code === "401" || code === "403" ? "secrets" : "fix", where: null,
    });
  }

  if (REFUSED.test(all)) return make("no_answer", noAnswer(c, ctx));

  const fc = failedCheck(c);
  // A check of a value that failed is the reason, unless what it got is k6's 0 for a request that had no answer in time.
  const valueCheck = fc && fc.check.expected !== "visible" && fc.check.expected !== "passed";
  const noReply = valueCheck && fc.check.actual === 0 && (c.output?.errors ?? []).some((e) => SLOW.test(e.text));
  if (SLOW.test(all) && (!valueCheck || noReply || SLOW.test(c.message ?? ""))) {
    const line = texts.find((x) => SLOW.test(x)) ?? "";
    const asked = /\b(get|post|put|patch|delete|head) "([^"]+)"/i.exec(line);
    const ms = /(\d+) ?ms/.exec(line)?.[1], s = /after (\d+) s/.exec(line)?.[1];
    const long = ms ? `${Math.round(ms / 100) / 10} s` : s ? `${s} s` : null;
    const what = fc?.check.expected === "visible" ? ` for ${/^["“]/.test(fc.check.name) ? fc.check.name : `"${fc.check.name}"`}` : "";
    return make("slow", {
      headline: asked && !long ? `${c.id}: ${asked[1].toUpperCase()} ${short(pathOf(asked[2]), 60)} did not answer in time.` : `${c.id} waited ${long ?? "too long"}${what}.`.replace("waited too long", "took too long"),
      sentence: [`It said: ${quoted(line, 140)}`.replace(/([^.])$/, "$1."), noReply ? `So ${fc.check.name} was 0, not ${show(fc.check.expected)}.` : null, before.length ? `Just before that, ${before.join(", and ")}.` : null].filter(Boolean).join(" ").replace(/([^.])$/, "$1."),
      about: "The time ran out before the answer came. The app may be slow, or it never showed what the test waits for.",
      try: c.evidence?.screenshot ? "Open the picture: it shows the page at that moment." : "See whether the address answers, and how long it takes.",
    });
  }

  if (fc) {
    const k = fc.check;
    const instead = k.expected === "visible" || k.expected === "passed" ? null : `It was ${short(show(k.actual), 80)}; the case expects ${short(show(k.expected), 80)}.`;
    return make("check", {
      headline: checkHeadline(k),
      sentence: [fc.step ? `The step: ${short(fc.step, 100)}.`.replace(/\.\.$/, ".") : null, instead, fc.more ? `${many(fc.more, "more check")} did not pass.` : null, before.length ? `Just before that, ${before.join(", and ")}.` : null].filter(Boolean).join(" ") || null,
      about: c.type === "ui" ? "The page did something other than the case expects. This is about your app, unless the case is out of date." : "The API answered, but with another value than the case expects. This is about your app, unless the case is out of date.",
      try: before.length && c.evidence?.failed_requests?.[0] ? `Look at what answers ${c.evidence.failed_requests[0].method} ${pathOf(c.evidence.failed_requests[0].url)} in the app.` : `Look at the code that gives "${short(k.name, 60)}".`,
    });
  }

  const m = String(c.message ?? "");
  const broke = /^the script failed: |^the script did not finish|^the script's results could not be read|^the case made no checks|^no Playwright test title contains|^the Playwright test .* has no runs|^Playwright did not print a report|did not give |^row \d+: /.test(m)
    || (c.type === "ui" && /\b(TypeError|ReferenceError|SyntaxError|RangeError)\b|is not a function|is not defined|Cannot find module/.test(m));
  if (broke) {
    const what = m.replace(/^the script failed: /, "").replace(/^the script did not finish \(k6 exit (\d+)\): /, "k6 exit $1: ");
    const line = c.where ? /:(\d+)$/.exec(c.where)?.[1] : null;
    return make("test", {
      headline: `${c.id}: the test itself broke.`,
      sentence: `It said: ${short(firstLine(what), 180)}`.replace(/([^.])$/, "$1."),
      about: (c.checks ?? []).length ? "The script stopped after its checks. This is about the test, not yet about your app." : "The script stopped before it could check anything. This says nothing about your app yet.",
      try: c.where ? `Fix the test file ${c.where.replace(/:\d+$/, "")}${line ? `, line ${line}` : ""}.` : /made no checks/.test(m) ? "Add a check to the case's part of the script." : /no Playwright test title contains/.test(m) ? `Write a Playwright test whose title starts with ${c.id}.` : "Fix the test file.",
    });
  }

  // An unknown shape: the first error line is the headline, so the box is never blank.
  const first = firstLine(c.message) || c.output?.errors?.[0]?.text || (c.status === "failed" ? "The case failed, and it did not say why." : "The case ended with an error, and it did not say why.");
  return make("error", {
    headline: `${c.id}: ${short(first, 180)}`, sentence: before.length ? `Just before that, ${before.join(", and ")}.` : null,
    about: "Tests cannot tell whether this is about your app or about the test.", try: c.output?.lines ? "Read the output from the first error." : null,
    ...(c.status === "failed" ? { words: "Failed", tag: "Failed" } : {}),
  });
}

function noAnswer(c, ctx, first = null) {
  const texts = said(c), line = texts.find((x) => REFUSED.test(x)) ?? "";
  const port = portOf(line, c.type === "ui" ? ctx.ui : ctx.api);
  const startup = ctx.startup === false ? ` Startup has no step on ${ctx.environment ?? "this environment"}.` : ctx.startup === true ? " Startup did not have it running." : "";
  return {
    headline: `${c.id}: nothing answers${port ? ` at ${port}` : ""}.`,
    sentence: [first, `It said: ${quoted(line)}`.replace(/([^.])$/, "$1.")].filter(Boolean).join(" "),
    about: `${/no such host|ENOTFOUND|EAI_AGAIN|NAME_NOT_RESOLVED/i.test(line) ? "The address could not be found" : "The connection was refused"}, so the ${c.type === "ui" && !/api/i.test(line) ? "app" : "API"} is not running there.${startup} This says nothing about what your app does.`,
    try: ctx.startup === false ? "Start the app, or add it to Startup." : "Start the app, or look at Startup.",
    action: "startup", where: null,
  };
}

const TRY_STEP = [
  [/Cannot find module|MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND/i, (s) => `Install what it needs${s.in ? ` in ${s.in}` : ""} (for example npm install).`],
  [/command not found|: not found|ENOENT/i, () => "The command, or a file it names, is not there. Check the command and its folder."],
  [/EADDRINUSE|address already in use/i, () => "Its port is taken. See what else is running there."],
  [/EACCES|permission denied/i, () => "It may not read or run something. Check the file's permissions."],
  [/connection refused|ECONNREFUSED/i, () => "It could not reach something it needs. See that the step above it is ready first."],
];

/**
 * A startup step that did not start, explained the same way. `f`: what startup-model's failure() says ({ title, why });
 * `s`: the step ({ name, in, lines, why, message }); `cases`: how many cases did not run because of it (0 when it was
 * a start without tests).
 */
export function explainStep(s, f, cases = 0) {
  const lines = (s.lines ?? []).filter((l) => String(l).trim());
  const hit = TRY_STEP.find(([re]) => lines.some((l) => re.test(l)));
  const first = lines.find((l) => errorOf(l)) ?? null;
  return {
    kind: "startup", ...KINDS.startup, headline: f.title, action: "fix", where: null, before: null,
    sentence: [f.why, cases ? `The run did not begin: ${many(cases, "case was", "cases were")} not run, and none counts as failed.` : null].filter(Boolean).join(" "),
    about: first ? `Its output says: ${short(first, 160)}` : lines.length ? null : "It printed nothing.",
    try: hit ? hit[1](s) : s.why === "late" ? "Give it more time, or check what it waits for." : s.why === "port" ? "Stop the other program, or change the port." : lines.length ? "Read its whole output: the last lines usually say why." : "Check the command and its folder in Startup.",
  };
}

/** A run that ended early, explained: `e` is { message, done, total } (what the result or the tab knows of it). */
export function explainEnded(e = {}) {
  const left = e.total != null && e.done != null ? Math.max(0, e.total - e.done) : null;
  const first = firstLine(e.message);
  return {
    kind: "ended", ...KINDS.ended, action: "fix", where: null, before: null,
    headline: "The run ended early.",
    sentence: [left !== null ? `The runner stopped after ${e.done} of ${many(e.total, "case")}.${left ? ` The other ${left} ${left === 1 ? "was" : "were"} not run and ${left === 1 ? "does" : "do"} not count as failed.` : ""}` : "The runner stopped before it gave a result.", first ? `It said: ${short(first, 180)}`.replace(/([^.])$/, "$1.") : "It printed nothing."].join(" "),
    about: "This is about the runner or the test files, not about what your app does.",
    try: first ? "Read the whole output of the run." : "Run again. If it ends early again, start it from a terminal to see why.",
  };
}

/** "Passed in the run of 14:02" for the Before fact. `when`: words for a moment (runs-model's `when`). */
export const beforeWords = (before, when) => (before?.started ? `Passed in the run of ${when(before.started)}` : null);

/** The explanation as the lines `tests why` prints. `o`: { run (file), started, when (words), command (how to call tests) }. */
export function whyLines(c, x, o = {}) {
  const out = [], pad = (k) => k.padEnd(13);
  const took = c.duration_ms != null ? `, ${c.duration_ms < 1000 ? `${Math.round(c.duration_ms)} ms` : `${(c.duration_ms / 1000).toFixed(1)} s`}` : "";
  out.push(`${c.id}  ${c.title ?? ""}   ${c.status}${o.when ? ` in the run of ${o.when}` : ""} (${c.type}${took})`);
  if (o.run) out.push(`${pad("Run")}${o.run}`);
  out.push("");
  if (!x) { out.push("It passed: there is nothing to explain."); return out; }
  out.push(x.headline);
  if (x.sentence) out.push(x.sentence);
  out.push("", `${pad("Kind")}${x.words}`);
  if (x.about) out.push(`${pad("About")}${x.about}`);
  const fc = failedCheck(c);
  if (fc) {
    out.push(`${pad(fc.check.step ? `Step ${fc.check.step}` : "Check")}${fc.step ?? fc.check.name}`);
    if (fc.step) out.push(`${pad("  check")}${fc.check.name}`);
    out.push(`${pad("  expected")}${JSON.stringify(fc.check.expected ?? null)}`, `${pad("  got")}${JSON.stringify(fc.check.actual ?? null)}`);
  }
  for (const r of (c.evidence?.failed_requests ?? []).slice(0, 5)) out.push(`${pad("Before it")}${r.method} ${pathOf(r.url)}  ${r.status ?? r.error}`);
  for (const m of (c.evidence?.console_errors ?? []).slice(0, 3)) out.push(`${pad("Console")}${short(firstLine(m), 200)}`);
  if (c.output?.first) out.push(`${pad("First error")}line ${c.output.first}: ${c.output.errors[0].text}`);
  if (x.where) out.push(`${pad("Where")}${x.where}`);
  if (x.before?.started) out.push(`${pad("Before")}passed in the run ${x.before.file.replace(/\.json$/, "")}`);
  if (x.try) out.push(`${pad("Try")}${x.try}`);
  if (c.output?.lines && o.command) out.push("", `All ${many(c.output.lines, "line")}${c.output.cut ? " that were kept (the output was cut)" : ""}:  ${o.command} why ${c.id}${o.run ? ` --run ${o.run.replace(/\.json$/, "")}` : ""} --output`);
  else if (!c.output?.lines) out.push("", "No output was kept for this case.");
  return out;
}
