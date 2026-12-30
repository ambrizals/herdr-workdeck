// Everything in a database, grouped by kind, and what is known about one object. No app imports.
import { ident, literal, parseOutput, quoteLiteral, SYSTEM_DATABASES } from "./logic.js";

// In the order the sidebar shows them. color: a name; the view picks the shade.
export const KINDS = [
  { key: "table", label: "Tables", one: "table", letter: "T", color: "blue" },
  { key: "view", label: "Views", one: "view", letter: "V", color: "teal" },
  { key: "matview", label: "Materialized views", one: "materialized view", letter: "M", color: "green" },
  { key: "foreign", label: "Foreign tables", one: "foreign table", letter: "F", color: "orange" },
  { key: "virtual", label: "Virtual tables", one: "virtual table", letter: "VT", color: "orange" },
  { key: "type", label: "Types", one: "type", letter: "Y", color: "purple" },
  { key: "function", label: "Functions", one: "function", letter: "ƒ", color: "amber" },
  { key: "procedure", label: "Procedures", one: "procedure", letter: "P", color: "amber" },
  { key: "sequence", label: "Sequences", one: "sequence", letter: "#", color: "grey" },
  { key: "index", label: "Indexes", one: "index", letter: "I", color: "grey" },
  { key: "trigger", label: "Triggers", one: "trigger", letter: "!", color: "grey" },
  { key: "event", label: "Events", one: "event", letter: "E", color: "grey" },
  { key: "extension", label: "Extensions", one: "extension", letter: "+", color: "grey" },
];
export const kindOf = (key) => KINDS.find((k) => k.key === key);

const str = (engine, v) => literal(engine, v ?? "");
const pgName = (o) => `${ident("pg", o.schema)}.${ident("pg", o.name)}`;
const pgClass = (o) => `to_regclass(${literal("pg", pgName(o))})`;
const PG_OWN = "n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_toast%' and n.nspname not like 'pg\\_temp%'";
// Objects an extension brought along are not the person's.
const notExtension = (cls, oid) => `not exists (select 1 from pg_depend x where x.classid = '${cls}'::regclass and x.objid = ${oid} and x.deptype = 'e')`;

// One query for the whole list. Columns: kind, schema, name, tag, detail, tbl, args, est_rows, bytes, partitions, comment.
export function catalogSql(engine, database) {
  if (engine === "sqlite") {
    // fts5 and others keep their data in tables of their own (page_search_data): those are left out.
    return `WITH v AS (SELECT name, lower(trim(substr(sql, instr(lower(sql), 'using') + 5))) AS module FROM sqlite_master WHERE type = 'table' AND sql LIKE 'create virtual table%'),
m AS (SELECT s.type, s.name, s.tbl_name, s.sql, v.module FROM sqlite_master s LEFT JOIN v ON v.name = s.name AND s.type = 'table'
  WHERE s.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND NOT EXISTS (SELECT 1 FROM v WHERE s.type = 'table' AND s.name IN
    (v.name || '_data', v.name || '_idx', v.name || '_content', v.name || '_docsize', v.name || '_config', v.name || '_segments', v.name || '_segdir', v.name || '_stat', v.name || '_node', v.name || '_parent', v.name || '_rowid')))
SELECT CASE WHEN module IS NOT NULL THEN 'virtual' ELSE type END AS kind, '' AS schema, name,
  CASE WHEN module IS NULL THEN '' WHEN instr(module, '(') > 0 THEN trim(substr(module, 1, instr(module, '(') - 1)) ELSE module END AS tag,
  '' AS detail, CASE WHEN type IN ('index', 'trigger') THEN tbl_name ELSE '' END AS tbl, '' AS args,
  NULL AS est_rows, NULL AS bytes, NULL AS partitions, '' AS comment
FROM m WHERE type IN ('table', 'view', 'index', 'trigger') ORDER BY 3`;
  }
  if (engine === "mysql") {
    const db = quoteLiteral(database);
    const text = (c) => `CONVERT(${c} USING utf8mb4)`;
    const row = (kind, name, { tag = "''", detail = "''", tbl = "''", rows = "NULL", bytes = "NULL", parts = "NULL", comment = "''" }, from) =>
      `SELECT ${kind} AS kind, '' AS \`schema\`, ${text(name)} AS name, ${text(tag)} AS tag, ${text(detail)} AS detail, ${text(tbl)} AS tbl, '' AS args, ${rows} AS est_rows, ${bytes} AS bytes, ${parts} AS partitions, ${text(comment)} AS comment FROM information_schema.${from}`;
    return `${[
      row("IF(t.table_type = 'VIEW', 'view', 'table')", "t.table_name", {
        rows: "t.table_rows", bytes: "t.data_length + t.index_length", comment: "IF(t.table_type = 'VIEW', '', t.table_comment)",
        parts: `(SELECT NULLIF(COUNT(p.partition_name), 0) FROM information_schema.partitions p WHERE p.table_schema = ${db} AND p.table_name = t.table_name)`,
      }, `tables t WHERE t.table_schema = ${db} AND t.table_type <> 'SEQUENCE'`),
      row("LOWER(r.routine_type)", "r.routine_name", { detail: "r.dtd_identifier", comment: "r.routine_comment" }, `routines r WHERE r.routine_schema = ${db} AND r.routine_type IN ('FUNCTION', 'PROCEDURE')`),
      row("'trigger'", "g.trigger_name", { tbl: "g.event_object_table", detail: "LOWER(CONCAT(g.action_timing, ' ', g.event_manipulation))" }, `triggers g WHERE g.trigger_schema = ${db}`),
      row("'event'", "e.event_name", { detail: "LOWER(e.status)", comment: "e.event_comment" }, `events e WHERE e.event_schema = ${db}`),
    ].join("\nUNION ALL ")}\nORDER BY 3`;
  }
  return `with recursive tree(root, oid) as (
  select i.inhparent, i.inhrelid from pg_inherits i join pg_class p on p.oid = i.inhparent where p.relkind = 'p' and not p.relispartition
  union all select t.root, i.inhrelid from pg_inherits i join tree t on i.inhparent = t.oid
), parts as (
  select t.root, count(*) filter (where x.relkind <> 'p') as n, sum(greatest(x.reltuples, 0))::bigint as rows, sum(pg_total_relation_size(x.oid)) as bytes
  from tree t join pg_class x on x.oid = t.oid group by t.root
)
select case c.relkind when 'v' then 'view' when 'm' then 'matview' when 'f' then 'foreign' when 'S' then 'sequence' else 'table' end as kind,
  n.nspname::text as schema, c.relname::text as name, case when c.relkind = 'f' then 'remote' else '' end as tag,
  coalesce((select s.srvname::text from pg_foreign_table ft join pg_foreign_server s on s.oid = ft.ftserver where ft.ftrelid = c.oid), '') as detail,
  '' as tbl, '' as args,
  case when c.relkind in ('r', 'p', 'm', 'f') then coalesce(parts.rows, nullif(c.reltuples, -1)::bigint) end as est_rows,
  case when c.relkind in ('r', 'p', 'm') then coalesce(parts.bytes, 0) + pg_total_relation_size(c.oid) end as bytes, parts.n as partitions,
  coalesce(obj_description(c.oid, 'pg_class'), '') as comment
from pg_class c join pg_namespace n on n.oid = c.relnamespace left join parts on parts.root = c.oid
where c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and not c.relispartition and ${PG_OWN} and ${notExtension("pg_class", "c.oid")}
union all
select 'type', n.nspname::text, t.typname::text, case t.typtype when 'e' then 'enum' when 'c' then 'composite' when 'd' then 'domain' else 'range' end,
  coalesce(case t.typtype when 'e' then (select string_agg(e.enumlabel, ', ' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)
    when 'd' then format_type(t.typbasetype, t.typtypmod) end, ''), '', '', null, null, null, coalesce(obj_description(t.oid, 'pg_type'), '')
from pg_type t join pg_namespace n on n.oid = t.typnamespace left join pg_class c on c.oid = t.typrelid
where (t.typtype in ('e', 'd', 'r') or (t.typtype = 'c' and c.relkind = 'c')) and ${PG_OWN} and ${notExtension("pg_type", "t.oid")}
union all
select case when to_jsonb(p)->>'prokind' = 'p' then 'procedure' else 'function' end, n.nspname::text, p.proname::text,
  case when to_jsonb(p)->>'prokind' = 'a' then 'aggregate' when p.prorettype = 'trigger'::regtype then 'trigger' else '' end,
  '(' || pg_get_function_identity_arguments(p.oid) || ')' || coalesce(' → ' || pg_get_function_result(p.oid), ''), '',
  pg_get_function_identity_arguments(p.oid), null, null, null, coalesce(obj_description(p.oid, 'pg_proc'), '')
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where ${PG_OWN} and ${notExtension("pg_proc", "p.oid")}
union all
select 'trigger', n.nspname::text, t.tgname::text, '', '', c.relname::text, '', null, null, null, coalesce(obj_description(t.oid, 'pg_trigger'), '')
from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
where not t.tgisinternal and not c.relispartition and ${PG_OWN}
union all
select 'extension', n.nspname::text, e.extname::text, '', e.extversion, '', '', null, null, null, coalesce(obj_description(e.oid, 'pg_extension'), '')
from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname <> 'plpgsql'
union all
select 'schema', n.nspname::text, n.nspname::text, '', '', '', '', null, null, null, coalesce(obj_description(n.oid, 'pg_namespace'), '')
from pg_namespace n where ${PG_OWN}
order by 2, 3, 7`;
}

const num = (v) => (v == null || v === "" ? null : Number(v));

// tag: the small word at the right (enum, composite, domain, remote, fts5, trigger). detail: longer (a server's name, enum
// values, arguments and result). table: for a trigger or index, the table it is on. args: tells two functions of one name apart.
// Items of kind "schema" are there so that an empty schema shows; groupCatalog takes them out.
export const parseCatalog = (engine, text) => parseOutput(engine, text).rows.map(([kind, schema, name, tag, detail, table, args, rows, bytes, partitions, comment]) => ({
  kind, schema: schema || "", name, tag: tag || "", detail: detail || "", table: table || "", args: args || "",
  estRows: num(rows), bytes: num(bytes), partitions: num(partitions), comment: comment || "",
}));

// → [{ schema, groups: [{ kind, label, items }] }], public first. Without a filter an empty schema has groups [].
// Extensions belong to the database, not to a schema: they come last, with schema null.
export function groupCatalog(items, engine, filter) {
  const words = String(filter ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (i) => { const s = `${i.schema && i.schema !== "public" ? `${i.schema}.` : ""}${i.name}`.toLowerCase(); return words.every((w) => s.includes(w)); };
  const schemas = new Map();
  const loose = [];
  for (const i of items) {
    if (i.kind === "schema") { if (!words.length && !schemas.has(i.schema)) schemas.set(i.schema, []); continue; }
    if (!shown(i)) continue;
    if (i.kind === "extension") { loose.push(i); continue; }
    if (!schemas.has(i.schema)) schemas.set(i.schema, []);
    schemas.get(i.schema).push(i);
  }
  if (engine !== "pg" && !schemas.size && !words.length) schemas.set("", []);
  const groups = (list) => {
    const by = new Map();
    for (const i of list) if (by.has(i.kind)) by.get(i.kind).push(i); else by.set(i.kind, [i]);
    return KINDS.filter((k) => by.has(k.key)).map((k) => ({ kind: k.key, label: k.label, items: by.get(k.key) }));
  };
  const order = (s) => (s === "public" ? 0 : 1);
  const out = [...schemas].sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b)).map(([schema, list]) => ({ schema, groups: groups(list) }));
  if (loose.length) out.push({ schema: null, groups: groups(loose) });
  return out;
}

// ---------------------------------------------------------------------------
// The SQL of one object

// Postgres has no single function that writes a table's CREATE statement, so the query builds it. The rows are parts of the text.
const PG_TABLE = (o) => `with t as (select c.*, n.nspname from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.oid = ${pgClass(o)}),
cols as (select a.attnum as n, '  ' || quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod)
  || case when a.attcollation <> ty.typcollation then (select ' COLLATE ' || quote_ident(cn.nspname) || '.' || quote_ident(co.collname) from pg_collation co join pg_namespace cn on cn.oid = co.collnamespace where co.oid = a.attcollation) else '' end
  || case when a.attidentity <> '' then ' GENERATED ' || case a.attidentity when 'a' then 'ALWAYS' else 'BY DEFAULT' end || ' AS IDENTITY'
    when coalesce(to_jsonb(a)->>'attgenerated', '') = 's' then ' GENERATED ALWAYS AS (' || pg_get_expr(d.adbin, d.adrelid) || ') STORED'
    when coalesce(to_jsonb(a)->>'attgenerated', '') <> '' then ' GENERATED ALWAYS AS (' || pg_get_expr(d.adbin, d.adrelid) || ')'
    when d.adbin is not null then ' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid) else '' end
  || case when a.attnotnull and t.relkind <> 'f' then ' NOT NULL' else '' end as line
  from t join pg_attribute a on a.attrelid = t.oid join pg_type ty on ty.oid = a.atttypid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where a.attnum > 0 and not a.attisdropped),
cons as (select row_number() over (order by position(k.contype::text in 'pucxf'), k.conname) as n, '  CONSTRAINT ' || quote_ident(k.conname) || ' ' || pg_get_constraintdef(k.oid) as line
  from t join pg_constraint k on k.conrelid = t.oid where k.contype in ('p', 'u', 'c', 'x', 'f'))
select 'sql' as part, (select 'CREATE ' || case when relkind = 'f' then 'FOREIGN ' when relpersistence = 'u' then 'UNLOGGED ' else '' end || 'TABLE ' || quote_ident(nspname) || '.' || quote_ident(relname) from t)
  || E' (\\n' || (select string_agg(line, E',\\n' order by g, n) from (select 1 as g, n, line from cols union all select 2, n, line from cons) z) || E'\\n)'
  || coalesce((select ' PARTITION BY ' || pg_get_partkeydef(oid) from t where relkind = 'p'), '')
  || coalesce((select ' SERVER ' || quote_ident(s.srvname) || coalesce(' OPTIONS (' || (select string_agg(quote_ident(option_name) || ' ' || quote_literal(option_value), ', ') from pg_options_to_table(f.ftoptions)) || ')', '')
    from t join pg_foreign_table f on f.ftrelid = t.oid join pg_foreign_server s on s.oid = f.ftserver), '') || ';'
  || coalesce((select E'\\n\\n' || string_agg(pg_get_indexdef(x.indexrelid) || ';', E'\\n' order by x.indexrelid) from t join pg_index x on x.indrelid = t.oid
    where not exists (select 1 from pg_constraint k where k.conindid = x.indexrelid and k.contype in ('p', 'u', 'x'))), '')
  || coalesce((select E'\\n\\n' || string_agg(pg_get_triggerdef(g.oid) || ';', E'\\n' order by g.tgname) from t join pg_trigger g on g.tgrelid = t.oid where not g.tgisinternal), '')
  || coalesce((select E'\\n\\nCOMMENT ON ' || case when relkind = 'f' then 'FOREIGN ' else '' end || 'TABLE ' || quote_ident(nspname) || '.' || quote_ident(relname) || ' IS ' || quote_literal(obj_description(oid, 'pg_class')) || ';' from t where obj_description(oid, 'pg_class') is not null), '') as a, '' as b`;

const PG_READS = (o) => `select distinct 'reads', c.relname::text, n.nspname::text from pg_rewrite r join pg_depend d on d.classid = 'pg_rewrite'::regclass and d.objid = r.oid
  join pg_class c on d.refclassid = 'pg_class'::regclass and c.oid = d.refobjid and c.oid <> r.ev_class join pg_namespace n on n.oid = c.relnamespace
  where r.ev_class = ${pgClass(o)}`;

export function definitionSql(engine, database, o) {
  if (engine === "sqlite") {
    return `SELECT 'sql' AS part, sql || ';' || coalesce((SELECT char(10) || char(10) || group_concat(sql || ';', char(10)) FROM sqlite_master WHERE tbl_name = ${str("sqlite", o.name)} AND type IN ('index', 'trigger') AND sql IS NOT NULL AND m.type = 'table'), '') AS a, '' AS b
FROM sqlite_master m WHERE name = ${str("sqlite", o.name)} AND type = ${str("sqlite", o.kind === "virtual" ? "table" : o.kind)}
UNION ALL SELECT 'reads', name, '' FROM sqlite_master WHERE ${o.kind === "view" ? "1" : "0"} AND type IN ('table', 'view') AND name <> ${str("sqlite", o.name)}
  AND instr(lower((SELECT sql FROM sqlite_master WHERE type = 'view' AND name = ${str("sqlite", o.name)})), lower(name)) > 0`;
  }
  if (engine === "mysql") {
    const name = `${ident("mysql", database)}.${ident("mysql", o.name)}`;
    const what = { view: "VIEW", function: "FUNCTION", procedure: "PROCEDURE", trigger: "TRIGGER", event: "EVENT" }[o.kind] ?? "TABLE";
    return `SHOW CREATE ${what} ${name}`;
  }
  const out = (sql) => `select 'sql' as part, ${sql} as a, '' as b`;
  if (o.kind === "view" || o.kind === "matview") {
    const word = o.kind === "view" ? "CREATE OR REPLACE VIEW" : "CREATE MATERIALIZED VIEW";
    const c = pgClass(o);
    return `select 'sql' as part, ${literal("pg", `${word} ${pgName(o)}`)} || coalesce(' WITH (' || (select array_to_string(reloptions, ', ') from pg_class where oid = ${c}) || ')', '') || E' AS\\n' || trim(trailing ';' from pg_get_viewdef(${c}, true)) || ';'
  || coalesce((select E'\\n\\n' || string_agg(pg_get_indexdef(indexrelid) || ';', E'\\n') from pg_index where indrelid = ${c}), '') as a, trim(trailing ';' from pg_get_viewdef(${c}, true)) as b
union all (${PG_READS(o)})`;
  }
  if (o.kind === "function" || o.kind === "procedure") {
    return `select 'sql' as part, case when to_jsonb(p)->>'prokind' = 'a' then '-- ' || p.proname || ' is an aggregate. Postgres does not show the SQL of one.' else pg_get_functiondef(p.oid) || ';' end as a, p.prosrc as b
from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = ${str("pg", o.schema)} and p.proname = ${str("pg", o.name)} and pg_get_function_identity_arguments(p.oid) = ${str("pg", o.args)}`;
  }
  if (o.kind === "trigger") {
    return `select 'sql' as part, pg_get_triggerdef(t.oid, true) || ';' as a, '' as b from pg_trigger t where t.tgrelid = ${pgClass({ schema: o.schema, name: o.table })} and t.tgname = ${str("pg", o.name)}`;
  }
  if (o.kind === "extension") return out(`${literal("pg", `CREATE EXTENSION ${ident("pg", o.name)};`)}`);
  if (o.kind === "sequence") {
    return `select 'sql' as part, ${literal("pg", `CREATE SEQUENCE ${pgName(o)} AS `)} || data_type::text || ' INCREMENT BY ' || increment_by || ' MINVALUE ' || min_value || ' MAXVALUE ' || max_value || ' START WITH ' || start_value || ' CACHE ' || cache_size || case when cycle then ' CYCLE' else '' end || ';' as a, last_value::text as b
from pg_sequences where schemaname = ${str("pg", o.schema)} and sequencename = ${str("pg", o.name)}`;
  }
  if (o.kind === "type") {
    return `select 'sql' as part, ${literal("pg", pgName(o))} as t, '' as b where false union all
select 'sql', case t.typtype
  when 'e' then ${literal("pg", `CREATE TYPE ${pgName(o)} AS ENUM (`)} || (select string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid) || ');'
  when 'c' then ${literal("pg", `CREATE TYPE ${pgName(o)} AS (\n`)} || (select string_agg('  ' || quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod), E',\\n' order by a.attnum) from pg_attribute a where a.attrelid = t.typrelid and a.attnum > 0 and not a.attisdropped) || E'\\n);'
  when 'd' then ${literal("pg", `CREATE DOMAIN ${pgName(o)} AS `)} || format_type(t.typbasetype, t.typtypmod) || coalesce(' DEFAULT ' || t.typdefault, '') || case when t.typnotnull then ' NOT NULL' else '' end
    || coalesce((select string_agg(' CONSTRAINT ' || quote_ident(k.conname) || ' ' || pg_get_constraintdef(k.oid), '') from pg_constraint k where k.contypid = t.oid and k.contype = 'c'), '') || ';'
  else (select ${literal("pg", `CREATE TYPE ${pgName(o)} AS RANGE (SUBTYPE = `)} || format_type(r.rngsubtype, null) || ');' from pg_range r where r.rngtypid = t.oid) end, ''
from pg_type t join pg_namespace n on n.oid = t.typnamespace where n.nspname = ${str("pg", o.schema)} and t.typname = ${str("pg", o.name)}`;
  }
  return PG_TABLE(o);
}

// → { sql: the whole statement, body: only the SELECT of a view, reads: [{ schema, name }] the tables a view reads }.
// In SQLite and MySQL `reads` comes from the text of the view, so a name that only looks alike can be in it.
export function parseDefinition(engine, text, object) {
  const { header, rows } = parseOutput(engine, text);
  if (engine !== "mysql") {
    const main = rows.find((r) => r[0] === "sql");
    const sql = main?.[1] ?? "";
    return { sql, body: engine === "sqlite" && object?.kind === "view" ? viewBody(sql) : main?.[2] ?? "", reads: rows.filter((r) => r[0] === "reads").map((r) => ({ schema: r[2] || "", name: r[1] })) };
  }
  const i = header.findIndex((h) => /^(Create |SQL Original Statement)/i.test(h));
  const made = rows[0]?.[i] ?? "";
  const sql = made && !made.trimEnd().endsWith(";") ? `${made};` : made;
  const body = object?.kind === "view" ? viewBody(sql) : "";
  const reads = [];
  for (const m of body.matchAll(/(?:from|join)[\s(]+(?:`((?:[^`]|``)+)`\.)?`((?:[^`]|``)+)`/gi)) {
    const name = m[2].replace(/``/g, "`");
    if (!reads.some((r) => r.name === name)) reads.push({ schema: "", name });
  }
  return { sql, body, reads };
}

const viewBody = (sql) => sql.match(/^[\s\S]*?\bAS\b\s*((?:\(|WITH\b|SELECT\b|VALUES\b)[\s\S]*)$/i)?.[1].replace(/;\s*$/, "") ?? "";

// ---------------------------------------------------------------------------
// Enums (Postgres)

export const enumValuesSql = (o) => `select 'value' as part, e.enumlabel::text as a, '' as b, '' as c, e.enumsortorder::float8 as n from pg_enum e join pg_type t on t.oid = e.enumtypid join pg_namespace n on n.oid = t.typnamespace
where n.nspname = ${str("pg", o.schema)} and t.typname = ${str("pg", o.name)}
union all select 'used', c.relname::text, a.attname::text, n2.nspname::text, 0 from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n2 on n2.oid = c.relnamespace
join pg_type t on t.oid = a.atttypid join pg_namespace n on n.oid = t.typnamespace
where n.nspname = ${str("pg", o.schema)} and t.typname = ${str("pg", o.name)} and c.relkind in ('r', 'p') and not c.relispartition and not a.attisdropped
order by 1, 5, 2, 3`;

export function parseEnumValues(text) {
  const { rows } = parseOutput("pg", text);
  return { values: rows.filter((r) => r[0] === "value").map((r) => r[1]), usedBy: rows.filter((r) => r[0] === "used").map((r) => ({ schema: r[3], table: r[1], column: r[2] })) };
}

// How many rows hold each value, over all the columns that use the type. It reads those tables. Null when nothing uses it.
export const enumCountsSql = (usedBy) => (usedBy.length ? `select v, count(*) as n from (${usedBy.map((u) => `select ${ident("pg", u.column)}::text as v from ${ident("pg", u.schema)}.${ident("pg", u.table)}`).join(" union all ")}) x where v is not null group by v` : null);
export const parseEnumCounts = (text) => Object.fromEntries(parseOutput("pg", text).rows.map(([v, n]) => [v, Number(n)]));

// ---------------------------------------------------------------------------
// About one table, and about the database. Rows of part, a, b, so a missing fact is only a missing row.

export function tableInfoSql(engine, database, t) {
  if (engine === "sqlite") {
    const n = str("sqlite", t.name);
    return `SELECT 'pk' AS part, name AS a, '' AS b FROM (SELECT name FROM pragma_table_info(${n}) WHERE pk > 0 ORDER BY pk)
UNION ALL SELECT DISTINCT 'out', "table", '' FROM pragma_foreign_key_list(${n})
UNION ALL SELECT DISTINCT 'in', m.name, '' FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) f WHERE m.type = 'table' AND lower(f."table") = lower(${n})
UNION ALL SELECT 'used', name, '' FROM sqlite_master WHERE type = 'view' AND instr(lower(sql), lower(${n})) > 0`;
  }
  if (engine === "mysql") {
    const db = quoteLiteral(database);
    const n = quoteLiteral(t.name);
    const c = (x) => `CONVERT(${x} USING utf8mb4)`;
    return `SELECT 'facts' AS part, ${c("CONCAT_WS(',', COALESCE(table_rows, ''), COALESCE(data_length + index_length, ''), COALESCE(index_length, ''))")} AS a, ${c("COALESCE(engine, '')")} AS b FROM information_schema.tables WHERE table_schema = ${db} AND table_name = ${n}
UNION ALL SELECT 'comment', ${c("table_comment")}, '' FROM information_schema.tables WHERE table_schema = ${db} AND table_name = ${n} AND table_type <> 'VIEW'
UNION ALL (SELECT 'pk', ${c("column_name")}, '' FROM information_schema.statistics WHERE table_schema = ${db} AND table_name = ${n} AND index_name = 'PRIMARY' ORDER BY seq_in_index LIMIT 100)
UNION ALL SELECT DISTINCT 'out', ${c("referenced_table_name")}, '' FROM information_schema.key_column_usage WHERE table_schema = ${db} AND table_name = ${n} AND referenced_table_name IS NOT NULL
UNION ALL SELECT DISTINCT 'in', ${c("table_name")}, '' FROM information_schema.key_column_usage WHERE referenced_table_schema = ${db} AND referenced_table_name = ${n}
UNION ALL SELECT 'used', ${c("table_name")}, '' FROM information_schema.views WHERE table_schema = ${db} AND INSTR(view_definition, CONCAT('\`', ${n}, '\`')) > 0`;
  }
  const c = pgClass(t);
  return `select 'facts' as part, concat_ws(',', case when c.reltuples < 0 then '' else c.reltuples::bigint::text end, pg_total_relation_size(c.oid), pg_indexes_size(c.oid)) as a, pg_get_userbyid(c.relowner)::text as b from pg_class c where c.oid = ${c}
union all select 'comment', obj_description(${c}, 'pg_class'), ''
union all select 'cleaned', to_char(greatest(last_vacuum, last_autovacuum), 'YYYY-MM-DD HH24:MI'), '' from pg_stat_all_tables where relid = ${c}
union all (select 'pk', a.attname::text, '' from pg_index x cross join lateral unnest(x.indkey) with ordinality k(col, n) join pg_attribute a on a.attrelid = x.indrelid and a.attnum = k.col where x.indrelid = ${c} and x.indisprimary order by k.n)
union all select distinct 'out', r.relname::text, n.nspname::text from pg_constraint k join pg_class r on r.oid = k.confrelid join pg_namespace n on n.oid = r.relnamespace where k.contype = 'f' and k.conrelid = ${c}
union all select distinct 'in', r.relname::text, n.nspname::text from pg_constraint k join pg_class r on r.oid = k.conrelid join pg_namespace n on n.oid = r.relnamespace where k.contype = 'f' and k.confrelid = ${c} and not r.relispartition
union all select distinct 'used', v.relname::text, n.nspname::text from pg_depend d join pg_rewrite w on d.classid = 'pg_rewrite'::regclass and w.oid = d.objid join pg_class v on v.oid = w.ev_class join pg_namespace n on n.oid = v.relnamespace
  where d.refclassid = 'pg_class'::regclass and d.refobjid = ${c} and v.oid <> d.refobjid`;
}

// Everything can be missing (null, "" or []). linksIn: tables that link here, which is also why a drop may not be possible.
export function parseTableInfo(engine, text) {
  const { rows } = parseOutput(engine, text);
  const one = (part) => rows.find((r) => r[0] === part);
  const many = (part) => rows.filter((r) => r[0] === part && r[1] != null).map((r) => ({ schema: r[2] || "", name: r[1] }));
  const [estRows, bytes, indexBytes] = (one("facts")?.[1] ?? "").split(",").map(num);
  const extra = one("facts")?.[2] || "";
  return {
    estRows: estRows ?? null, bytes: bytes ?? null, indexBytes: indexBytes ?? null,
    owner: engine === "pg" ? extra : "", storage: engine === "mysql" ? extra : "", // the MySQL storage engine, such as InnoDB
    comment: one("comment")?.[1] || "", cleaned: one("cleaned")?.[1] || "",
    primaryKey: many("pk").map((x) => x.name), linksOut: many("out"), linksIn: many("in"), usedBy: many("used"),
  };
}

export function databaseInfoSql(engine, database) {
  if (engine === "sqlite") {
    return `SELECT 'version' AS part, 'SQLite ' || sqlite_version() AS a UNION ALL SELECT 'bytes', page_count * page_size FROM pragma_page_count, pragma_page_size
UNION ALL SELECT 'tables', count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' UNION ALL SELECT 'views', count(*) FROM sqlite_master WHERE type = 'view'
UNION ALL SELECT 'encoding', encoding FROM pragma_encoding`;
  }
  if (engine === "mysql") {
    const db = quoteLiteral(database);
    const c = (x) => `CONVERT(${x} USING utf8mb4)`;
    return `SELECT 'version' AS part, ${c("VERSION()")} AS a UNION ALL SELECT 'bytes', ${c("SUM(data_length + index_length)")} FROM information_schema.tables WHERE table_schema = ${db}
UNION ALL SELECT 'tables', ${c("COUNT(*)")} FROM information_schema.tables WHERE table_schema = ${db} AND table_type = 'BASE TABLE' UNION ALL SELECT 'views', ${c("COUNT(*)")} FROM information_schema.tables WHERE table_schema = ${db} AND table_type = 'VIEW'
UNION ALL SELECT 'encoding', ${c("default_character_set_name")} FROM information_schema.schemata WHERE schema_name = ${db}
UNION ALL SELECT 'timezone', ${c("IF(@@time_zone = 'SYSTEM', @@system_time_zone, @@time_zone)")}
UNION ALL SELECT 'connections', ${c("COUNT(*)")} FROM information_schema.processlist UNION ALL SELECT 'max', ${c("@@max_connections")}
UNION ALL SELECT 'user', ${c("CURRENT_USER()")}
UNION ALL SELECT DISTINCT 'can', ${c("privilege_type")} FROM information_schema.user_privileges WHERE grantee = CONCAT(QUOTE(SUBSTRING_INDEX(CURRENT_USER(), '@', 1)), '@', QUOTE(SUBSTRING_INDEX(CURRENT_USER(), '@', -1)))
UNION ALL SELECT DISTINCT 'can', ${c("privilege_type")} FROM information_schema.schema_privileges WHERE ${db} LIKE table_schema AND grantee = CONCAT(QUOTE(SUBSTRING_INDEX(CURRENT_USER(), '@', 1)), '@', QUOTE(SUBSTRING_INDEX(CURRENT_USER(), '@', -1)))`;
  }
  return `select 'version' as part, 'Postgres ' || split_part(current_setting('server_version'), ' ', 1) as a union all select 'bytes', pg_database_size(current_database())::text
union all (select 'schema', n.nspname::text from pg_namespace n where ${PG_OWN} order by 2)
union all select case when c.relkind = 'v' then 'views' else 'tables' end, count(*)::text from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p', 'v') and not c.relispartition and ${PG_OWN} group by 1
union all select 'encoding', pg_encoding_to_char(encoding) from pg_database where datname = current_database()
union all select 'timezone', current_setting('TimeZone') union all select 'connections', count(*)::text from pg_stat_activity where backend_type = 'client backend' union all select 'max', current_setting('max_connections')
union all select 'user', current_user::text union all (select 'role', rolname::text from pg_roles where pg_has_role(oid, 'member') and rolname not like 'pg\\_%' order by 2)
union all select 'can', 'INSERT' where exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and ${PG_OWN} and has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE'))
union all select 'can', 'ALTER' where exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and ${PG_OWN} and pg_has_role(c.relowner, 'usage'))
  or (not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p') and ${PG_OWN}) and has_schema_privilege('public', 'create'))`;
}

export function parseDatabaseInfo(engine, text) {
  const { rows } = parseOutput(engine, text);
  const one = (part) => rows.find((r) => r[0] === part)?.[1] ?? null;
  const many = (part) => rows.filter((r) => r[0] === part).map((r) => r[1]);
  const can = new Set(many("can"));
  const all = engine === "sqlite";
  const canRows = all || ["INSERT", "UPDATE", "DELETE", "ALL PRIVILEGES"].some((x) => can.has(x));
  const columns = all || can.has("ALTER") || can.has("ALL PRIVILEGES");
  const version = one("version") ?? "";
  return {
    version: engine === "mysql" ? `${/mariadb/i.test(version) ? "MariaDB" : "MySQL"} ${version.split("-")[0]}` : version,
    bytes: num(one("bytes")), schemas: many("schema"), tables: num(one("tables")) ?? 0, views: num(one("views")) ?? 0,
    encoding: one("encoding") ?? "", timezone: one("timezone") ?? "", connections: num(one("connections")), maxConnections: num(one("max")),
    user: one("user") ?? "", roles: many("role"), can: { rows: canRows, columns },
    youCan: canRows ? (columns ? "read and change rows and columns" : "read and change rows, not columns") : columns ? "read rows and change columns" : "read rows only",
  };
}

export const isSystemDatabase = (engine, name) => SYSTEM_DATABASES[engine].has(name);
