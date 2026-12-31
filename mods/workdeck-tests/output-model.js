// The logic of an output with nothing drawn: which lines are errors and what each is called, the part around the first
// error, the lines a search or "Only errors" leaves, the rows of a wrapped line, the time of a line, and how a long
// output is cut. Used by the runner (output.mjs), the command (why.mjs) and the screen. Tested in output-model.test.mjs.

/** The most that is kept of one output: under the 1 MiB a file may have to be shown in the tab. */
export const OUTPUT_LIMIT = 900_000;
export const CUT_MARK = "(the output was over ";

/** Text without terminal colour codes and carriage returns. */
export const plainText = (text) => String(text ?? "").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "");

export function linesOf(text) {
  const lines = plainText(text).split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/**
 * A long text cut to `limit` characters: its first third and its end are kept, whole lines only, with one line between
 * them that says how many lines went. Returns { text, cut }.
 */
export function capText(text, limit = OUTPUT_LIMIT) {
  const s = String(text ?? "");
  if (s.length <= limit) return { text: s, cut: false };
  const headEnd = s.lastIndexOf("\n", Math.floor(limit / 3)), tailStart = s.indexOf("\n", s.length - Math.floor((limit * 2) / 3));
  const head = headEnd > 0 ? s.slice(0, headEnd) : "", tail = tailStart >= 0 ? s.slice(tailStart + 1) : "";
  // What went lies between the line end after the head and the one before the tail.
  const gone = s.slice(head.length, s.length - tail.length).split("\n").length - (head ? 2 : 1);
  return { text: `${head}${head ? "\n" : ""}${CUT_MARK}${Math.round(limit / 1000)} kB: ${gone} lines were left out here)\n${tail}`, cut: true };
}

// What makes a line an error, the more exact first. Each has the words the list of errors shows for it.
const KINDS = [
  ["refused", /connection refused|ECONNREFUSED|ERR_CONNECTION_REFUSED|no such host|ENOTFOUND|EAI_AGAIN|could not reach|ERR_NAME_NOT_RESOLVED/i, () => "Nothing answered"],
  ["timeout", /request timeout|timeout (of )?\d+ ?ms|\d+ ?ms exceeded|timed out|deadline exceeded|ETIMEDOUT|was stopped after \d+ s/i, () => "It took too long"],
  ["answer", /^\s*← [45]\d\d\b/, (l) => `The API answered ${/← (\d{3})/.exec(l)[1]}`],
  ["request", /^\s*← \S+ failed\b/, () => "A request failed"],
  ["console", /^\s*console error:/, () => "Error in the browser console"],
  ["printed", /^\s*(\d\d:\d\d:\d\d )?printed error:/, () => "The script printed an error"],
  ["check", /^\s*✕ /, () => "The check failed"],
  ["thrown", /\b[A-Z][A-Za-z]*(Error|Exception)\b[:(]|^\s*Error: |\bpanic:|Traceback \(most recent call last\)/, (l) => /\b([A-Z][A-Za-z]*(?:Error|Exception))\b/.exec(l)?.[1] ?? "Error"],
  ["missing", /Cannot find module|command not found|No such file or directory|ENOENT|EADDRINUSE|address already in use|EACCES|permission denied/i, (l) => (/Cannot find module/i.test(l) ? "A module is missing" : /EADDRINUSE|address already in use/i.test(l) ? "The port is taken" : /command not found/i.test(l) ? "A command is missing" : "A file or permission is missing")],
  ["logged", /^(\d\d:\d\d:\d\d\s+)?(error|fatal)\b[: ]|\blevel=(error|fatal)\b|^\s*(ERRO|FATA|ERROR|FATAL)\b|\bnpm ERR!|\bUnhandled\b|\bSyntaxError\b|Unexpected token/, () => "An error was printed"],
];

/** The kind and the words of one line when it is an error line, else null. */
export function errorOf(line) {
  const l = String(line);
  // What k6 prints about itself after the checks: a result, not a cause.
  if (/^\s*(✗|↳|checks_|http_req_failed)/.test(l)) return null;
  for (const [kind, re, words] of KINDS) if (re.test(l)) return { kind, words: words(l) };
  return null;
}

/** The error lines of an output: [{ n (from 1), text, kind, words }]. */
export function errorLines(lines) {
  const out = [];
  lines.forEach((text, i) => { const e = errorOf(text); if (e) out.push({ n: i + 1, text: String(text).trim().slice(0, 300), ...e }); });
  return out;
}

/** The part shown in a case: from a few lines before the first error. { from, to (line numbers from 1), total }. */
export function excerpt(total, first, { before = 3, size = 12 } = {}) {
  if (!total) return { from: 0, to: 0, total: 0 };
  const from = first ? Math.max(1, Math.min(first - before, total - size + 1)) : Math.max(1, total - size + 1);
  return { from, to: Math.min(total, from + size - 1), total };
}

/** A few lines to show of the last lines of a step: from just before their first error, else their end. [{ n, text }] */
export function tailShown(lines, size = 10) {
  const list = (lines ?? []).map(String), first = list.findIndex((l) => errorOf(l));
  const part = excerpt(list.length, first < 0 ? null : first + 1, { before: 1, size });
  return list.slice(Math.max(0, part.from - 1), part.to).map((text, i) => ({ n: part.from + i, text }));
}

/** The lines a search and "Only errors" leave: [{ n, text, error }]. The search does not mind capitals. */
export function shownLines(lines, { query = "", onlyErrors = false } = {}) {
  const q = query.trim().toLowerCase(), out = [];
  lines.forEach((text, i) => {
    const error = errorOf(text);
    if (onlyErrors && !error) return;
    if (q && !String(text).toLowerCase().includes(q)) return;
    out.push({ n: i + 1, text, error });
  });
  return out;
}

/** One line as the rows it takes at `cols` characters: all of it when wrapped, else its start. */
export function rowsOf(text, cols, wrap = true) {
  const s = String(text).replace(/\t/g, "  "), width = Math.max(20, cols);
  if (s.length <= width) return [s];
  if (!wrap) return [`${s.slice(0, width - 1)}…`];
  const out = [];
  for (let at = 0; at < s.length && out.length < 40; at += width) out.push(s.slice(at, at + width));
  return out;
}

const two = (n) => String(n).padStart(2, "0");
export const clock = (ms) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`; };

/** The times the keeper noted for a step's lines (the text of its .times file) when there is one for every line, else null. */
export function timesOf(text, count) {
  const list = String(text ?? "").split("\n").filter(Boolean).map((x) => (x === "-" ? null : Number(x)));
  return list.length === count && list.some((x) => Number.isFinite(x)) ? list.map((x) => (Number.isFinite(x) ? x : null)) : null;
}

/**
 * The lines of a service between two moments (a second of room on each side): { known, from, to } as line numbers from
 * 1. `times`: one moment per line (timesOf). `known` is false when the lines have no times, so nothing can be said
 * about when; then from and to are 0, as they are when no line falls between the two moments.
 */
export function during(times, start, end, room = 1000) {
  let from = 0, to = 0;
  if (!times) return { known: false, from, to };
  times.forEach((at, i) => { if (at !== null && at >= start - room && at <= end + room) { if (!from) from = i + 1; to = i + 1; } });
  return { known: true, from, to };
}
