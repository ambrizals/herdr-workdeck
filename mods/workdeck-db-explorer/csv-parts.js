// A CSV file read in parts. Herdr stops a script that runs longer than about 50 ms at a time, so a file of
// more than a few hundred kilobytes can't be read in one go: the caller waits a moment between the parts.
import { guessTypes, parseCsvTable } from "./transfer.js";

/** Cuts the text after whole lines, never inside a quoted cell. Read as parseCsvTable reads it: a quote counts at the start of a cell. */
export function* csvParts(text, delimiter, size = 60_000) {
  const rest = new RegExp(`[^${delimiter === "|" ? "\\|" : delimiter}\\r\\n]*`, "y");
  let start = 0, i = 0;
  while (i < text.length) {
    if (text[i] === '"') {
      i++;
      for (;;) {
        const q = text.indexOf('"', i);
        if (q < 0) { i = text.length; break; }
        i = q + 1;
        if (text[i] !== '"') break;
        i++;
      }
    }
    rest.lastIndex = i;
    rest.exec(text);
    i = rest.lastIndex;
    if (text[i] === delimiter) { i++; continue; }
    if (i < text.length) i += text[i] === "\r" && text[i + 1] === "\n" ? 2 : 1;
    if (i - start >= size) { yield text.slice(start, i); start = i; }
  }
  if (start < text.length) yield text.slice(start);
}

/** The same answer as parseCsvTable. wait() is awaited between the parts. */
export async function readCsv(input, { header = true, size = 60_000 } = {}, wait = async () => {}) {
  const text = input.replace(/^\ufeff/, "");
  const { delimiter } = parseCsvTable(text.slice(0, 20_000), { header });
  let out = null, head = "", line = 0;
  for (const part of csvParts(text, delimiter, size)) {
    // Every part gets the line with the names, so its rows are filled up to the same width.
    const t = parseCsvTable(head + part, { header, delimiter });
    const lines = part.split("\n").length - 1;
    if (!out) {
      out = { ...t, problems: [...t.problems] };
      if (header) head = csvParts(part, delimiter, 1).next().value ?? "";
    } else {
      for (const r of t.rows) out.rows.push(r);
      if (!header) for (let n = out.header.length; n < t.header.length; n++) out.header.push(t.header[n]);
      for (const p of t.problems) if (out.problems.length < 100) out.problems.push({ ...p, line: p.line + line - (head.split("\n").length - 1) });
    }
    line += lines;
    await wait();
  }
  if (!out) return parseCsvTable(text, { header });
  // An empty line is a row only in a table of one column, which a part alone can't know.
  if (!header && out.header.length > 1) out.rows = out.rows.filter((r) => r.length > 1 || r[0] !== null);
  if (!header) for (const r of out.rows) while (r.length < out.header.length) r.push(null);
  return out;
}

// A value that guessTypes gives this type for, so that two guesses can be joined by guessing again.
const LOOK = ["1", "3000000000", "1.5", "true", "2026-01-31", "2026-01-31 10:00:00", "2026-01-31T10:00:00Z", "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", "x", "x".repeat(300), "x".repeat(16001)];
function sampleOf(type, engine) {
  const m = /^decimal\((\d+),(\d+)\)$/.exec(type);
  if (m) return `${"9".repeat(m[1] - m[2] - 2)}.${"9".repeat(m[2])}`;
  return LOOK.find((v) => guessTypes([[v]], engine)[0].type === type) ?? "x".repeat(300);
}

/** guessTypes for many rows, some at a time. */
export async function guessInParts(rows, engine, wait = async () => {}, size = 2000) {
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const seen = Array.from({ length: width }, () => new Set());
  const nullable = Array(width).fill(false);
  for (let at = 0; at < rows.length; at += size) {
    const part = rows.slice(at, at + size);
    guessTypes(part, engine).forEach((x, i) => { nullable[i] ||= x.nullable; if (part.some((r) => r[i] != null)) seen[i].add(x.type); });
    await wait();
  }
  return seen.map((types, i) => ({ type: guessTypes(types.size ? [...types].map((x) => [sampleOf(x, engine)]) : [[null]], engine)[0].type, nullable: nullable[i] || !types.size }));
}
