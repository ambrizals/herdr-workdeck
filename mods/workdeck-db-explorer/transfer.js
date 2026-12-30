// Rows to text and back: CSV, JSON and INSERT. No app imports.
import { insertSql, MYSQL_MODE, transaction } from "./edit.js";

// Rows for an export must be whole: read them with rowsSql2 and { full: true }. A cut cell from seen() is refused.
function text(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "object") {
    if (v.dbx !== "cell" || v.cut) throw new Error("Only the start of a long value was loaded. Load the rows whole first.");
    return v.text;
  }
  return String(v);
}

// NULL is an empty cell and an empty text is "", so both come back as they were.
export const toCsv = (header, rows, { delimiter = "," } = {}) => {
  const cell = (v) => {
    const s = text(v);
    if (s === null) return "";
    return s === "" || s.includes(delimiter) || /["\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `${[header, ...rows].map((row) => row.map(cell).join(delimiter)).join("\n")}\n`;
};

// options: { delimiter: found by itself when left out (comma, semicolon, tab or |), header: false when the first line is data }
// → { header, rows, delimiter, problems: [{ line, text }] }. An empty cell is NULL, a quoted empty one is "".
// Rows that are too short are filled with NULL and rows that are too long are kept whole; both are told in problems.
export function parseCsvTable(input, { delimiter, header = true } = {}) {
  const s = String(input ?? "").replace(/^\ufeff/, "");
  const d = delimiter ?? guessDelimiter(s);
  const records = [];
  const problems = [];
  let row = [];
  let line = 1;
  let started = 1;
  let i = 0;
  const toEnd = () => { const from = i; while (i < s.length && s[i] !== d && s[i] !== "\n" && s[i] !== "\r") i++; return s.slice(from, i); };
  while (i < s.length) {
    let value;
    if (s[i] === '"') {
      let j = i + 1;
      value = "";
      for (;;) {
        const q = s.indexOf('"', j);
        if (q < 0) { value += s.slice(j); j = s.length; problems.push({ line: started, text: "A quote is opened and never closed." }); break; }
        value += s.slice(j, q);
        j = q + 1;
        if (s[j] !== '"') break;
        value += '"';
        j++;
      }
      i = j;
      for (let k = value.indexOf("\n"); k >= 0; k = value.indexOf("\n", k + 1)) line++;
      const more = toEnd();
      if (more) { value += more; problems.push({ line, text: "There is text after a closing quote." }); }
    } else value = toEnd() || null;
    row.push(value);
    if (s[i] === d) {
      i++;
      if (i < s.length && s[i] !== "\n" && s[i] !== "\r") continue;
      row.push(null); // the line ends with a delimiter
    }
    if (i < s.length) { i += s[i] === "\r" && s[i + 1] === "\n" ? 2 : 1; line++; }
    records.push({ row, line: started });
    row = [];
    started = line;
  }
  const width = records.reduce((n, r) => Math.max(n, r.row.length), 0);
  // A line with nothing on it is no row, except in a table of one column, where it is a NULL.
  const full = records.filter((r) => width === 1 || r.row.length > 1 || r.row[0] !== null);
  const first = header && full.length ? full.shift().row : [];
  const names = Array.from({ length: Math.max(first.length, full.length && !header ? width : 0) }, (_, n) => (first[n] ?? "").trim() || `column_${n + 1}`);
  const taken = new Map();
  const unique = names.map((n) => { const k = n.toLowerCase(); const c = (taken.get(k) ?? 0) + 1; taken.set(k, c); return c > 1 ? `${n}_${c}` : n; });
  const rows = full.map((r) => {
    if (r.row.length !== unique.length && problems.length < 100) problems.push({ line: r.line, text: `This row has ${r.row.length} cell${r.row.length === 1 ? "" : "s"}, not ${unique.length}.` });
    return r.row.length < unique.length ? [...r.row, ...Array(unique.length - r.row.length).fill(null)] : r.row;
  });
  return { header: unique, rows, delimiter: d, problems };
}

function guessDelimiter(s) {
  const lines = s.slice(0, 20000).replace(/"[^"]*"/g, "").split(/\r?\n/).filter(Boolean).slice(0, 10);
  let best = ",";
  let score = 0;
  for (const d of [",", ";", "\t", "|"]) {
    const n = lines.map((l) => l.split(d).length - 1);
    const points = n.length ? Math.min(...n) * 100 + n[0] : 0;
    if (points > score) { best = d; score = points; }
  }
  return best;
}

const isNumberType = (type) => /^(tinyint(?!\(1\))|smallint|mediumint|int|integer|bigint|decimal|numeric|float|double|real|year)\b/i.test(type ?? "") && !/\[\]/.test(type);

// columns: from parseColumns. Numbers and booleans as such, unless JavaScript would round the number: then it is a text.
export function toJson(columns, rows) {
  const value = (c, v) => {
    const s = text(v);
    if (s === null) return "null";
    if (isNumberType(c.type) && /^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) && String(Number(s)) === (s.includes(".") ? s.replace(/\.?0+$/, "") : s)) return s;
    if (/^bool/i.test(c.type ?? "") && /^(true|false)$/.test(s)) return s;
    if (/^jsonb?$/i.test(c.type ?? "")) { try { JSON.parse(s); return s; } catch { /* as a text, then */ } }
    return JSON.stringify(s);
  };
  return rows.length ? `[${rows.map((r) => `\n  {${columns.map((c, i) => `${JSON.stringify(c.name)}: ${value(c, r[i])}`).join(", ")}}`).join(",")}\n]\n` : "[]\n";
}

const asValues = (columns, row) => {
  if (row.length > columns.length) throw new Error(`A row has ${row.length} cells for ${columns.length} columns.`);
  return Object.fromEntries(columns.map((c, i) => [c.name, row[i] ?? null]));
};

// INSERT statements for the clipboard or a file. The values of generated columns are left out.
export function toInsert(engine, table, columns, rows) {
  const lines = rows.map((r) => `${insertSql(engine, table, columns, asValues(columns, r))};`);
  // Texts with a backslash need MySQL to read backslashes the usual way.
  return `${engine === "mysql" && lines.some((l) => l.includes("\\")) ? `${MYSQL_MODE}\n` : ""}${lines.join("\n")}\n`;
}

const TIME = /^\d{4}-\d\d-\d\d[ T]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?/;
const LOOKS = {
  int: (v) => /^-?(0|[1-9]\d{0,8})$/.test(v),
  big: (v) => /^-?(0|[1-9]\d{0,17})$/.test(v),
  num: (v) => /^-?(0|[1-9]\d{0,29})(\.\d{1,30})?$/.test(v),
  bool: (v) => /^(true|false)$/i.test(v),
  date: (v) => realDate(v),
  time: (v) => TIME.test(v) && v.replace(TIME, "") === "" && realDate(v.slice(0, 10)),
  zoned: (v) => TIME.test(v) && /^(Z|[-+]\d\d(:?\d\d)?)$/.test(v.replace(TIME, "")) && realDate(v.slice(0, 10)),
  uuid: (v) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v),
};
const TYPE_NAMES = {
  pg: { int: "integer", big: "bigint", num: "numeric", bool: "boolean", date: "date", time: "timestamp", zoned: "timestamptz", uuid: "uuid", text: "text" },
  mysql: { int: "int", big: "bigint", bool: "tinyint(1)", date: "date", time: "datetime", uuid: "char(36)" },
  sqlite: { int: "INTEGER", big: "INTEGER", num: "NUMERIC", bool: "TEXT", date: "TEXT", time: "TEXT", zoned: "TEXT", uuid: "TEXT", text: "TEXT" },
};

// → [{ type, nullable }] for a new table, from what the values look like. A leading 0 (a post code, a phone number) stays text.
export function guessTypes(rows, engine = "pg") {
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  return Array.from({ length: width }, (_, i) => {
    const there = rows.map((r) => r[i] ?? null).filter((v) => v !== null);
    const nullable = there.length < rows.length;
    const kind = (there.length && Object.keys(LOOKS).find((k) => there.every(LOOKS[k]))) || "text";
    if (TYPE_NAMES[engine][kind]) return { type: TYPE_NAMES[engine][kind], nullable };
    if (kind === "num") {
      const parts = there.map((v) => v.replace("-", "").split("."));
      const scale = parts.reduce((n, p) => Math.max(n, p[1]?.length ?? 0), 0);
      return { type: `decimal(${parts.reduce((n, p) => Math.max(n, p[0].length), 0) + scale + 2},${scale})`, nullable };
    }
    const longest = there.reduce((n, v) => Math.max(n, v.length), 0);
    return { type: longest <= 255 ? "varchar(255)" : longest <= 16000 ? "text" : "mediumtext", nullable };
  });
}

function realDate(v) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(v);
  if (!m || m[1] === "0000") return false;
  const [y, mo, d] = m.slice(1).map(Number);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
}

// Rows from a file into a table, as scripts to run in order: [{ sql, rows: how many rows are in it }]. Each script is all or
// nothing, and there is more than one when the rows don't fit in one command. Then an error leaves the earlier ones saved: say so.
// importScripts gives them one by one, so a view can let the window draw in between.
export function* importScripts(engine, table, columns, rows, { maxLength = 200_000 } = {}) {
  let steps = [];
  let size = 0;
  const script = () => ({ sql: transaction(engine, steps, { table: steps.length > 1 ? table.name : null }), rows: steps.length });
  for (const [n, r] of rows.entries()) {
    let sql;
    try { sql = `${insertSql(engine, table, columns, asValues(columns, r))};`; } catch (e) { throw Object.assign(new Error(`Row ${n + 1}: ${e.message}`), { row: n }); }
    if (steps.length && size + sql.length > maxLength) { yield script(); steps = []; size = 0; }
    steps.push(sql);
    size += sql.length;
  }
  if (steps.length) yield script();
}
export const importSql = (engine, table, columns, rows, options) => [...importScripts(engine, table, columns, rows, options)];
