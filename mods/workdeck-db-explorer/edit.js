// Reading rows for the editor, and saving them. No app imports.
//
// Saving is all or nothing. Each update and delete looks for its row by the whole key and by every value the person saw,
// and must find exactly one. Otherwise the script stops with an error that says which change it was, and the database
// takes everything back: psql and Python end the connection inside the transaction, and so does mysql at its first error.
// The three databases can't raise an error of our own from plain SQL, so the checks make one that carries the text:
//   Postgres: 'DBX_CONFLICT:2:0'::int, MySQL: SET sql_mode = 'DBX_CONFLICT:2:0', SQLite: json_extract('{}', 'DBX_CONFLICT:2:0').
import { CELL_LIMIT, ident, NULL_MARK, parseOutput, ROW_LIMIT } from "./logic.js";
import { lex } from "./lex.js";

export const DEFAULT = Object.freeze({ dbx: "default" }); // as a value in after/values: the column's default
export const NOW = Object.freeze({ dbx: "now" }); // the time on the server
export const DONE = "DBX_SAVED";

// ---------------------------------------------------------------------------
// Values

const NUMERAL = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const HEX = /^0x((?:[0-9a-f]{2})*)$/i;
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

function utf8Hex(text) {
  let out = "";
  for (const ch of text) {
    const c = ch.codePointAt(0);
    const bytes = c < 0x80 ? [c] : c < 0x800 ? [0xc0 | c >> 6, 0x80 | c & 63]
      : c < 0x10000 ? [0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63] : [0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63];
    for (const b of bytes) out += (b < 16 ? "0" : "") + b.toString(16);
  }
  return out;
}

const MYSQL_ESCAPES = { "\\": "\\\\", "'": "''", "\n": "\\n", "\r": "\\r", "\0": "\\0", "\u001a": "\\Z" };

// A text literal that means the same whatever the server's settings. `script`: inside a script that begins with MYSQL_MODE,
// where MySQL's backslashes are known to work. Elsewhere (reads) a text with a backslash goes as its bytes.
export function textLiteral(engine, value, { script = false } = {}) {
  const s = String(value);
  if (LONE.test(s)) throw new Error("The text holds half of a character. Type it again.");
  const plain = `'${s.replace(/'/g, "''")}'`;
  if (engine === "pg") {
    if (s.includes("\0")) throw new Error("Postgres can't store a NUL character in text.");
    return s.includes("\\") ? `E'${s.replace(/\\/g, "\\\\").replace(/'/g, "''")}'` : plain;
  }
  if (engine === "mysql") {
    // The mysql program changes \r\n into \n, so line ends are always written as escapes.
    if (!/[\\\n\r\0\u001a]/.test(s)) return plain;
    return script ? `'${s.replace(/[\\'\n\r\0\u001a]/g, (c) => MYSQL_ESCAPES[c])}'` : `_utf8mb4 X'${utf8Hex(s)}'`;
  }
  return s.includes("\0") ? `CAST(X'${utf8Hex(s)}' AS TEXT)` : plain;
}

// Sets how the rest of a MySQL script is read and checked: backslashes escape, and a value that doesn't fit is an error, not cut.
export const MYSQL_MODE = "SET SESSION sql_mode = CONCAT(REPLACE(@@sql_mode, 'NO_BACKSLASH_ESCAPES', ''), ',STRICT_ALL_TABLES');";

const type = (c) => String(c.type ?? "").toLowerCase();
const isMyBinary = (c) => /^(binary|varbinary|tinyblob|blob|mediumblob|longblob|geometry|point|linestring|polygon|multi\w+|geom\w+|vector)\b/.test(type(c));
const isMyNumber = (c) => /^(tinyint|smallint|mediumint|int|integer|bigint|decimal|numeric|float|double|real|bit|year)\b/.test(type(c));
const isInteger = (engine, c) => (engine === "pg" ? /^(smallint|integer|bigint)$/ : /^(tinyint|smallint|mediumint|int|integer|bigint)\b/).test(type(c));
const isFloat = (c) => /^(float|double|real)\b/.test(type(c));
// Postgres types without = and without an order.
const noOperator = (c) => /^(json|xml|point|line|lseg|box|path|polygon|circle|aclitem|refcursor|txid_snapshot|pg_snapshot)(\[\])?$/.test(type(c));
// Text of these types is never long, and never the NULL mark.
const isShort = (engine, c) => engine !== "sqlite" && !/\[\]/.test(type(c)) && (isInteger(engine, c) || /^(boolean|date|time|timestamp|datetime|uuid|real|double|numeric|decimal|money|interval|year|oid|bit\(1\))/.test(type(c)));

// The rules of SQLite: what a column does with a text that looks like a number.
function affinity(c) {
  const t = String(c.type ?? "").toUpperCase();
  if (t.includes("INT")) return "INTEGER";
  if (/CHAR|CLOB|TEXT/.test(t)) return "TEXT";
  if (t === "" || t.includes("BLOB") || t === "ANY") return "NONE";
  if (/REAL|FLOA|DOUB/.test(t)) return "REAL";
  return "NUMERIC";
}
const canonicalNumber = (v) => /^-?(0|[1-9]\d*)(\.\d+)?$/.test(v) && (v.includes(".") ? v.length < 16 : fitsInt64(v));
function fitsInt64(v) {
  const neg = v.startsWith("-");
  const digits = v.replace(/^[-+]/, "").replace(/^0+(?=\d)/, "");
  const max = neg ? "9223372036854775808" : "9223372036854775807";
  return digits.length < max.length || (digits.length === max.length && digits <= max);
}

const isCell = (v) => v?.dbx === "cell";

// A value to write. before: the old value matters only for SQLite columns without a type.
function newValue(engine, c, v, { update = false } = {}) {
  if (v === null) return "NULL";
  if (v === undefined) throw new Error(`No value for "${c.name}".`);
  if (v === DEFAULT || v?.dbx === "default") return engine === "sqlite" ? (c.default == null ? "NULL" : `(${c.default})`) : "DEFAULT";
  if (v === NOW || v?.dbx === "now") {
    if (engine === "pg") return "now()";
    if (engine === "mysql") return `NOW(${type(c).match(/\((\d)\)/)?.[1] ?? ""})`;
    return affinity(c) === "INTEGER" ? "CAST(strftime('%s', 'now') AS INTEGER)" : /^date$/i.test(c.type) ? "date('now')" : /^time$/i.test(c.type) ? "time('now')" : "datetime('now')";
  }
  if (isCell(v)) {
    if (v.cut) throw new Error(`Only the start of "${c.name}" was loaded. Open the whole value first, so nothing gets lost.`);
    if (engine === "sqlite" && v.blob) return `X'${v.text.slice(2)}'`;
    return newValue(engine, c, v.text, { update });
  }
  if (typeof v === "object") throw new Error(`Not a value for "${c.name}".`);
  const s = String(v);
  if (engine === "mysql") {
    if (isMyBinary(c)) return `X'${HEX.test(s) ? s.slice(2) : utf8Hex(s)}'`;
    if (/^bit\b/.test(type(c))) { if (!/^\d+$/.test(s)) throw new Error(`"${c.name}" takes a whole number.`); return s; }
    if (/^tinyint\(1\)/.test(type(c)) && /^(true|false)$/i.test(s)) return /^t/i.test(s) ? "1" : "0";
    // MySQL would round 1.7 without a word.
    if (isInteger(engine, c) && !/^\s*[-+]?\d+\s*$/.test(s)) throw new Error(`"${c.name}" takes a whole number.`);
    // A number that is no value of the enum would count as its place in the list.
    if (c.options && !c.options.some((o) => o.toLowerCase() === s.toLowerCase())) throw new Error(`"${s}" is not one of the values of "${c.name}".`);
  }
  if (engine === "sqlite") {
    const a = affinity(c);
    if (/BLOB/i.test(c.type ?? "") && HEX.test(s)) return `X'${s.slice(2)}'`;
    if ((a === "INTEGER" || a === "NUMERIC") && /^[-+]?\d+$/.test(s) && !fitsInt64(s)) throw new Error(`The number for "${c.name}" is too large. SQLite would round it.`);
    if (a === "NONE" && canonicalNumber(s)) return update ? `CASE WHEN typeof(${ident(engine, c.name)}) = 'text' THEN '${s}' ELSE ${s} END` : s;
  }
  return textLiteral(engine, s, { script: true });
}

// ---------------------------------------------------------------------------
// Names and matching

export const tableRef = (engine, t) => (engine === "pg" ? `${ident("pg", t.schema || "public")}.${ident("pg", t.name)}` : ident(engine, t.name));

// A column's value as the text the grid shows. ref: the column in SQL.
function shown(engine, c, ref) {
  if (engine === "pg") return `${ref}::text`;
  if (engine === "mysql") {
    if (isMyBinary(c)) return `CONCAT('0x', HEX(${ref}))`;
    return `CAST(${/^bit\b/.test(type(c)) ? `${ref} + 0` : ref} AS CHAR CHARACTER SET utf8mb4)`;
  }
  // SQLite cuts a number to 15 digits; the few that need more get them.
  return `CASE typeof(${ref}) WHEN 'blob' THEN '0x' || hex(${ref}) WHEN 'real' THEN CASE WHEN CAST(CAST(${ref} AS TEXT) AS REAL) = ${ref} THEN CAST(${ref} AS TEXT) ELSE printf('%!.17g', ${ref}) END ELSE CAST(${ref} AS TEXT) END`;
}

const length = (engine, x) => (engine === "mysql" ? `CHAR_LENGTH(${x})` : `length(${x})`);
const left = (engine, x) => (engine === "sqlite" ? `substr(${x}, 1, ${CELL_LIMIT})` : engine === "mysql" ? `LEFT(${x}, ${CELL_LIMIT})` : `left(${x}, ${CELL_LIMIT})`);

// A number that changes with the text: for the part of a cut cell that the person never saw.
const sum = (engine, x) => (engine === "pg" ? `hashtext(${x})` : engine === "mysql" ? `CRC32(${x})` : `dbx_sum(${x})`);

// The column still shows exactly this. MySQL compares bytes, because its collations call A and a the same.
function sameAs(engine, c, ref, v, script) {
  if (v === null) return `${ref} IS NULL`;
  const cell = isCell(v) ? v : { text: String(v) };
  if (typeof v === "object" && !isCell(v)) throw new Error(`Not a loaded value of "${c.name}".`);
  const equal = (x, s) => (engine === "mysql" ? `CAST(${x} AS BINARY) = CAST(${textLiteral(engine, s, { script })} AS BINARY)` : `${x} = ${textLiteral(engine, s, { script })}`);
  const x = shown(engine, c, ref);
  if (cell.cut) return `${equal(left(engine, x), cell.text)} AND ${length(engine, x)} = ${Number(cell.cut)}${cell.sum == null ? "" : ` AND ${sum(engine, x)} = ${Number(cell.sum)}`}`;
  if (isInteger(engine, c) && engine !== "sqlite" && /^-?\d+$/.test(cell.text)) return `${ref} = ${cell.text}`;
  return equal(x, cell.text);
}

// The row by its key: a plain comparison that can use the index, and the exact text.
function keyMatch(engine, columns, key, values, ref, script) {
  if (!key?.length) throw new Error("This table has no key, so its rows can't be told apart.");
  return key.flatMap((name) => {
    const c = columns.find((x) => x.name === name);
    const v = values?.[name];
    if (!c || v === undefined) throw new Error(`The key column "${name}" is missing.`);
    if (isCell(v) && v.cut) throw new Error(`The key "${name}" was not loaded whole.`);
    const r = ref(name);
    const same = sameAs(engine, c, r, v, script);
    if (v === null || same.startsWith(`${r} = `)) return [same];
    const s = isCell(v) ? v.text : String(v);
    if (engine === "pg") return noOperator(c) ? [same] : [`${r} = ${textLiteral(engine, s)}`, same];
    if (engine === "mysql") {
      if (isFloat(c)) return [same];
      if (isMyBinary(c)) return HEX.test(s) ? [`${r} = X'${s.slice(2)}'`, same] : [same];
      if (isMyNumber(c)) return NUMERAL.test(s) ? [`${r} = ${s}`, same] : [same];
      return [`${r} = ${textLiteral(engine, s, { script })}`, same];
    }
    if (isCell(v) && v.blob) return [`${r} = X'${s.slice(2)}'`, same];
    return affinity(c) === "NONE" ? [same] : [`${r} = ${textLiteral(engine, s)}`, same];
  });
}

// The columns that tell rows apart: the primary key, or else the shortest unique index over columns that are never NULL.
// Null: the table is read-only here. indexes: from L.parseIndexes.
export function rowKey(columns, indexes = []) {
  const primary = columns.filter((c) => c.key === "PRI").map((c) => c.name);
  if (primary.length) return primary;
  const fits = (indexes ?? []).filter((x) => /unique/i.test(x.kind ?? "") && !x.partial && x.names?.length
    && x.names.every((n) => n !== null && columns.some((c) => c.name === n && !c.nullable)));
  return fits.map((x) => x.names).sort((a, b) => a.length - b.length)[0] ?? null;
}

// ---------------------------------------------------------------------------
// Reading

// The operators of the filter bar. value: false when it takes none.
export const FILTER_OPS = [
  { op: "is", label: "is", value: true }, { op: "is not", label: "is not", value: true },
  { op: "contains", label: "contains", value: true }, { op: "not contains", label: "does not contain", value: true },
  { op: "starts", label: "starts with", value: true }, { op: "ends", label: "ends with", value: true },
  { op: ">", label: "is more than", value: true }, { op: ">=", label: "is at least", value: true },
  { op: "<", label: "is less than", value: true }, { op: "<=", label: "is at most", value: true },
  { op: "null", label: "is NULL", value: false }, { op: "not null", label: "is not NULL", value: false },
];

const like = (engine, x, before, term, after) => `${x} ${engine === "pg" ? "ILIKE" : "LIKE"} ${textLiteral(engine, before + String(term).replace(/[|%_]/g, "|$&") + after)} ESCAPE '|'`;

function filterSql(engine, columns, f, ref) {
  const c = columns.find((x) => x.name === f.column);
  if (!c) throw new Error(`There is no column "${f.column}".`);
  const r = ref(c.name);
  const x = shown(engine, c, r);
  if (isCell(f.value)) { if (f.value.cut) throw new Error("Only the start of this value was loaded. Open the whole value first."); f = { ...f, value: f.value.text }; }
  const op = f.value === null || f.value === undefined ? { is: "null", "is not": "not null" }[f.op] ?? f.op : f.op;
  if (op === "null") return `${r} IS NULL`;
  if (op === "not null") return `${r} IS NOT NULL`;
  if (op === "contains") return like(engine, x, "%", f.value, "%");
  if (op === "starts") return like(engine, x, "", f.value, "%");
  if (op === "ends") return like(engine, x, "%", f.value, "");
  if (op === "not contains") return `(${r} IS NULL OR NOT (${like(engine, x, "%", f.value, "%")}))`;
  if (!["is", "is not", ">", ">=", "<", "<="].includes(op)) throw new Error(`Not a filter: ${op}`);
  const s = String(f.value);
  let a = r;
  let b = textLiteral(engine, s);
  if (engine === "pg" && noOperator(c)) a = x;
  if (engine === "mysql") {
    if (isMyBinary(c) || /^json/.test(type(c))) a = x;
    else if (isMyNumber(c)) { if (!NUMERAL.test(s.trim())) throw new Error(`"${c.name}" holds numbers. "${s}" is not a number.`); b = s.trim(); if (type(c).startsWith("float")) { a = `CAST(${x} AS DOUBLE)`; } }
  }
  if (engine === "sqlite") {
    if (HEX.test(s) && affinity(c) === "NONE") b = `X'${s.slice(2)}'`;
    else if (affinity(c) === "NONE" && canonicalNumber(s)) b = s;
  }
  if (op === "is") return `${a} = ${b}`;
  if (op === "is not") return engine === "pg" ? `${a} IS DISTINCT FROM ${b}` : engine === "mysql" ? `NOT (${a} <=> ${b})` : `${a} IS NOT ${b}`; // rows without a value count as "is not"
  return `${a} ${op} ${b}`;
}

function whereSql(engine, columns, { search, filters }, ref) {
  const all = (filters ?? []).map((f) => filterSql(engine, columns, f, ref));
  const term = String(search ?? "").trim();
  if (term && columns.length) all.push(`(${columns.map((c) => like(engine, shown(engine, c, ref(c.name)), "%", term, "%")).join(" OR ")})`);
  return all.length ? ` WHERE ${all.join(" AND ")}` : "";
}

const whole = (v, fallback) => { const n = Math.floor(Number(v ?? fallback)); return Number.isFinite(n) && n >= 0 ? n : fallback; };
const inT = (engine) => (name) => `t.${ident(engine, name)}`;

// The rows for the grid. options: { search, filters: [{column, op, value}], sort: [{column, desc}], limit, offset,
//   key: from rowKey (key cells are never cut), full: true: no cell is cut, for an export }.
// Every cell is text. The last column holds the marks: "3c1200:77 " cell 3 is cut, 1200 long, checksum 77, "3b " a blob, "3n " a real text <<NULL>>.
// Read the result with parseRows2, not parseOutput.
export function rowsSql2(engine, table, columns, options = {}) {
  const ref = inT(engine);
  const { sort, limit, offset, full } = options;
  const key = options.key ?? columns.filter((c) => c.key === "PRI").map((c) => c.name);
  const keep = (c) => full || key.includes(c.name) || isShort(engine, c);
  const cells = columns.map((c) => { const x = shown(engine, c, ref(c.name)); return `${keep(c) ? x : left(engine, x)} AS ${ident(engine, c.name)}`; });
  const marks = [];
  columns.forEach((c, i) => {
    const r = ref(c.name);
    const x = shown(engine, c, r);
    if (!keep(c)) marks.push(`CASE WHEN ${length(engine, x)} > ${CELL_LIMIT} THEN ${engine === "mysql" ? `CONCAT('${i}c', ${length(engine, x)}, ':', ${sum(engine, x)}, ' ')` : `'${i}c' || ${length(engine, x)} || ':' || ${sum(engine, x)} || ' '`} ELSE '' END`);
    if (engine !== "mysql" && !isShort(engine, c)) marks.push(`CASE WHEN ${engine === "pg" ? x : r} = '${NULL_MARK}' THEN '${i}n ' ELSE '' END`);
    if (engine === "sqlite") marks.push(`CASE WHEN typeof(${r}) = 'blob' THEN '${i}b ' ELSE '' END`);
  });
  const mark = !marks.length ? "''" : engine === "mysql" ? `CONCAT(${marks.join(", ")}, '')` : marks.join(" || ");
  const order = [];
  for (const s of sort ?? []) {
    const c = columns.find((x) => x.name === s.column);
    if (!c) throw new Error(`There is no column "${s.column}".`);
    order.push(`${engine === "pg" && noOperator(c) ? shown(engine, c, ref(c.name)) : ref(c.name)}${s.desc ? " DESC" : ""}`);
  }
  // The key comes last, so the same row never shows on two pages.
  for (const name of key) if (!(sort ?? []).some((s) => s.column === name)) order.push(ref(name));
  return `SELECT ${[...cells, `${mark} AS dbx_marks`].join(", ")} FROM ${tableRef(engine, table)} AS t${whereSql(engine, columns, options, ref)}`
    + `${order.length ? ` ORDER BY ${order.join(", ")}` : ""} LIMIT ${whole(limit, ROW_LIMIT)}${whole(offset, 0) ? ` OFFSET ${whole(offset, 0)}` : ""}`;
}

// How many rows there are with this search and these filters, for "40 of 40 rows".
export const countSql2 = (engine, table, columns, options = {}) => `SELECT COUNT(*) AS n FROM ${tableRef(engine, table)} AS t${whereSql(engine, columns, options, inT(engine))}`;

// → { header, rows, marks }. marks[row][column index] = { cut: full length, sum: its checksum } and/or { blob: true }; no entry for a plain cell.
export function parseRows2(engine, text, columns) {
  const header = columns.map((c) => c.name);
  const rows = [];
  const marks = [];
  for (const all of parseOutput(engine, text).rows) {
    if (all.length !== header.length + 1) continue; // the last row of an output that was cut off
    const row = all.slice(0, -1);
    const m = {};
    for (const part of (all.at(-1) ?? "").split(" ")) {
      const hit = part.match(/^(\d+)([cbn])(\d*):?(-?\d*)$/);
      if (!hit) continue;
      const i = Number(hit[1]);
      if (hit[2] === "n") row[i] = NULL_MARK;
      if (hit[2] === "c") m[i] = { ...m[i], cut: Number(hit[3]), sum: hit[4] };
      if (hit[2] === "b") m[i] = { ...m[i], blob: true };
    }
    rows.push(row);
    marks.push(m);
  }
  return { header, rows, marks };
}

// What the person saw of one row, as { column: value }: the form changesSql wants for `before` and `key`. A cut cell becomes
// an object that can only be compared: changesSql refuses it as a new value. rowMarks = marks[row].
export const seen = (columns, row, rowMarks) => Object.fromEntries(columns.map((c, i) => [c.name, rowMarks?.[i] && row[i] !== null ? { dbx: "cell", text: row[i], ...rowMarks[i] } : row[i]]));

// The full value of one cell. Read it with parseCell.
export function cellSql(engine, table, key, keyValues, column, columns) {
  const name = typeof column === "string" ? column : column.name;
  const c = columns.find((x) => x.name === name);
  if (!c) throw new Error(`There is no column "${name}".`);
  const ref = inT(engine);
  const x = shown(engine, c, ref(name));
  const flag = (test) => `CASE WHEN ${test} THEN 1 ELSE 0 END`;
  return `SELECT ${flag(`${ref(name)} IS NULL`)} AS dbx_null, ${engine === "sqlite" ? flag(`typeof(${ref(name)}) = 'blob'`) : flag(engine === "mysql" && isMyBinary(c) ? "1 = 1" : "1 = 0")} AS dbx_blob, `
    + `${length(engine, x)} AS dbx_length, ${x} AS v FROM ${tableRef(engine, table)} AS t WHERE ${keyMatch(engine, columns, key, keyValues, ref, false).join(" AND ")} LIMIT 1`;
}

// → { found, value, blob }. found false: the row is gone. Throws when the value is too large to pass through.
export function parseCell(engine, text) {
  const row = parseOutput(engine, text).rows[0];
  if (!row) {
    if (/<row>/.test(text)) throw new Error("This value is too large to open here.");
    return { found: false, value: null, blob: false };
  }
  const [isNull, blob, size, v] = row;
  if (isNull === "1") return { found: true, value: null, blob: false };
  const value = v ?? NULL_MARK; // not NULL, so it is a text that reads <<NULL>>
  if (Number(size) > value.length || (Number(size) !== value.length && [...value].length !== Number(size))) throw new Error("This value is too large to open here.");
  return { found: true, value, blob: blob === "1" };
}

// ---------------------------------------------------------------------------
// Saving

const LINES_FOR = 100; // changes that are written out for reading
const RESERVED = new Set(("all analyse analyze and any array as asc between by case cast check collate column constraint create cross current_date current_time current_timestamp current_user database default "
  + "delete desc distinct do drop else end except exists false fetch for foreign from grant group groups having if in index insert intersect into is join key keys lateral leading left like limit natural not null of offset on only or order "
  + "outer primary range rank references returning right row rows select session_user set show some table then to trailing trigger true union unique update user using values view when where window with").split(" "));

// The same SQL without the quotes that a plain name doesn't need: for reading only.
export function readable(engine, line) {
  let out = "";
  let end = 0;
  for (const t of lex(line, engine)) {
    if (t.type !== "name" || !/^[a-z_][a-z0-9_]*$/.test(t.name) || RESERVED.has(t.name)) continue;
    out += line.slice(end, t.start) + t.name;
    end = t.end;
  }
  return (out + line.slice(end)).replace(/\bpublic\.(?=\S)/, "");
}

// One script that saves all changes or none. key: from rowKey. changes:
//   { type: "update", key: {column: value} as loaded, before: seen(...), after: only the edited columns }
//   { type: "insert", values } (a column that is left out gets its default)
//   { type: "delete", key, before }
// A value is a string, null, DEFAULT, NOW, or an uncut cell of seen(). Throws (with .index) when a value can't be saved.
// → { sql, lines: [{ text, tone }] }; lines are for reading: shorter, without the checks. tone: dim, plain, edit, add, drop.
// Deletes run first, then updates, then inserts, so a new row can take over a unique value.
export function changesSql(engine, table, columns, key, changes) {
  const name = tableRef(engine, table);
  const ref = engine === "sqlite" ? (n) => `${ident(engine, table.name)}.${ident(engine, n)}` : (n) => ident(engine, n); // with its table: SQLite takes a "name" it doesn't know for a text
  const col = (n) => { const c = columns.find((x) => x.name === n); if (!c) throw new Error(`There is no column "${n}".`); return c; };
  const steps = [];
  const lines = [];
  let told = 0;
  const say = (text, tone) => { if (told <= LINES_FOR) lines.push({ text: readable(engine, text.length > 300 ? `${text.slice(0, 300)}…` : text), tone }); };
  const short = (text) => (text.length > 120 ? `${text.slice(0, 120)}…` : text);

  const where = (change) => {
    const match = keyMatch(engine, columns, key, change.key, ref, true);
    for (const [n, v] of Object.entries(change.before ?? {})) if (!key.includes(n)) match.push(sameAs(engine, col(n), ref(n), v, true));
    return match.join(" AND ");
  };
  const whereText = (change) => `  WHERE ${key.map((n) => { const v = change.key[n]; const s = isCell(v) ? v.text : v; return s === null ? `${ident(engine, n)} IS NULL` : `${ident(engine, n)} = ${isInteger(engine, col(n)) && /^-?\d+$/.test(s) ? s : short(textLiteral(engine, s, { script: true }))}`; }).join(" AND ")};`;

  // The statement, which must hit exactly one row.
  const guarded = (index, statement, match) => {
    const mark = `DBX_CONFLICT:${index}:`;
    if (engine === "pg") steps.push(`WITH dbx AS (${statement} WHERE ${match} RETURNING 1) SELECT CASE count(*) WHEN 1 THEN 1 ELSE ('${mark}' || count(*))::int END AS dbx FROM dbx;`);
    else if (engine === "sqlite") steps.push(`${statement} WHERE ${match};`, `SELECT CASE changes() WHEN 1 THEN 1 ELSE json_extract('{}', '${mark}' || changes()) END AS dbx;`);
    else {
      // MySQL counts only rows that really change, so the row is found and locked first.
      steps.push(`SELECT COUNT(*) INTO @dbx FROM ${name} WHERE ${match} FOR UPDATE;`, `SET SESSION sql_mode = IF(@dbx = 1, @@sql_mode, CONCAT('${mark}', @dbx));`, `${statement} WHERE ${match};`);
    }
  };

  const run = { delete: [], update: [], insert: [] };
  changes.forEach((c, index) => { if (!run[c.type]) throw new Error(`Not a change: ${c.type}`); run[c.type].push([c, index]); });
  for (const [change, index] of [...run.delete, ...run.update, ...run.insert]) {
    told++;
    try {
      if (change.type === "delete") {
        guarded(index, `DELETE FROM ${name}`, where(change));
        say(`DELETE FROM ${name}`, "drop");
        say(whereText(change), "plain");
      } else if (change.type === "update") {
        const set = Object.entries(change.after ?? {}).map(([n, v]) => {
          const c = col(n);
          if (/generated/i.test(c.extra) && !/default_generated/i.test(c.extra)) throw new Error(`"${n}" is worked out by the database and can't be changed.`);
          return `${ident(engine, n)} = ${newValue(engine, c, v, { update: true })}`;
        });
        if (!set.length) continue;
        guarded(index, `UPDATE ${name} SET ${set.join(", ")}`, where(change));
        say(`UPDATE ${name}`, "plain");
        set.forEach((s, i) => say(`  ${i ? "    " : "SET "}${short(s)}${i < set.length - 1 ? "," : ""}`, "edit"));
        say(whereText(change), "plain");
      } else {
        const sql = insertSql(engine, table, columns, change.values);
        steps.push(`${sql};`);
        const at = sql.indexOf(" VALUES (");
        if (at > 0 && !sql.startsWith(`INSERT INTO ${name} () `)) { say(sql.slice(0, at), "add"); say(`  ${sql.slice(at + 1)};`, "add"); } else say(`${sql};`, "add");
      }
    } catch (e) { e.index = index; throw e; }
  }
  if (told > LINES_FOR) lines.push({ text: `-- and ${told - LINES_FOR} more changes`, tone: "dim" });
  lines.unshift({ text: "BEGIN;", tone: "dim" }, ...(run.delete.length + run.update.length ? [{ text: "-- Each row must still hold the values you saw. If one doesn't, nothing is saved.", tone: "dim" }] : []));
  lines.push({ text: "COMMIT;", tone: "dim" });
  return { sql: transaction(engine, steps, { table: steps.length > 1 && changes.length > 1 ? table.name : null }), lines };
}

export function insertSql(engine, table, columns, values) {
  const given = columns.filter((c) => Object.hasOwn(values ?? {}, c.name) && !(/generated/i.test(c.extra) && !/default_generated/i.test(c.extra))
    && values[c.name] !== DEFAULT && values[c.name]?.dbx !== "default");
  for (const n of Object.keys(values ?? {})) if (!columns.some((c) => c.name === n)) throw new Error(`There is no column "${n}".`);
  const name = tableRef(engine, table);
  if (!given.length) return `INSERT INTO ${name}${engine === "mysql" ? " () VALUES ()" : " DEFAULT VALUES"}`;
  // Without OVERRIDING, Postgres refuses a number for an identity column.
  const own = engine === "pg" && given.some((c) => /identity/i.test(c.extra)) ? " OVERRIDING SYSTEM VALUE" : "";
  return `INSERT INTO ${name} (${given.map((c) => ident(engine, c.name)).join(", ")})${own} VALUES (${given.map((c) => newValue(engine, c, values[c.name])).join(", ")})`;
}

// Statements in one transaction, with a last line that proves the end was reached. table: for MySQL, refuse a table whose
// storage engine (MyISAM) has no transactions, because half of the changes would stay after an error.
export function transaction(engine, steps, { table = null } = {}) {
  const done = `SELECT '${DONE}' AS dbx;`;
  if (engine === "pg") return ["BEGIN;", "SET LOCAL lock_timeout = '10s';", ...steps, "COMMIT;", done].join("\n");
  if (engine === "sqlite") return ["PRAGMA foreign_keys = ON;", "BEGIN IMMEDIATE;", ...steps, "COMMIT;", done].join("\n");
  const check = table === null ? [] : [
    `SELECT COUNT(*) INTO @dbx FROM information_schema.tables t JOIN information_schema.engines e ON e.engine = t.engine WHERE t.table_schema = DATABASE() AND t.table_name = ${textLiteral("mysql", table, { script: true })} AND e.transactions = 'YES';`,
    "SET SESSION sql_mode = IF(@dbx = 1, @@sql_mode, 'DBX_NO_TRANSACTION');"];
  return [MYSQL_MODE, "SET SESSION innodb_lock_wait_timeout = 10, lock_wait_timeout = 10;", ...check, "START TRANSACTION;", ...steps, "COMMIT;", done].join("\n");
}

// Did the script reach its end? Ask after every run of a script from this file, ddl.js or importSql. No error text is not
// enough: a lost connection, or a command too long to start, says nothing that runSql takes for an error.
export function wasSaved(engine, stdout) {
  if (engine === "mysql") return parseOutput("mysql", String(stdout ?? "")).rows.at(-1)?.[0] === DONE;
  return new RegExp(`(^|\\n)${DONE}\\s*$`).test(String(stdout ?? ""));
}

// The change that found no row or too many: { index: its place in `changes`, reason, found }. Null for any other error.
// reason: "changed" (found 0: someone changed or deleted the row) or "many" (the key is not unique).
export function conflictOf(_engine, errorText) {
  const m = String(errorText ?? "").match(/DBX_CONFLICT:(\d+):(\d+)/);
  return m ? { index: Number(m[1]), reason: m[2] === "0" ? "changed" : "many", found: Number(m[2]) } : null;
}

// Some errors in plain words; others as they are.
export function explainError(_engine, errorText) {
  const s = String(errorText ?? "");
  if (/DBX_NO_TRANSACTION/.test(s)) return "This table's storage engine has no transactions, so several changes can't be saved together. Save them one at a time.";
  if (/lock timeout|Lock wait timeout|database is locked/i.test(s)) return "Someone else is changing this table. Nothing was saved. Try again in a moment.";
  return s;
}
