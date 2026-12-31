// The whole output of a case: what k6 or Playwright printed and reported, as lines a person can read, kept in a file
// beside the results folder (`<results>.outputs/<run>/<place>.log`, and `run.log` there for the whole run). The caller hides the secrets
// before anything is written. Which lines are errors is in output-model.js.
import fs from "node:fs";
import path from "node:path";
import { OUTPUT_LIMIT, capText, errorLines, linesOf, plainText } from "./output-model.js";

const MARK = "@@TESTS-CASE@@";
const show = (v) => (typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v ?? null));
export const safeName = (place) => String(place).replace(/[^A-Za-z0-9_.-]/g, "_");

/** One logfmt line of k6 (time=".." level=.. msg=".." error="..") as { time, level, msg, error }, or null. */
export function logfmt(line) {
  if (!/^time="[^"]*" level=\w+/.test(line)) return null;
  const get = (key) => {
    const m = new RegExp(`(?:^| )${key}=(?:"((?:[^"\\\\]|\\\\.)*)"|(\\S+))`).exec(line);
    if (!m) return null;
    if (m[1] === undefined) return m[2];
    try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
  };
  const time = /T(\d\d:\d\d:\d\d)/.exec(get("time") ?? "")?.[1] ?? "";
  return { time, level: get("level"), msg: get("msg") ?? "", error: get("error") };
}

/** Where the outputs of a results folder are kept: a folder beside it, so the results folder holds only its own files. */
export const outputsDirOf = (dataDir) => `${path.resolve(dataDir)}.outputs`;

/** The lines of the checks a case made: a mark, the step, the name, and what was expected and got for a failed one. */
export function checkLines(checks) {
  return (checks ?? []).map((k) => {
    const name = `${k.row ? `row ${k.row} ` : ""}${k.step != null ? `step ${k.step}: ` : ""}${k.name}`;
    return k.ok ? `✓ ${name}` : `✕ ${name}: expected ${show(k.expected)}, got ${show(k.actual)}`;
  });
}

/**
 * The first place in a stack or message that is a file of the project and not a helper: "tests/api/orders.js:31".
 * null when there is none: nothing is guessed.
 */
export function whereOf(text, root) {
  const base = path.resolve(root) + path.sep;
  for (const m of String(text ?? "").matchAll(/((?:file:\/\/)?\/[^\s():"']+?):(\d+)(?::\d+)?/g)) {
    let file = m[1].replace(/^file:\/\//, "");
    try { file = decodeURIComponent(file); } catch { /* as written */ }
    for (const b of new Set([base, safeReal(base)])) {
      if (!file.startsWith(b)) continue;
      const rel = file.slice(b.length);
      if (/(^|\/)node_modules\//.test(rel) || /^tests\/lib\//.test(rel)) break;
      return `${rel}:${m[2]}`;
    }
  }
  // k6 names a file it cannot read with "Line N:M".
  const k6 = /((?:file:\/\/)?\/[^\s():"']+?): Line (\d+):\d+/.exec(String(text ?? ""));
  if (k6) {
    const file = k6[1].replace(/^file:\/\//, "");
    for (const b of new Set([base, safeReal(base)])) if (file.startsWith(b)) return `${file.slice(b.length)}:${k6[2]}`;
  }
  return null;
}
function safeReal(p) { try { return fs.realpathSync(p) + path.sep; } catch { return p; } }

/** What k6 said about one case: the checks, what the script printed, what k6 printed, and how it ended. */
export function k6Output({ id, script, consoleText = "", printed = "", code = null, checks = [], error = null, stack = null, note = null, root = null }) {
  const out = [`k6 run ${script}   case ${id}`];
  for (const raw of linesOf(consoleText)) {
    const l = logfmt(raw);
    if (!l) { if (raw.trim() && !raw.includes(MARK)) out.push(raw); continue; }
    if (l.msg.includes(MARK)) continue;
    const [first, ...rest] = l.msg.split("\n");
    out.push(`${l.time} ${l.level === "error" ? "printed error" : l.level === "warning" ? "printed warning" : "printed"}: ${first}`, ...rest.filter((x) => x.trim()).map((x) => `  ${x.trim()}`));
  }
  // What k6 said while the script ran comes before the checks; its summary after them.
  const all = linesOf(printed), end = all.findIndex((l) => l.includes("█"));
  const told = (list) => list.map((raw) => { const l = logfmt(raw); return l ? `${l.time} ${l.level}: ${l.msg}${l.error ? `: ${l.error}` : ""}` : raw; });
  out.push(...told(end < 0 ? all : all.slice(0, end)));
  out.push(...checkLines(checks));
  if (error) out.push(`Error: ${error}`, ...linesOf(stack ?? "").slice(1).map((l) => `  ${l.trim()}`));
  if (end >= 0) out.push("", ...told(all.slice(end)));
  if (note) out.push(note);
  if (code !== null && code !== undefined) out.push(`k6 ended with code ${code}`);
  // A file of the project is named from the project's folder, as everywhere else.
  const text = squeeze(out).join("\n");
  return root ? text.split(`file://${root}/`).join("").split(`${root}/`).join("") : text;
}

/** Blank lines in a row become one, and none at the end. */
function squeeze(lines) {
  const out = [];
  for (const l of lines) if (l.trim() || (out.length && out.at(-1).trim())) out.push(l.replace(/\s+$/, ""));
  while (out.length && !out.at(-1).trim()) out.pop();
  return out;
}

const texts = (list) => (list ?? []).map((x) => (typeof x === "string" ? x : x?.text ?? (x?.buffer ? Buffer.from(x.buffer, "base64").toString("utf8") : ""))).join("");
function stepLines(steps, depth = 0, out = []) {
  for (const s of steps ?? []) {
    out.push(`${"  ".repeat(depth)}${s.error ? "✕" : "✓"} ${s.title}${s.duration != null ? `  (${Math.round(s.duration)} ms)` : ""}`);
    stepLines(s.steps, depth + 1, out);
  }
  return out;
}

/**
 * What Playwright said about one case, from its JSON report: each test with its steps, what it printed, its errors with
 * their place, then what the page asked and what its console said (the evidence), and what the program printed beside
 * the report. `runs`: [{ title, t }] as run.mjs has them; `raw`: its standard output when that was not a report.
 */
export function playwrightOutput({ id, runs = [], raw = null, err = "", code = null, checks = [], evidence = null, errors = [], note = null, root = "" }) {
  const out = [`playwright test --grep ${id}   case ${id}`];
  const rel = (file) => (root && String(file).startsWith(path.resolve(root) + path.sep) ? String(file).slice(path.resolve(root).length + 1) : String(file));
  for (const { title, t } of runs) {
    for (const r of t.results ?? []) {
      out.push(`${r.status === "passed" ? "✓" : "✕"} ${title}  ${r.status ?? t.status}${r.duration != null ? `  (${Math.round(r.duration)} ms)` : ""}`);
      out.push(...stepLines(r.steps, 1));
      out.push(...linesOf(texts(r.stdout)), ...linesOf(texts(r.stderr)));
      const list = r.errors?.length ? r.errors : r.error ? [r.error] : [];
      for (const e of list) {
        const text = plainText(e.stack && e.stack.includes(plainText(e.message ?? "").split("\n")[0]) ? e.stack : `${e.message ?? ""}\n${e.stack ?? ""}`);
        out.push(...linesOf(text.trim()));
        if (e.location?.file && !text.includes(`${e.location.file}:${e.location.line}`)) out.push(`    at ${rel(e.location.file)}:${e.location.line}:${e.location.column ?? 0}`);
      }
    }
  }
  out.push(...checkLines(checks));
  for (const e of errors) out.push(...linesOf(`Error: ${plainText(e.message ?? e)}`));
  if (evidence) {
    if (evidence.page) out.push(`page ${evidence.page}`);
    for (const r of evidence.failed_requests ?? []) out.push(`→ ${r.method} ${r.url}`, r.status ? `← ${r.status} ${r.method} ${r.url}` : `← ${r.method} failed: ${r.error ?? "no answer"}`);
    for (const m of evidence.console_errors ?? []) { const [first, ...rest] = linesOf(m); out.push(`console error: ${first ?? ""}`, ...rest.map((x) => `  ${x}`)); }
  }
  if (raw !== null && raw.trim()) out.push("What Playwright printed in place of a report:", ...linesOf(raw));
  if (plainText(err).trim()) out.push("What Playwright printed beside the report:", ...linesOf(err));
  if (note) out.push(note);
  if (code !== null && code !== undefined) out.push(`Playwright ended with code ${code}`);
  return squeeze(out).join("\n");
}

/** The facts about an output that the result keeps: how many lines, whether it was cut, and its first error lines. */
export function factsOf(text, cut = false) {
  const lines = linesOf(text), errors = errorLines(lines);
  return { lines: lines.length, cut, first: errors[0]?.n ?? null, errors: errors.slice(0, 12).map(({ n, text: t, kind }) => ({ n, text: t, kind })) };
}

/**
 * Writes the outputs of a run into its folder and fills each `obj` with { file, lines, cut, first, errors }. `list`:
 * [{ obj, place, text }] with secrets already hidden. `whole` (text) becomes run.log. Returns what it wrote for the run.
 */
export function keepOutputs(dataDir, runName, list, whole = null) {
  const folder = path.join(outputsDirOf(dataDir), runName.replace(/\.json$/, ""));
  if (!list.length && whole === null) return null;
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const write = (name, text) => {
    const c = capText(text, OUTPUT_LIMIT);
    fs.writeFileSync(path.join(folder, name), c.text.endsWith("\n") || !c.text ? c.text : `${c.text}\n`, { mode: 0o600 });
    return { file: path.join(path.basename(folder), name), ...factsOf(c.text, c.cut) };
  };
  for (const o of list) {
    for (const k of Object.keys(o.obj)) delete o.obj[k];
    Object.assign(o.obj, write(`${safeName(o.place)}.log`, o.text));
  }
  return whole === null ? null : write("run.log", whole);
}

/** An output file of a run, by the path the result has for it. Only a file inside the outputs folder is read. */
export function readOutput(dataDir, rel) {
  const root = outputsDirOf(dataDir), at = path.resolve(root, String(rel ?? ""));
  if (!rel || !at.startsWith(root + path.sep) || !at.endsWith(".log")) throw new Error("no output was kept for it");
  let text;
  try { text = fs.readFileSync(at, "utf8"); } catch { throw new Error("the output file is not there any more"); }
  return { file: at, text };
}
