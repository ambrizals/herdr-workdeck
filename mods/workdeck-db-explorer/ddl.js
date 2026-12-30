// SQL that changes the shape of a database: columns, tables, types, views. No app imports.
//
// Every function gives { sql, lines: [{ text, tone }], warnings: [{ tone, title, text }], atomic }.
// sql is one script for runSql with { readOnly: false }; ask wasSaved() afterwards. lines are the same statements for reading
// (without needless quotes and without the checks); tone: dim, plain, edit, add, drop. warnings: tone danger (data is lost),
// warn (it can fail, or others have to wait) or note. atomic: all of it or nothing.
// They throw with a plain message when something can't be done or a type or default isn't safe to put into SQL.
import { ident, splitStatements } from "./logic.js";
import { DONE, MYSQL_MODE, readable, tableRef, textLiteral, transaction } from "./edit.js";
import { lex, statements } from "./lex.js";

export const COLUMN_TYPES = {
  pg: ["integer", "bigint", "smallint", "text", "varchar(255)", "boolean", "timestamp", "timestamptz", "date", "time", "numeric(10,2)", "double precision", "uuid", "jsonb", "json", "bytea", "text[]"],
  mysql: ["int", "bigint", "smallint", "tinyint(1)", "varchar(255)", "text", "mediumtext", "datetime", "timestamp", "date", "time", "decimal(10,2)", "double", "json", "blob", "enum('a','b')"],
  sqlite: ["INTEGER", "TEXT", "REAL", "BLOB", "NUMERIC"],
};

const lit = (engine, v) => textLiteral(engine, v, { script: true });
const list = (engine, names) => names.map((n) => ident(engine, n)).join(", ");
const count = (n) => (n == null ? "all rows" : `${Number(n).toLocaleString("en-US")} row${Number(n) === 1 ? "" : "s"}`);
const same = (engine, a, b) => (engine === "pg" ? a === b : a.toLowerCase() === b.toLowerCase());
const only = (engine, wanted, what) => { if (engine !== wanted) throw new Error(`${{ pg: "Postgres", mysql: "MySQL", sqlite: "SQLite" }[engine]} has no ${what}.`); };
function nameOf(name, what = "name") {
  const n = String(name ?? "");
  if (!n.trim()) throw new Error(`Enter a ${what}.`);
  if (/[\0]/.test(n)) throw new Error(`A ${what} may not hold a NUL character.`);
  return n;
}

// Statements → the result. A step is { sql, tone } or { head, body, tone } (two lines), and { sql, hidden: true } for a check.
function result(engine, steps, warnings = [], { script } = {}) {
  const real = steps.filter(Boolean);
  const text = (s) => (s.sql ?? `${s.head} ${s.body}`) + (s.end === "" ? "" : ";");
  const lines = [];
  for (const s of real) {
    if (s.hidden) continue;
    const parts = s.lines ?? (s.head ? [{ text: s.head, tone: "plain" }, ...`${s.body};`.split("\n").map((t) => ({ text: `  ${t}`, tone: s.tone ?? "plain" }))] : text(s).split("\n").map((t) => ({ text: t, tone: s.tone ?? "plain" })));
    for (const p of parts) lines.push({ text: readable(engine, p.text), tone: p.tone });
  }
  let sql;
  const changes = real.filter((s) => !s.hidden && s.tone !== "dim").length;
  if (script) sql = script(real.map(text));
  else if (engine === "mysql") sql = [MYSQL_MODE, "SET SESSION lock_wait_timeout = 10;", ...real.map(text), `SELECT '${DONE}' AS dbx;`].join("\n");
  else sql = transaction(engine, real.map(text));
  // MySQL ends the transaction at every such statement, so only a single one is all or nothing.
  const atomic = engine !== "mysql" || changes <= 1;
  if (engine !== "mysql") { lines.unshift({ text: "BEGIN;", tone: "dim" }); lines.push({ text: "COMMIT;", tone: "dim" }); }
  return { sql, lines, warnings, atomic };
}

// ---------------------------------------------------------------------------
// Text a person types that is SQL by nature: types and defaults

function checked(engine, text, what) {
  const s = String(text ?? "").trim();
  if (!s) throw new Error(`Enter a ${what}.`);
  // Postgres reads a backslash by a server setting; MYSQL_MODE fixes it for MySQL.
  const ways = engine === "sqlite" ? [false] : engine === "mysql" ? [true] : [false, true];
  let tokens;
  for (const backslash of ways) {
    tokens = lex(s, engine, backslash);
    let open = 0;
    for (const t of tokens) {
      if (["end", "client", "comment"].includes(t.type) || t.open || t.text === "\\") throw new Error(`Not a valid ${what}: ${s}`);
      if (t.text === "(") open++;
      if (t.text === ")") open--;
      if (open < 0) throw new Error(`Not a valid ${what}: ${s}`);
      if (t.text === "," && open === 0) throw new Error(`Not a valid ${what}: ${s}`);
    }
    if (open) throw new Error(`Not a valid ${what}: ${s}`);
  }
  // The comma or the end of a string must not depend on a server setting.
  if (ways.length === 2 && lex(s, engine, false).length !== lex(s, engine, true).length) throw new Error(`Not a valid ${what}: ${s}`);
  return { s, tokens };
}

const NOT_IN_TYPE = new Set(["not", "null", "default", "using", "primary", "references", "check", "unique", "generated", "constraint", "add", "drop", "alter", "comment", "after", "first", "auto_increment", "select"]);
export function safeType(engine, type) {
  if (engine === "sqlite" && !String(type ?? "").trim()) return "";
  const { s, tokens } = checked(engine, type, "type");
  for (const t of tokens) {
    if (t.type === "op" && !"(),.[]".includes(t.text)) throw new Error(`Not a valid type: ${s}`);
    if (t.word && NOT_IN_TYPE.has(t.word)) throw new Error(`Not a valid type: ${s}`);
    if (t.type === "string" && (engine !== "mysql" || !/^(enum|set)\b/i.test(s))) throw new Error(`Not a valid type: ${s}`);
  }
  if (!["word", "name"].includes(tokens[0].type)) throw new Error(`Not a valid type: ${s}`);
  return s;
}

export const safeExpression = (engine, text) => checked(engine, text, "default").s;

const PLAIN_DEFAULT = /^([-+]?[\d.]+(e[-+]?\d+)?|true|false|null|[bex]?'(?:[^'\\]|''|\\.)*'|(current_timestamp|now)(\(\d?\))?|localtimestamp(\(\d?\))?)$/i;
function defaultText(engine, c) {
  const s = safeExpression(engine, c.default);
  if (engine === "mysql") return PLAIN_DEFAULT.test(s) && !/^(tiny|medium|long)?(text|blob)\b|^json|^geom|^point/i.test(c.type) || /^\(.*\)$/s.test(s) ? s : `(${s})`;
  // SQLite takes a bare word for a text, and an expression only between brackets.
  if (engine === "sqlite") return PLAIN_DEFAULT.test(s) && !/^(now|localtimestamp)/i.test(s) && !/\($/.test(s) || /^current_(time|date|timestamp)$/i.test(s) || /^\(.*\)$/s.test(s) ? s : `(${s})`;
  return s;
}

// ---------------------------------------------------------------------------
// Columns

const isGenerated = (c) => Boolean(c.generated) || (/generated/i.test(c.extra ?? "") && !/default_generated/i.test(c.extra ?? ""));
const isAuto = (c) => Boolean(c.auto) || /auto_increment/i.test(c.extra ?? "") || (/^identity$/i.test(c.extra ?? "") && !c.was);
const textual = (type) => /^(character|char|varchar|bpchar|text|citext|name|tinytext|mediumtext|longtext|clob|nchar|nvarchar|enum|set)\b/i.test(type ?? "");

// The part after the name: type, NULL, default and the rest.
function columnBody(engine, c, { inlineKey = false, collation = true } = {}) {
  const type = safeType(engine, c.type);
  const out = [type];
  const serial = engine === "pg" && /^(small|big)?serial$/i.test(type);
  if (collation && c.collation && textual(type)) out.push(`COLLATE ${engine === "mysql" ? ident("mysql", c.collation) : c.collation}`);
  if (isGenerated(c)) {
    if (!c.generated || c.generated === "?") throw new Error(`"${c.name}" is worked out from other columns. Change it in the SQL tab.`);
    out.push(`GENERATED ALWAYS AS (${safeExpression(engine, c.generated)})${/virtual/i.test(c.extra ?? "") ? " VIRTUAL" : " STORED"}`);
  }
  if (engine === "pg" && isAuto(c) && !serial) out.push("GENERATED BY DEFAULT AS IDENTITY");
  if (!c.nullable && !(inlineKey && engine !== "mysql")) out.push("NOT NULL");
  else if (engine === "mysql" && c.nullable && !isGenerated(c)) out.push("NULL");
  if (c.default != null && String(c.default).trim() !== "" && !isGenerated(c) && !isAuto(c) && !serial) out.push(`DEFAULT ${defaultText(engine, c)}`);
  if (engine === "mysql") {
    const update = (c.extra ?? "").match(/on update (current_timestamp(\(\d?\))?)/i);
    if (update && /^(timestamp|datetime)/i.test(type)) out.push(`ON UPDATE ${update[1]}`);
    if (isAuto(c)) out.push("AUTO_INCREMENT");
    if (/invisible/i.test(c.extra ?? "")) out.push("INVISIBLE");
  }
  if (inlineKey) out.push("PRIMARY KEY");
  if (engine === "mysql" && c.comment) out.push(`COMMENT ${lit("mysql", c.comment)}`);
  return out.join(" ");
}

const ACTIONS = { "no action": "NO ACTION", restrict: "RESTRICT", cascade: "CASCADE", "set null": "SET NULL", "set default": "SET DEFAULT" };
function linkSql(engine, fk) {
  const action = (word, v) => {
    if (!v) return "";
    const a = ACTIONS[String(v).toLowerCase()];
    if (!a) throw new Error(`Not a rule for a link: ${v}`);
    return a === "NO ACTION" ? "" : ` ON ${word} ${a}`;
  };
  if (!fk.columns?.length) throw new Error("Choose a column for the link.");
  return `${fk.name ? `CONSTRAINT ${ident(engine, fk.name)} ` : ""}FOREIGN KEY (${list(engine, fk.columns)}) REFERENCES ${tableRef(engine, { schema: fk.toSchema, name: nameOf(fk.toTable, "table to link to") })}`
    + `${fk.toColumns?.length ? ` (${list(engine, fk.toColumns)})` : ""}${action("DELETE", fk.onDelete)}${action("UPDATE", fk.onUpdate)}`;
}

const indexName = (table, x) => x.name || `${table.name}_${x.columns.join("_")}_${x.unique ? "key" : "idx"}`.slice(0, 60);
function indexSql(engine, table, x) {
  if (!x.columns?.length) throw new Error("Choose a column for the index.");
  return `CREATE ${x.unique ? "UNIQUE " : ""}INDEX ${ident(engine, indexName(table, x))} ON ${tableRef(engine, table)} (${list(engine, x.columns)})`;
}

// Renames that may form a chain or a ring (a to b, b to a), in an order that never meets a taken name.
function renameOrder(engine, pairs) {
  const left = pairs.map((p) => ({ ...p }));
  const out = [];
  let n = 0;
  while (left.length) {
    const i = left.findIndex((p) => !left.some((o) => o !== p && same(engine, o.from, p.to)));
    if (i >= 0) { out.push(left.splice(i, 1)[0]); continue; }
    const p = left[0];
    const temp = `dbx_tmp_${n++}`;
    out.push({ from: p.from, to: temp });
    p.from = temp;
  }
  return out;
}

// What a type is about, to say honestly what a change of type does.
function classOf(engine, type) {
  const t = String(type ?? "").toLowerCase();
  const size = Number(t.match(/\((\d+)/)?.[1] ?? 0) || null;
  const scale = Number(t.match(/,\s*(\d+)\)/)?.[1] ?? 0);
  const rank = { tinyint: 1, smallint: 2, int2: 2, mediumint: 3, integer: 4, int: 4, int4: 4, bigint: 8, int8: 8 };
  const word = t.match(/^\w+/)?.[0] ?? "";
  if (t.includes("[]")) return { kind: "array" };
  if (rank[word]) return { kind: "int", size: rank[word] };
  if (/^(numeric|decimal)/.test(t)) return { kind: "decimal", size, scale };
  if (/^(real|double|float)/.test(t)) return { kind: "float", size: /^(real|float\b(?!8))/.test(t) ? 4 : 8 };
  if (/^(varchar|character varying|char|character|text|citext|clob|tinytext|mediumtext|longtext)/.test(t)) return { kind: "text", size: size ?? ({ tinytext: 255, text: engine === "mysql" ? 65535 : null }[word] ?? null) };
  if (/^timestamp|^datetime/.test(t)) return { kind: "timestamp" };
  if (/^(date|time|boolean|bool|uuid|jsonb?|bytea|blob|enum)/.test(t)) return { kind: word === "bool" ? "boolean" : word };
  return { kind: t };
}

function typeWarnings(engine, c, was, rows) {
  const a = classOf(engine, was.type);
  const b = classOf(engine, c.type);
  const out = [];
  const name = c.name;
  const wider = a.kind === "text" && b.kind === "text" && (b.size == null || (a.size != null && b.size >= a.size));
  if (engine === "sqlite") {
    if (a.kind !== b.kind) out.push({ tone: "warn", title: `${name} becomes ${c.type}`, text: "SQLite converts the values it can. The others stay as they are." });
    return out;
  }
  if ((["decimal", "float"].includes(a.kind) && b.kind === "int") || (a.kind === "decimal" && b.kind === "decimal" && b.size != null && b.scale < (a.scale ?? 0)) || (a.kind === "timestamp" && ["date", "time"].includes(b.kind)) || (a.kind === "decimal" && b.kind === "float") || (a.kind === "float" && b.kind === "float" && b.size < a.size)) {
    out.push({ tone: "danger", title: `${name} loses ${a.kind === "timestamp" ? (b.kind === "date" ? "the time of day" : "the date") : "decimals"} in ${count(rows)}`, text: `Changing ${was.type} to ${c.type} rounds or cuts the values. This can't be undone.` });
  } else if (a.kind === "text" && b.kind === "text") {
    if (!wider) out.push({ tone: "warn", title: `${name} may hold ${b.size} characters at most`, text: "If one value is longer, nothing is saved." });
  } else if (a.kind !== b.kind && b.kind !== "text") {
    out.push({ tone: "warn", title: `Every value of ${name} is converted to ${c.type}`, text: "If one value can't be converted, nothing is saved." });
  } else if (a.kind === "int" && b.kind === "int" && b.size < a.size) {
    out.push({ tone: "warn", title: `${name} gets a smaller type`, text: "If one number doesn't fit, nothing is saved." });
  } else if (b.kind === "text" && b.size) out.push({ tone: "warn", title: `${name} may hold ${b.size} characters at most`, text: "If one value is longer, nothing is saved." });
  if (!(engine === "pg" && (wider || (a.kind === "decimal" && b.kind === "decimal" && (b.size == null || (b.size >= a.size && b.scale === a.scale)))))) {
    out.push({ tone: "note", title: `${engine === "pg" ? "Postgres" : "MySQL"} writes the whole table again`, text: engine === "pg" ? "Others can't read or change it until that is done." : "Others can't change it until that is done." });
  }
  return out;
}

// How Postgres gets from the old type to the new one. Not everything goes through ::type, because an explicit cast to
// varchar(n) or bit(n) cuts a longer value without an error; without USING it is refused.
function usingSql(c, was) {
  const a = classOf("pg", was.type).kind;
  const b = classOf("pg", c.type).kind;
  const group = (k) => (["int", "decimal", "float"].includes(k) ? "number" : ["timestamp", "date", "time"].includes(k) ? "time" : k);
  if (b === "text" || /^bit\b/i.test(c.type) || isGenerated(was) || (group(a) === group(b) && ["number", "time"].includes(group(a)))) return "";
  const known = ["text", "int", "decimal", "float", "timestamp", "date", "time", "boolean", "uuid", "json", "jsonb", "bytea", "array"];
  return ` USING ${ident("pg", c.name)}::${known.includes(a) ? "" : "text::"}${c.type}`;
}

// before: the columns now (parseColumns). after: as they should be, in order. A kept column has `was` = its old name, a new one
// has none, a missing one is dropped. `default` is SQL text ('pending' with its quotes, 10, now()) or null. key "PRI": in the
// primary key. auto: true: a new column that numbers itself.
// options: indexes: { add: [{ name, columns, unique }], drop: [from parseIndexes] },
//   foreignKeys: { add: [{ name, columns, toSchema, toTable, toColumns, onDelete, onUpdate }], drop: [{ name, columns, toTable }] },
//   rows: the number of rows, existingIndexes: all of parseIndexes (names the primary key, and what else a drop takes along),
//   source: parseSource(...) (SQLite needs it).
export function columnChangesSql(engine, table, before, after, options = {}) {
  const adds = { indexes: options.indexes?.add ?? [], links: options.foreignKeys?.add ?? [] };
  const drops = { indexes: options.indexes?.drop ?? [], links: options.foreignKeys?.drop ?? [] };
  const old = new Map(before.map((c) => [c.name, c]));
  if (!after.length) throw new Error("A table needs at least one column.");
  const names = new Set();
  for (const c of after) {
    nameOf(c.name, "column name");
    const n = engine === "pg" ? c.name : c.name.toLowerCase();
    if (names.has(n)) throw new Error(`There are two columns named "${c.name}".`);
    names.add(n);
    if (c.was != null && !old.has(c.was)) throw new Error(`There is no column "${c.was}" any more. Load the table again.`);
  }
  const kept = after.filter((c) => c.was != null).map((c) => ({ c, was: old.get(c.was) }));
  if (new Set(kept.map((k) => k.c.was)).size !== kept.length) throw new Error("One column stands twice in the list.");
  const fresh = after.filter((c) => c.was == null);
  const dropped = before.filter((c) => !kept.some((k) => k.was === c));
  const key = (cols) => cols.filter((c) => c.key === "PRI");
  const newKey = key(after);
  const keyChanged = key(before).map((c) => c.name).join("\0") !== newKey.map((c) => c.was ?? `\0new ${c.name}`).join("\0");
  const norm = (v) => (v == null || String(v).trim() === "" ? null : String(v).trim());
  const diff = kept.map(({ c, was }) => ({
    c, was, renamed: c.name !== was.name, type: norm(c.type) !== norm(was.type), nullable: Boolean(c.nullable) !== Boolean(was.nullable) && c.key !== "PRI",
    default: norm(c.default) !== norm(was.default), comment: (c.comment ?? "") !== (was.comment ?? ""),
  }));
  const plan = { engine, table, before, after, kept, fresh, dropped, diff, key: { before: key(before), after: newKey, changed: keyChanged }, adds, drops, options };

  const warnings = [];
  if (dropped.length) {
    const more = fresh.length || adds.indexes.length || adds.links.length || diff.some((d) => d.renamed || d.type || d.nullable || d.default || d.comment);
    const others = more && !diff.some((d) => d.type && typeWarnings(engine, d.c, d.was).some((w) => w.tone === "danger")) ? "The other changes keep your data." : "";
    for (const c of dropped) {
      const taken = (options.existingIndexes ?? []).filter((x) => x.names?.includes(c.name) && !x.primary && !drops.indexes.some((d) => d.name === x.name)).map((x) => x.name);
      warnings.push({ tone: "danger", title: `Dropping ${c.name} deletes its values in ${count(options.rows)}`, text: ["This can't be undone.", taken.length && engine !== "mysql" ? `The index ${taken.join(", ")} goes with it.` : "", others].filter(Boolean).join(" ") });
    }
  }
  for (const d of diff) {
    if (d.type) { safeType(engine, d.c.type); warnings.push(...typeWarnings(engine, d.c, d.was, options.rows)); }
    if (d.nullable && !d.c.nullable) warnings.push({ tone: "warn", title: `${d.c.name} must have a value in every row`, text: "If one row has none, nothing is saved." });
    if (d.renamed) warnings.push({ tone: "note", title: `${d.was.name} becomes ${d.c.name}`, text: engine === "mysql" ? `Views, triggers and code that say ${d.was.name} stop working.` : `Views follow by themselves. Code that says ${d.was.name} will not.` });
  }
  if (options.rows !== 0) {
    for (const c of fresh) {
      if (c.nullable || norm(c.default) || isAuto(c) || isGenerated(c) || /serial$/i.test(c.type)) continue;
      warnings.push(engine === "mysql" ? { tone: "warn", title: `${c.name} has no default`, text: "MySQL fills it with 0 or an empty text in the rows that are there." }
        : { tone: "warn", title: `${c.name} needs a default`, text: "The rows that are there would have no value, so nothing would be saved." });
    }
  }
  if (plan.key.changed && plan.key.before.length) warnings.push({ tone: "warn", title: "The primary key changes", text: "Every row needs its own value there. Links from other tables to the old key make this fail." });

  if (engine === "mysql") return mysqlColumns(plan, warnings);
  if (engine === "sqlite") return sqliteColumns(plan, warnings);
  return pgColumns(plan, warnings);
}

function pgColumns({ table, before, after, kept, fresh, dropped, diff, key, adds, drops, options }, warnings) {
  const T = tableRef("pg", table);
  const n = (x) => ident("pg", x);
  const steps = [];
  const alter = (body, tone = "edit") => steps.push({ head: `ALTER ${table.kind === "foreign" ? "FOREIGN TABLE" : "TABLE"} ${T}`, body, tone });
  for (const f of drops.links) alter(`DROP CONSTRAINT ${n(nameOf(f.name))}`, "drop");
  for (const x of drops.indexes) {
    if (x.constraint) alter(`DROP CONSTRAINT ${n(x.name)}`, "drop");
    else steps.push({ sql: `DROP INDEX ${n(table.schema || "public")}.${n(x.name)}`, tone: "drop" });
  }
  if (key.changed && key.before.length) {
    const name = (options.existingIndexes ?? []).find((x) => x.primary)?.name ?? options.primaryKeyName ?? `${table.name}_pkey`;
    alter(`DROP CONSTRAINT ${n(name)}`, "drop");
  }
  for (const c of dropped) alter(`DROP COLUMN ${n(c.name)}`, "drop");
  for (const r of renameOrder("pg", diff.filter((d) => d.renamed).map((d) => ({ from: d.was.name, to: d.c.name })))) alter(`RENAME COLUMN ${n(r.from)} TO ${n(r.to)}`);
  for (const d of diff) {
    const { c, was } = d;
    const col = `ALTER COLUMN ${n(c.name)}`;
    if (d.type) {
      if (/^(small|big)?serial$/i.test(c.type)) throw new Error("serial is only for a new column. Use integer or bigint.");
      // A default is an expression of the old type: take it off, and put it on again for the new one.
      if (was.default != null) alter(`${col} DROP DEFAULT`);
      alter(`${col} TYPE ${safeType("pg", c.type)}${was.collation && textual(c.type) ? ` COLLATE ${was.collation}` : ""}${usingSql(c, was)}`);
      const seq = String(was.default ?? "").match(/^nextval\('((?:"(?:[^"']|"")+"|\w+)(?:\.(?:"(?:[^"']|"")+"|\w+))?)'::regclass\)$/);
      if (seq && /^(bigint|int8)$/i.test(c.type)) steps.push({ sql: `ALTER SEQUENCE ${seq[1]} AS bigint`, tone: "edit" });
    }
    const wanted = c.default == null || !String(c.default).trim() ? null : safeExpression("pg", c.default);
    if (wanted !== null && (d.default || d.type)) alter(`${col} SET DEFAULT ${d.type && !d.default ? wanted.replace(/^('(?:[^']|'')*')::[\w ".(),]+$/, "$1") : wanted}`);
    else if (wanted === null && d.default && !d.type) alter(`${col} DROP DEFAULT`);
    if (d.nullable) alter(`${col} ${c.nullable ? "DROP" : "SET"} NOT NULL`);
  }
  for (const c of fresh) alter(`ADD COLUMN ${n(c.name)} ${columnBody("pg", { ...c, nullable: c.nullable && c.key !== "PRI" })}`, "add");
  if (key.changed && key.after.length) alter(`ADD PRIMARY KEY (${list("pg", key.after.map((c) => c.name))})`, "add");
  for (const x of adds.indexes) steps.push({ sql: indexSql("pg", table, x), tone: "add" });
  for (const f of adds.links) alter(`ADD ${linkSql("pg", { ...f, toSchema: f.toSchema || table.schema })}`, "add");
  for (const c of [...diff.filter((d) => d.comment).map((d) => d.c), ...fresh.filter((c) => c.comment)]) steps.push({ sql: `COMMENT ON COLUMN ${T}.${n(c.name)} IS ${c.comment ? lit("pg", c.comment) : "NULL"}`, tone: "edit" });
  const order = kept.map((k) => before.indexOf(k.was));
  const lastOld = after.findLastIndex((c) => c.was != null);
  if (order.some((x, i) => i && x < order[i - 1]) || after.slice(0, lastOld).some((c) => c.was == null)) {
    warnings.push({ tone: "note", title: "The order of the columns stays", text: "Postgres can't move a column. A new one always comes last." });
  }
  return result("pg", steps, warnings);
}

// One ALTER TABLE for everything: MySQL carries out one statement as a whole or not at all.
function mysqlColumns({ table, before, after, dropped, diff, key, adds, drops }, warnings) {
  const n = (x) => ident("mysql", x);
  const parts = [];
  const add = (text, tone = "edit") => parts.push({ text, tone });
  for (const f of drops.links) add(`DROP FOREIGN KEY ${n(nameOf(f.name))}`, "drop");
  for (const x of drops.indexes) add(x.primary ? "DROP PRIMARY KEY" : `DROP INDEX ${n(x.name)}`, "drop");
  if (key.changed && key.before.length && !drops.indexes.some((x) => x.primary)) add("DROP PRIMARY KEY", "drop");
  for (const c of dropped) add(`DROP COLUMN ${n(c.name)}`, "drop");
  // The columns as they would be, walked from the first on: whatever isn't in its place is put there.
  const now = before.filter((c) => !dropped.includes(c)).map((c) => c.name);
  after.forEach((c, i) => {
    const id = c.was ?? null;
    const place = i === 0 ? " FIRST" : ` AFTER ${n(after[i - 1].name)}`;
    if (id === null) {
      const last = i >= now.length;
      now.splice(i, 0, "\0new");
      add(`ADD COLUMN ${n(c.name)} ${columnBody("mysql", { ...c, nullable: c.nullable && c.key !== "PRI" })}${last ? "" : place}`, "add");
      return;
    }
    const moved = now[i] !== id;
    if (moved) { now.splice(now.indexOf(id), 1); now.splice(i, 0, id); }
    const d = diff.find((x) => x.c === c);
    const full = { ...d.was, ...c, extra: c.extra ?? d.was.extra, collation: d.was.collation, generated: d.was.generated, nullable: c.key === "PRI" ? false : c.nullable };
    if (d.type && /^(geometry|point|linestring|polygon|multi|geom)/i.test(d.was.type)) throw new Error(`Change the type of "${d.was.name}" in the SQL tab: its reference system would get lost.`);
    if (moved || d.type || d.nullable || d.comment) add(`${d.renamed ? `CHANGE COLUMN ${n(d.was.name)} ${n(c.name)}` : `MODIFY COLUMN ${n(c.name)}`} ${columnBody("mysql", full)}${moved ? place : ""}`);
    else {
      if (d.renamed && !d.default) add(`RENAME COLUMN ${n(d.was.name)} TO ${n(c.name)}`);
      else if (d.renamed) add(`CHANGE COLUMN ${n(d.was.name)} ${n(c.name)} ${columnBody("mysql", full)}`);
      else if (d.default) add(`ALTER COLUMN ${n(c.name)} ${c.default == null || !String(c.default).trim() ? "DROP DEFAULT" : `SET DEFAULT ${defaultText("mysql", c)}`}`);
    }
  });
  if (key.changed && key.after.length) add(`ADD PRIMARY KEY (${list("mysql", key.after.map((c) => c.name))})`, "add");
  for (const x of adds.indexes) { if (!x.columns?.length) throw new Error("Choose a column for the index."); add(`ADD ${x.unique ? "UNIQUE " : ""}INDEX ${n(indexName(table, x))} (${list("mysql", x.columns)})`, "add"); }
  for (const f of adds.links) add(`ADD ${linkSql("mysql", f)}`, "add");
  if (!parts.length) return result("mysql", [], warnings);
  const head = `ALTER TABLE ${tableRef("mysql", table)}`;
  return result("mysql", [{ sql: `${head}\n  ${parts.map((p) => p.text).join(",\n  ")}`, lines: [{ text: head, tone: "plain" }, ...parts.map((p, i) => ({ text: `  ${p.text}${i < parts.length - 1 ? "," : ";"}`, tone: p.tone }))] }], warnings);
}

// ---------------------------------------------------------------------------
// SQLite: a table is its CREATE text

// The CREATE texts a rebuild needs: the table, its indexes and triggers, and the views and triggers elsewhere.
export const sourceSql = (table) => `SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND (tbl_name = ${textLiteral("sqlite", table.name)} OR type IN ('view', 'trigger')) ORDER BY type = 'table' DESC, name`;

// → { name, table: its CREATE text, objects: [{ type, name, sql }] its indexes and triggers, others: [{ type, name, sql }] views and triggers of other tables }
export function parseSource(text, tableName) {
  const rows = parseCsvRows(text);
  const main = rows.find((r) => r[0] === "table" && (tableName == null || r[1] === tableName));
  if (!main) throw new Error("This table is not there any more. Load it again.");
  const pick = (test) => rows.filter((r) => r !== main && test(r)).map((r) => ({ type: r[0], name: r[1], sql: r[3] }));
  return { name: main[1], table: main[3], objects: pick((r) => r[2] === main[1] && r[0] !== "view"), others: pick((r) => r[2] !== main[1] || r[0] === "view") };
}

const KEYS = new Set(["constraint", "primary", "not", "null", "unique", "check", "default", "collate", "references", "generated", "as"]);
const cannotRead = () => new Error("DB Explorer can't read how this table was made. Change it in the SQL tab.");
// SQLite takes "gone" for a text when no column has that name, but never [gone]: so what still needs a dropped column fails.
const strict = (sql, names) => {
  let out = "";
  let end = 0;
  for (const t of lex(sql, "sqlite")) if (t.type === "name" && !t.name.includes("]") && names.some((n) => same("sqlite", n, t.name))) { out += `${sql.slice(end, t.start)}[${t.name}]`; end = t.end; }
  return out + sql.slice(end);
};
const nameToken = (t) => (t?.type === "name" ? t.name : t?.type === "string" ? t.value.replace(/''/g, "'") : t?.type === "word" ? t.text : null);

// CREATE TABLE text → { columns: [{ name, type, parts: [{ kind, text }] , text }], rules: [{ kind, columns, text }], tail }.
export function readCreateTable(sql) {
  const all = lex(sql, "sqlite").filter((t) => t.type !== "end");
  const live = all.filter((t) => t.type !== "comment");
  const from = live.findIndex((t) => t.text === "(");
  if (live[0]?.word !== "create" || !live.some((t, i) => i < from && t.word === "table") || from < 0) throw cannotRead();
  const to = live.findIndex((t, i) => i > from && t.text === ")" && t.depth === 0);
  if (to < 0) throw cannotRead();
  const groups = [[]];
  for (const t of live.slice(from + 1, to)) if (t.text === "," && t.depth === 1) groups.push([]); else groups.at(-1).push(t);
  const cut = (a, b) => {
    // Comments inside stay out: a "--" one would swallow what comes after it.
    let out = "";
    let end = a.start;
    for (const c of all) if (c.type === "comment" && c.start >= a.start && c.end <= b.end) { out += `${sql.slice(end, c.start)} `; end = c.end; }
    return (out + sql.slice(end, b.end)).trim();
  };
  const columns = [];
  const rules = [];
  for (const g of groups) {
    if (!g.length) throw cannotRead();
    if (["constraint", "primary", "unique", "check", "foreign"].includes(g[0].word)) {
      const at = g[0].word === "constraint" ? 2 : 0;
      const open = g.findIndex((t) => t.text === "(");
      const close = g.findIndex((t, i) => i > open && t.text === ")" && t.depth === 1);
      const cols = [];
      for (let i = open + 1; i < close; i++) if (g[i].depth === 2 && (i === open + 1 || g[i - 1].text === ",")) cols.push(nameToken(g[i]));
      const ref = g.findIndex((t) => t.word === "references");
      rules.push({ kind: g[at].word, columns: g[at].word === "check" ? [] : cols, to: ref < 0 ? null : nameToken(g[ref + 1]), text: cut(g[0], g.at(-1)) });
      continue;
    }
    let i = 1;
    while (i < g.length && !(g[i].depth === 1 && KEYS.has(g[i].word))) i++;
    const type = i > 1 ? cut(g[1], g[i - 1]) : "";
    const parts = [];
    while (i < g.length) {
      const start = i;
      if (g[i].word === "constraint") i += 2;
      const kind = g[i]?.word;
      const group = () => { if (g[i]?.text !== "(") return; const d = g[i].depth; i++; while (i < g.length && !(g[i].text === ")" && g[i].depth === d)) i++; i++; };
      const conflict = () => { if (g[i]?.word === "on" && g[i + 1]?.word === "conflict") i += 3; };
      let to_ = null;
      i++;
      if (kind === "primary") { i++; if (["asc", "desc"].includes(g[i]?.word)) i++; conflict(); if (g[i]?.word === "autoincrement") i++; }
      else if (kind === "not") { i++; conflict(); }
      else if (kind === "null" || kind === "unique") conflict();
      else if (kind === "check") group();
      else if (kind === "collate") i++;
      else if (kind === "default") { if (g[i]?.text === "(") group(); else { if (/^[-+]$/.test(g[i]?.text ?? "")) i++; i++; } }
      else if (kind === "generated" || kind === "as") { if (kind === "generated") i += 2; group(); if (["stored", "virtual"].includes(g[i]?.word)) i++; }
      else if (kind === "references") {
        to_ = nameToken(g[i]);
        i++;
        group();
        for (;;) {
          const w = g[i]?.word;
          if (w === "on") { i += 2; i += ["set", "no"].includes(g[i]?.word) ? 2 : 1; } else if (w === "match") i += 2;
          else if (w === "not" && g[i + 1]?.word === "deferrable") i++;
          else if (w === "deferrable") { i++; if (g[i]?.word === "initially") i += 2; } else break;
        }
      } else throw cannotRead();
      if (i > g.length) throw cannotRead();
      parts.push({ kind: kind === "as" ? "generated" : kind, to: to_, text: cut(g[start], g[i - 1]) });
    }
    columns.push({ name: nameToken(g[0]), type, parts, text: cut(g[0], g.at(-1)) });
  }
  return { columns, rules, tail: live[to + 1] ? cut(live[to + 1], live.at(-1)) : "" };
}

function sqliteColumns(plan, warnings) {
  const { table, before, after, fresh, dropped, diff, key, adds, drops, options } = plan;
  const T = ident("sqlite", table.name);
  const n = (x) => ident("sqlite", x);
  const isSame = (a, b) => same("sqlite", a, b);
  const plainDefault = (c) => { const d = c.default == null ? "" : String(c.default).trim(); return d === "" || (PLAIN_DEFAULT.test(d) && !/^(current|now|local)/i.test(d)); };
  const canAdd = (c) => c.key !== "PRI" && !isGenerated(c) && plainDefault(c) && (c.nullable || (c.default != null && !/^\s*(null)?\s*$/i.test(c.default)));
  const oldOrder = after.filter((c) => c.was != null).map((c) => before.findIndex((b) => b.name === c.was));
  const moved = oldOrder.some((x, i) => i && x < oldOrder[i - 1]) || after.some((c, i) => c.was == null && after.slice(i + 1).some((d) => d.was != null));
  const uniqueRules = drops.indexes.filter((x) => x.constraint);
  const rebuild = dropped.length || key.changed || moved || adds.links.length || drops.links.length || uniqueRules.length || diff.some((d) => d.type || d.nullable || d.default) || fresh.some((c) => !canAdd(c));
  const renames = diff.filter((d) => d.renamed).map((d) => ({ from: d.was.name, to: d.c.name }));
  const steps = [];
  for (const x of drops.indexes) if (!x.constraint) steps.push({ sql: `DROP INDEX ${n(x.name)}`, tone: "drop" });
  const finish = () => {
    for (const r of renameOrder("sqlite", renames)) steps.push({ head: `ALTER TABLE ${T}`, body: `RENAME COLUMN ${n(r.from)} TO ${n(r.to)}`, tone: "edit" });
  };
  if (!rebuild) {
    finish();
    for (const c of fresh) steps.push({ head: `ALTER TABLE ${T}`, body: `ADD COLUMN ${n(c.name)} ${columnBody("sqlite", c)}`, tone: "add" });
    for (const x of adds.indexes) steps.push({ sql: indexSql("sqlite", table, x), tone: "add" });
    return result("sqlite", steps, warnings);
  }

  const source = options.source;
  if (!source?.table) throw new Error("The SQL of this table has to be read first.");
  const made = readCreateTable(source.table);
  // During the rebuild the old names stay; the renames come after it, so that SQLite itself follows them in views and triggers.
  const early = new Map(); // a column of `after` → its name during the rebuild
  let k = 0;
  for (const c of after) early.set(c, c.was ?? (before.some((b) => isSame(b.name, c.name)) ? `dbx_new_${k++}` : c.name));
  for (const c of fresh) if (early.get(c) !== c.name) renames.push({ from: early.get(c), to: c.name });
  const earlyName = (name) => { const c = after.find((x) => isSame(x.name, name)); return c ? early.get(c) : name; };
  const gone = (name) => dropped.some((d) => isSame(d.name, name));

  const lines = after.map((c) => {
    if (c.was == null) return { text: `${n(early.get(c))} ${columnBody("sqlite", { ...c, nullable: c.nullable || c.key === "PRI" })}`, tone: "add" };
    const def = made.columns.find((x) => isSame(x.name, c.was));
    if (!def) throw cannotRead();
    const d = diff.find((x) => x.c === c);
    let parts = def.parts;
    if (key.changed) parts = parts.filter((p) => p.kind !== "primary");
    if (drops.links.some((f) => f.columns?.length === 1 && isSame(f.columns[0], c.was))) parts = parts.filter((p) => !(p.kind === "references" && drops.links.some((f) => isSame(f.columns[0], c.was) && (!f.toTable || isSame(f.toTable, p.to)))));
    if (uniqueRules.some((x) => x.names?.length === 1 && isSame(x.names[0], c.was))) parts = parts.filter((p) => p.kind !== "unique");
    if (d.nullable) parts = [...parts.filter((p) => !["not", "null"].includes(p.kind)), ...(c.nullable ? [] : [{ text: "NOT NULL" }])];
    if (d.default) parts = [...parts.filter((p) => p.kind !== "default"), ...(c.default == null || !String(c.default).trim() ? [] : [{ text: `DEFAULT ${defaultText("sqlite", c)}` }])];
    const changed = parts !== def.parts || d.type;
    return { text: [n(def.name), d.type ? safeType("sqlite", c.type) : def.type, ...parts.map((p) => p.text)].filter(Boolean).join(" "), tone: changed ? "edit" : "plain" };
  });
  const lostNames = dropped.map((d) => d.name);
  if (lostNames.length) for (const l of lines) l.text = strict(l.text, lostNames);
  const cols = (r) => r.columns.join("\0").toLowerCase();
  for (const r of made.rules) {
    if (r.kind === "primary" && key.changed) continue;
    if (r.kind === "foreign" && drops.links.some((f) => cols({ columns: f.columns ?? [] }) === cols(r) && (!f.toTable || isSame(f.toTable, r.to)))) continue;
    if (r.kind === "unique" && uniqueRules.some((x) => cols({ columns: x.names ?? [] }) === cols(r))) continue;
    if (["foreign", "unique"].includes(r.kind) && r.columns.some(gone)) { warnings.push({ tone: "warn", title: `A ${r.kind === "unique" ? "unique rule" : "link"} on ${r.columns.join(", ")} goes too`, text: "It needs the column that is dropped." }); continue; }
    lines.push({ text: strict(r.text, lostNames), tone: "plain" });
  }
  if (key.changed && key.after.length) lines.push({ text: `PRIMARY KEY (${list("sqlite", key.after.map((c) => early.get(c)))})`, tone: "add" });
  for (const f of adds.links) lines.push({ text: linkSql("sqlite", { ...f, columns: (f.columns ?? []).map(earlyName), toColumns: isSame(f.toTable ?? "", table.name) ? f.toColumns?.map(earlyName) : f.toColumns }), tone: "add" });

  const temp = `dbx_new_${table.name}`;
  const copy = after.filter((c) => c.was != null && !isGenerated(diff.find((d) => d.c === c).was)).map((c) => c.was);
  const text = (v) => textLiteral("sqlite", v);
  const fail = (test, mark) => ({ sql: `SELECT CASE WHEN ${test} THEN 1 ELSE json_extract('{}', '${mark}:' || abs(random())) END AS dbx`, hidden: true });
  const mentions = (sql, name) => lex(sql, "sqlite").some((t) => isSame(nameToken(t) ?? "", name));
  const known = [source.table, ...source.objects.map((o) => o.sql)];
  const tail = made.tail ? ` ${made.tail}` : "";
  steps.unshift(
    // The texts were read a while ago. If someone changed the table since, stop.
    fail(`(SELECT count(*) FROM sqlite_master WHERE tbl_name = ${text(table.name)} AND sql IS NOT NULL) = ${known.length} AND (SELECT count(*) FROM sqlite_master WHERE tbl_name = ${text(table.name)} AND sql IN (${known.map(text).join(", ")})) = ${known.length}`, "DBX_TABLE_CHANGED"),
    { sql: "CREATE TEMP TABLE dbx_links AS SELECT count(*) AS n FROM pragma_foreign_key_check", hidden: true },
  );
  steps.push({ sql: `CREATE TABLE ${n(temp)} (\n  ${lines.map((l) => l.text).join(",\n  ")}\n)${tail}`,
    lines: [{ text: `CREATE TABLE ${n(temp)} (`, tone: "plain" }, ...lines.map((l, i) => ({ text: `  ${l.text}${i < lines.length - 1 ? "," : ""}`, tone: l.tone })), { text: `)${tail};`, tone: "plain" }] });
  if (copy.length) steps.push({ sql: `INSERT INTO ${n(temp)} (${list("sqlite", copy)}) SELECT ${list("sqlite", copy)} FROM ${T}` });
  if (/\bautoincrement\b/i.test(source.table) && !key.changed) {
    steps.push({ sql: `DELETE FROM sqlite_sequence WHERE name = ${text(temp)}`, hidden: true }, { sql: `INSERT INTO sqlite_sequence (name, seq) SELECT ${text(temp)}, seq FROM sqlite_sequence WHERE name = ${text(table.name)}`, hidden: true });
  }
  steps.push({ sql: `DROP TABLE ${T}` }, { sql: `ALTER TABLE ${n(temp)} RENAME TO ${T}` });
  for (const o of source.objects) {
    if (o.type === "index" && drops.indexes.some((x) => x.name === o.name)) continue;
    const lost = dropped.find((d) => mentions(o.sql, d.name));
    if (lost && o.type === "index") { if (!(options.existingIndexes ?? []).length) warnings.push({ tone: "warn", title: `The index ${o.name} goes too`, text: `It uses ${lost.name}.` }); continue; }
    if (lost) warnings.push({ tone: "danger", title: `The trigger ${o.name} may stop working`, text: `It seems to use ${lost.name}. Then every change to ${table.name} fails until you fix the trigger.` });
    steps.push({ sql: o.sql.trim().replace(/;\s*$/, "") });
  }
  // A view that misses a column now makes this fail, instead of failing later for whoever reads it.
  // (Before the renames: the texts still have the old names.)
  if (dropped.length) {
    for (const v of source.others) {
      if (v.type !== "view" || !mentions(v.sql, table.name)) continue;
      const as = lex(v.sql, "sqlite").find((t) => t.word === "as" && t.depth === 0);
      if (as) steps.push({ sql: `SELECT * FROM (${strict(v.sql.slice(as.end), lostNames).trim().replace(/;\s*$/, "")}\n) LIMIT 0`, hidden: true });
    }
  }
  steps.push({ sql: "PRAGMA legacy_alter_table = OFF", hidden: true });
  finish();
  for (const x of adds.indexes) steps.push({ sql: indexSql("sqlite", table, x), tone: "add" });
  steps.push(fail("(SELECT count(*) FROM pragma_foreign_key_check) <= (SELECT n FROM temp.dbx_links)", "DBX_BROKEN_LINKS"));
  steps.push({ sql: "DROP TABLE temp.dbx_links", hidden: true });
  warnings.push({ tone: "note", title: "SQLite makes the table again", text: "It can't change this in place, so the rows are copied to a new table that takes the old name. Indexes and triggers come along." });
  // The steps of https://www.sqlite.org/lang_altertable.html#otheralter: links are not enforced meanwhile, and are checked at the end.
  return result("sqlite", steps, warnings, { script: (s) => ["PRAGMA foreign_keys = OFF;", "PRAGMA legacy_alter_table = ON;", "BEGIN IMMEDIATE;", ...s, "COMMIT;", "PRAGMA foreign_keys = ON;", `SELECT '${DONE}' AS dbx;`].join("\n") });
}

// Rows of the CSV that the SQLite helper writes; texts are never NULL here.
function parseCsvRows(text) {
  const rows = [];
  const re = /(?:"((?:[^"]|"")*)"|([^,\n]*))(,|\n|$)/g;
  let row = [];
  const s = String(text ?? "");
  let m;
  while (re.lastIndex < s.length && (m = re.exec(s))) {
    row.push(m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]);
    if (m[3] !== ",") { rows.push(row); row = []; }
  }
  return rows.slice(1);
}

// ---------------------------------------------------------------------------
// Tables

// columns: { name, type, nullable, default, key: "PRI", auto, comment }. options: indexes and foreignKeys as the `add` lists above.
export function createTableSql(engine, table, columns, options = {}) {
  nameOf(table.name, "table name");
  if (!columns.length) throw new Error("A table needs at least one column.");
  const names = new Set();
  for (const c of columns) {
    const k = nameOf(c.name, "column name");
    const low = engine === "pg" ? k : k.toLowerCase();
    if (names.has(low)) throw new Error(`There are two columns named "${c.name}".`);
    names.add(low);
  }
  const key = columns.filter((c) => c.key === "PRI");
  const auto = (c) => engine === "sqlite" && isAuto(c);
  for (const c of columns) {
    if (auto(c) && (!/^integer$/i.test(c.type) || key.length !== 1 || key[0] !== c)) throw new Error(`"${c.name}" can only number itself as an INTEGER primary key.`);
    if (engine === "mysql" && isAuto(c) && key[0] !== c) throw new Error(`"${c.name}" can only number itself as the first column of the primary key.`);
  }
  const lines = columns.map((c) => {
    const body = columnBody(engine, { ...c, auto: engine === "sqlite" ? false : c.auto, nullable: c.nullable && c.key !== "PRI" }, { inlineKey: key.length === 1 && key[0] === c });
    return `${ident(engine, c.name)} ${body}`.trim();
  });
  if (key.length > 1) lines.push(`PRIMARY KEY (${list(engine, key.map((c) => c.name))})`);
  for (const f of options.foreignKeys ?? []) lines.push(linkSql(engine, { ...f, toSchema: f.toSchema || table.schema }));
  const T = tableRef(engine, table);
  const end = engine === "mysql" && table.comment ? `) COMMENT = ${lit("mysql", table.comment)}` : ")";
  const steps = [{ sql: `CREATE TABLE ${T} (\n  ${lines.join(",\n  ")}\n${end}`, lines: [{ text: `CREATE TABLE ${T} (`, tone: "plain" }, ...lines.map((t, i) => ({ text: `  ${t}${i < lines.length - 1 ? "," : ""}`, tone: "add" })), { text: `${end};`, tone: "plain" }] }];
  for (const x of options.indexes ?? []) steps.push({ sql: indexSql(engine, table, x), tone: "add" });
  if (engine === "pg") {
    if (table.comment) steps.push({ sql: `COMMENT ON TABLE ${T} IS ${lit("pg", table.comment)}`, tone: "add" });
    for (const c of columns) if (c.comment) steps.push({ sql: `COMMENT ON COLUMN ${T}.${ident("pg", c.name)} IS ${lit("pg", c.comment)}`, tone: "add" });
  }
  return result(engine, steps);
}

// ---------------------------------------------------------------------------
// Whole objects

const PG_WORDS = { table: "TABLE", view: "VIEW", matview: "MATERIALIZED VIEW", foreign: "FOREIGN TABLE", sequence: "SEQUENCE", index: "INDEX", type: "TYPE", function: "FUNCTION", procedure: "PROCEDURE", trigger: "TRIGGER", extension: "EXTENSION" };
function pgObject(o) {
  const word = o.kind === "type" && o.tag === "domain" ? "DOMAIN" : o.kind === "function" && o.tag === "aggregate" ? "AGGREGATE" : PG_WORDS[o.kind];
  if (!word) throw new Error(`Not possible for a ${o.kind}.`);
  if (o.kind === "extension") return `${word} ${ident("pg", o.name)}`;
  if (o.kind === "trigger") return `${word} ${ident("pg", o.name)} ON ${tableRef("pg", { schema: o.schema, name: o.table })}`;
  const args = o.kind === "function" || o.kind === "procedure" ? `(${checkedArgs(o.args)})` : "";
  return `${word} ${tableRef("pg", o)}${args}`;
}
// The arguments come from the database's own list and are SQL already.
const checkedArgs = (args) => { if (!args) return ""; for (const t of lex(args, "pg")) if (["end", "client", "comment"].includes(t.type) || t.open) throw new Error("These arguments can't be used."); return args; };
const nouns = { table: "table", view: "view", matview: "materialized view", foreign: "foreign table", virtual: "table", type: "type", function: "function", procedure: "procedure", sequence: "sequence", index: "index", trigger: "trigger", event: "event", extension: "extension" };

// options.usedBy: [{ name }] from parseTableInfo, for the warning.
export function renameSql(engine, o, name, { usedBy = [] } = {}) {
  nameOf(name);
  const views = usedBy.map((v) => v.name);
  const many = views.length > 1 ? `${views.slice(0, -1).join(", ")} and ${views.at(-1)}` : views[0];
  const warnings = [{ tone: "warn", title: `Code that says ${o.name} stops working`, text: !views.length ? "" : engine === "mysql" ? `So ${views.length > 1 ? "do" : "does"} ${many}.` : `${many} keep${views.length > 1 ? "" : "s"} working.` }];
  if (engine === "pg") return result(engine, [{ head: `ALTER ${pgObject(o)}`, body: `RENAME TO ${ident("pg", name)}`, tone: "edit" }], warnings);
  if (engine === "mysql" && ["table", "view"].includes(o.kind)) return result(engine, [{ sql: `RENAME TABLE ${ident("mysql", o.name)} TO ${ident("mysql", name)}`, tone: "edit" }], warnings);
  if (engine === "sqlite" && ["table", "virtual"].includes(o.kind)) return result(engine, [{ head: `ALTER TABLE ${ident("sqlite", o.name)}`, body: `RENAME TO ${ident("sqlite", name)}`, tone: "edit" }], warnings);
  throw new Error(`${engine === "mysql" ? "MySQL" : "SQLite"} can't rename a ${nouns[o.kind] ?? o.kind}. Make a new one and drop this one.`);
}

export function commentSql(engine, o, comment) {
  if (engine === "pg") return result(engine, [{ sql: `COMMENT ON ${pgObject(o)} IS ${comment ? lit("pg", comment) : "NULL"}`, tone: "edit" }]);
  if (engine === "mysql" && o.kind === "table") return result(engine, [{ head: `ALTER TABLE ${ident("mysql", o.name)}`, body: `COMMENT = ${lit("mysql", comment ?? "")}`, tone: "edit" }]);
  throw new Error(engine === "sqlite" ? "SQLite has no comments." : `MySQL has no comments on a ${nouns[o.kind] ?? o.kind} here.`);
}

export function ownerSql(engine, o, owner) {
  only(engine, "pg", "owners");
  return result(engine, [{ head: `ALTER ${pgObject(o)}`, body: `OWNER TO ${ident("pg", nameOf(owner, "owner"))}`, tone: "edit" }]);
}

export function schemaSql(engine, o, schema) {
  only(engine, "pg", "schemas");
  return result(engine, [{ head: `ALTER ${pgObject(o)}`, body: `SET SCHEMA ${ident("pg", nameOf(schema, "schema"))}`, tone: "edit" }], [{ tone: "warn", title: `${o.name} moves to ${schema}`, text: "Code that finds it without naming the schema may not find it any more." }]);
}

export function emptySql(engine, table, rows) {
  const T = tableRef(engine, table);
  const warnings = [{ tone: "danger", title: `This deletes ${rows == null ? "every row" : count(rows)} of ${table.name}`, text: "This can't be undone. The table stays." }];
  return result(engine, [{ sql: engine === "sqlite" ? `DELETE FROM ${T}` : `TRUNCATE TABLE ${T}`, tone: "drop" }], warnings);
}

// Never with CASCADE: when something else needs the object, the database refuses and nothing changes.
export function dropSql(engine, o, { rows = null } = {}) {
  const holds = ["table", "virtual", "matview"].includes(o.kind);
  const noun = nouns[o.kind] ?? o.kind;
  const warnings = [{ tone: "danger", title: holds ? `This deletes ${o.name}${rows == null ? " and all its rows" : ` and its ${count(rows)}`}` : `This drops the ${noun} ${o.name}`,
    text: o.kind === "foreign" ? "Its rows stay in the other database." : o.kind === "view" ? "The tables it reads stay." : "This can't be undone." }];
  let sql;
  if (engine === "pg") sql = `DROP ${pgObject(o)}`;
  else {
    const word = { table: "TABLE", virtual: "TABLE", view: "VIEW", function: "FUNCTION", procedure: "PROCEDURE", trigger: "TRIGGER", event: "EVENT", index: "INDEX" }[o.kind];
    if (!word) throw new Error(`Not possible for a ${noun}.`);
    sql = `DROP ${word} ${ident(engine, o.name)}${engine === "mysql" && o.kind === "index" ? ` ON ${ident("mysql", o.table)}` : ""}`;
  }
  return result(engine, [{ sql, tone: "drop" }], warnings);
}

// options: { columns: from parseColumns (needed with rows), rows: true to copy the rows too, source: parseSource (SQLite) }
export function duplicateSql(engine, table, name, options = {}) {
  nameOf(name, "table name");
  const copy = { schema: table.schema, name };
  const T = tableRef(engine, table);
  const N = tableRef(engine, copy);
  const columns = options.columns ?? [];
  const plain = columns.filter((c) => !isGenerated(c)).map((c) => c.name);
  if (options.rows && !plain.length) throw new Error("The columns have to be read first.");
  const steps = [];
  const warnings = [];
  if (engine === "sqlite") {
    if (!options.source?.table) throw new Error("The SQL of this table has to be read first.");
    const made = readCreateTable(options.source.table);
    steps.push({ sql: `CREATE TABLE ${N} (\n  ${[...made.columns.map((c) => c.text), ...made.rules.map((r) => r.text)].join(",\n  ")}\n)${made.tail ? ` ${made.tail}` : ""}`, tone: "add" });
    if (options.rows) steps.push({ sql: `INSERT INTO ${N} (${list(engine, plain)}) SELECT ${list(engine, plain)} FROM ${T}`, tone: "add" });
    for (const o of options.source.objects) {
      if (o.type !== "index") continue;
      const t = lex(o.sql, "sqlite").filter((x) => x.type !== "comment");
      const on = t.findIndex((x) => x.word === "on");
      const open = t[on + 2];
      if (on < 0 || open?.text !== "(") continue;
      steps.push({ sql: `CREATE ${t[1]?.word === "unique" ? "UNIQUE " : ""}INDEX ${ident("sqlite", `${name}_${o.name}`)} ON ${N} ${o.sql.slice(open.start).trim()}`, tone: "add" });
    }
    if (options.source.objects.some((o) => o.type === "trigger")) warnings.push({ tone: "note", title: "The triggers are not copied", text: "" });
    return result(engine, steps, warnings);
  }
  steps.push({ sql: engine === "pg" ? `CREATE TABLE ${N} (LIKE ${T} INCLUDING ALL)` : `CREATE TABLE ${N} LIKE ${T}`, tone: "add" });
  if (options.rows) {
    const own = engine === "pg" && columns.some((c) => /identity/i.test(c.extra)) ? " OVERRIDING SYSTEM VALUE" : "";
    steps.push({ sql: `INSERT INTO ${N} (${list(engine, plain)})${own} SELECT ${list(engine, plain)} FROM ${T}`, tone: "add" });
    if (engine === "pg") for (const c of columns) if (/identity/i.test(c.extra)) steps.push({ sql: `SELECT setval(pg_get_serial_sequence(${lit("pg", N)}, ${lit("pg", c.name)}), coalesce(max(${ident("pg", c.name)}), 0) + 1, false) FROM ${N}`, tone: "dim" });
  }
  warnings.push({ tone: "note", title: "Links and triggers are not copied", text: "Columns, defaults, keys and indexes are." });
  if (engine === "pg" && columns.some((c) => /^nextval\(/.test(c.default ?? ""))) warnings.push({ tone: "note", title: "Both tables take their numbers from the same counter", text: "The old table can't be dropped while the copy uses it." });
  return result(engine, steps, warnings);
}

// ---------------------------------------------------------------------------
// Types and views

// options: { before } or { after }: an existing value next to which it goes. Postgres can't take a value away again.
export function addEnumValueSql(type, value, { before, after } = {}) {
  const where = before != null ? ` BEFORE ${lit("pg", before)}` : after != null ? ` AFTER ${lit("pg", after)}` : "";
  return result("pg", [{ head: `ALTER TYPE ${tableRef("pg", type)}`, body: `ADD VALUE ${lit("pg", nameOf(value, "value"))}${where}`, tone: "add" }], [{ tone: "note", title: "Postgres can't remove a value again", text: "It can be renamed." }]);
}

export const renameEnumValueSql = (type, from, to) => result("pg", [{ head: `ALTER TYPE ${tableRef("pg", type)}`, body: `RENAME VALUE ${lit("pg", from)} TO ${lit("pg", nameOf(to, "value"))}`, tone: "edit" }],
  [{ tone: "warn", title: `Rows with ${from} now say ${to}`, text: `Code that says ${from} stops working.` }]);

// select: the query of the view. options.definition: definition.sql as it was read, so that the view keeps its settings (and a
// materialized view its indexes). options.isNew: there is no such view yet. options.replace: drop the old one first, which
// Postgres needs when columns are renamed or taken away.
export function saveViewSql(engine, view, select, { definition = "", isNew = false, replace = false } = {}) {
  const body = String(select ?? "").trim().replace(/;\s*$/, "").trim();
  const parts = statements(lex(body, engine));
  if (parts.length !== 1 || lex(body, engine).some((t) => t.open || t.type === "client")) throw new Error("A view is one SELECT statement.");
  if (!["select", "with", "values", "table"].includes(parts[0].find((t) => t.text !== "(")?.word)) throw new Error("A view starts with SELECT or WITH.");
  const V = tableRef(engine, view);
  // Up to the AS of the old statement: WITH (security_invoker = true), DEFINER and so on.
  let head = null;
  if (definition) {
    const as = lex(definition, engine).find((t) => t.word === "as" && t.depth === 0);
    if (as) head = definition.slice(0, as.start).trim();
  }
  const mat = view.kind === "matview";
  const steps = [];
  const warnings = [];
  const make = (h) => steps.push({ sql: `${h} AS\n${body}\n`.trimEnd() + (/--[^\n]*$/.test(body) ? "\n" : ""), tone: "edit" });
  if (engine === "sqlite") {
    if (!isNew) {
      steps.push({ sql: `SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ${textLiteral("sqlite", view.name)}) THEN 1 ELSE json_extract('{}', 'DBX_VIEW_TRIGGERS:' || abs(random())) END AS dbx`, hidden: true });
      steps.push({ sql: `DROP VIEW ${V}`, tone: "drop" });
    }
    make(!isNew && head && /^create\s+view\b/i.test(head) ? head : `CREATE VIEW ${V}`);
    steps.push({ sql: `SELECT * FROM ${V} LIMIT 0`, hidden: true }); // SQLite takes a view with mistakes; this finds them
    return result(engine, steps, warnings);
  }
  if (engine === "mysql") {
    make(head && !isNew ? head.replace(/^CREATE\s+(OR\s+REPLACE\s+)?/i, "CREATE OR REPLACE ") : `CREATE${isNew ? "" : " OR REPLACE"} VIEW ${V}`);
    return result(engine, steps, warnings);
  }
  if (!isNew && (mat || replace)) {
    steps.push({ sql: `DROP ${mat ? "MATERIALIZED VIEW" : "VIEW"} ${V}`, tone: "drop" });
    warnings.push({ tone: "warn", title: "The view is dropped and made again", text: "Its rights and comment go. If another view reads it, nothing is saved." });
  }
  make(head && !isNew ? head : `CREATE${mat ? " MATERIALIZED" : isNew ? "" : " OR REPLACE"} VIEW ${V}`);
  if (mat && definition) for (const s of splitStatements(definition, "pg").slice(1)) if (/^create\s+(unique\s+)?index\b/i.test(s)) steps.push({ sql: s });
  return result(engine, steps, warnings);
}

// options.concurrently: others can read it meanwhile; it needs a unique index.
export const refreshSql = (view, { concurrently = false } = {}) => result("pg", [{ sql: `REFRESH MATERIALIZED VIEW ${concurrently ? "CONCURRENTLY " : ""}${tableRef("pg", view)}`, tone: "edit" }],
  concurrently ? [] : [{ tone: "note", title: "Others can't read it until it is done", text: "" }]);

// Run this while connected to another database (such as postgres).
export function renameDatabaseSql(engine, from, to) {
  if (engine !== "pg") throw new Error(engine === "mysql" ? "MySQL can't rename a database." : "Rename the file instead.");
  return result("pg", [{ head: `ALTER DATABASE ${ident("pg", from)}`, body: `RENAME TO ${ident("pg", nameOf(to))}`, tone: "edit" }], [{ tone: "danger", title: `Everything that connects to ${from} stops working`, text: "It only works while nobody is connected." }]);
}

// A start for the SQL tab. Bodies are single statements where the engine allows it.
export function createObjectTemplate(engine, kind, schema = "public") {
  const s = engine === "pg" ? `${ident("pg", schema || "public")}.` : "";
  const nice = readable(engine, s);
  const pg = {
    table: `CREATE TABLE ${nice}new_table (\n  id integer GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,\n  name text NOT NULL\n);\n`,
    view: `CREATE VIEW ${nice}new_view AS\nSELECT 1 AS id;\n`,
    matview: `CREATE MATERIALIZED VIEW ${nice}new_view AS\nSELECT 1 AS id;\n`,
    foreign: `-- The server must be there first:\n-- CREATE EXTENSION postgres_fdw;\n-- CREATE SERVER other_db FOREIGN DATA WRAPPER postgres_fdw OPTIONS (host 'db.example.com', dbname 'stock');\n-- CREATE USER MAPPING FOR CURRENT_USER SERVER other_db OPTIONS (user 'reader');\nCREATE FOREIGN TABLE ${nice}new_table (\n  id integer,\n  name text\n) SERVER other_db OPTIONS (schema_name 'public', table_name 'items');\n`,
    type: `CREATE TYPE ${nice}new_type AS ENUM ('first', 'second');\n`,
    function: `CREATE FUNCTION ${nice}new_function(a integer) RETURNS integer\nLANGUAGE sql AS $$\n  SELECT a + 1;\n$$;\n`,
    procedure: `CREATE PROCEDURE ${nice}new_procedure()\nLANGUAGE plpgsql AS $$\nBEGIN\n  RAISE NOTICE 'hello';\nEND;\n$$;\n`,
    sequence: `CREATE SEQUENCE ${nice}new_sequence START 1;\n`,
    index: `CREATE INDEX new_index ON ${nice}some_table (some_column);\n`,
    trigger: `CREATE TRIGGER new_trigger BEFORE UPDATE ON ${nice}some_table\nFOR EACH ROW EXECUTE FUNCTION some_function();\n`,
    extension: "CREATE EXTENSION pgcrypto;\n",
  };
  const mysql = {
    table: "CREATE TABLE new_table (\n  id int NOT NULL AUTO_INCREMENT PRIMARY KEY,\n  name varchar(255) NOT NULL\n);\n",
    view: "CREATE VIEW new_view AS\nSELECT 1 AS id;\n",
    function: "CREATE FUNCTION new_function(a int) RETURNS int DETERMINISTIC\nRETURN a + 1;\n",
    procedure: "CREATE PROCEDURE new_procedure(IN a int)\nSELECT a;\n",
    index: "CREATE INDEX new_index ON some_table (some_column);\n",
    trigger: "CREATE TRIGGER new_trigger BEFORE UPDATE ON some_table\nFOR EACH ROW SET NEW.some_column = NEW.some_column;\n",
    event: "CREATE EVENT new_event ON SCHEDULE EVERY 1 DAY\nDO DELETE FROM some_table WHERE some_date < NOW() - INTERVAL 30 DAY;\n",
  };
  const sqlite = {
    table: "CREATE TABLE new_table (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n);\n",
    view: "CREATE VIEW new_view AS\nSELECT 1 AS id;\n",
    virtual: "CREATE VIRTUAL TABLE new_search USING fts5(title, body);\n",
    index: "CREATE INDEX new_index ON some_table (some_column);\n",
    trigger: "CREATE TRIGGER new_trigger AFTER INSERT ON some_table\nBEGIN\n  SELECT 1;\nEND;\n",
  };
  const text = { pg, mysql, sqlite }[engine]?.[kind];
  if (!text) throw new Error(`Not possible here: ${kind}.`);
  return text;
}
