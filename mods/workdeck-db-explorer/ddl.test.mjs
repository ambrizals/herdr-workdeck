// Column and object changes on real databases; skipped where one isn't there.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as D from "./ddl.js";
import { catalogSql, definitionSql, parseCatalog, parseDefinition } from "./catalog.js";
import { wasSaved } from "./edit.js";
import { open } from "./testkit.mjs";

const O = { schema: "public", name: 'Or"d`er s', kind: "table" };
const col = (name, type, more = {}) => ({ name, type, nullable: true, default: null, key: "", extra: "", comment: "", ...more });
const keep = (columns) => columns.map((c) => ({ ...c, was: c.name }));

for (const engine of ["pg", "mysql", "sqlite"]) {
  const q = (n) => (engine === "mysql" ? `\`${n.replaceAll("`", "``")}\`` : `"${n.replaceAll('"', '""')}"`);
  const text = engine === "mysql" ? "varchar(200)" : "text";
  const using = (title, fn) => test(`${engine}: ${title}`, (t) => {
    const d = open(engine);
    if (!d) return t.skip("not running");
    d.go = (r) => { const out = d.run(r.sql); assert.ok(wasSaved(engine, out), out); return r; };
    d.read = (table) => {
      const before = d.columns(table);
      const existingIndexes = d.indexes(table);
      const source = engine === "sqlite" ? D.parseSource(d.run(D.sourceSql(table)), table.name) : undefined;
      return { before, options: { existingIndexes, source, rows: 2 } };
    };
    // change(columns) gives the new list; more: indexes and links.
    d.change = (table, change, more = {}) => { const { before, options } = d.read(table); return d.go(D.columnChangesSql(engine, table, before, change(keep(before)), { ...options, ...more })); };
    d.names = (table) => d.columns(table).map((c) => c.name);
    try { fn(d); } finally { d.close(); }
  });

  using("add, change, rename, move and drop columns in one go", (d) => {
    const T = q(O.name);
    d.run(`create table ${T} (id int primary key, status ${text} default 'pen''ding', total int, ${q("old ref")} ${text}, a int, b int); insert into ${T} values (1, 'paid', 5, 'x', 10, 20), (2, 'x', null, 'y', 11, 21)`);
    const r = d.change(O, (c) => [c[0], { ...c[1], type: "varchar(20)", nullable: false }, { ...c[4], name: "b" }, { ...c[5], name: "a" },
      { ...c[2], name: "select", type: engine === "sqlite" ? "TEXT" : "varchar(9)", default: "'0'" }, col("shipped", engine === "mysql" ? "datetime" : "timestamp"), col("n;o'", "int", { nullable: false, default: "7" })]);
    assert.ok(r.warnings.some((w) => w.tone === "danger" && /Dropping old ref deletes its values in 2 rows/.test(w.title)));
    const columns = d.columns(O);
    const by = Object.fromEntries(columns.map((c) => [c.name, c]));
    assert.deepEqual(Object.keys(by).sort(), ["a", "b", "id", "n;o'", "select", "shipped", "status"]);
    if (engine !== "pg") assert.deepEqual(columns.map((c) => c.name), ["id", "status", "b", "a", "select", "shipped", "n;o'"]);
    assert.deepEqual([by.status.nullable, by.id.key, by["n;o'"].nullable], [false, "PRI", false]);
    assert.match(by.status.default, /^'pen''ding'|^'pen\\'ding'/);
    assert.deepEqual(d.rows(`select id, status, b, a, ${q("select")}, ${q("n;o'")} from ${T} order by id`), [["1", "paid", "10", "20", "5", "7"], ["2", "x", "11", "21", null, "7"]]);
    assert.equal(r.atomic, true);
    // Nothing to change gives a script that runs, too.
    d.change(O, (c) => c);
  });

  using("a step that fails leaves everything as it was", (d) => {
    d.run(`create table t (id int primary key, s ${text}); insert into t values (1, 'abc'), (2, null)`);
    const t = { schema: "public", name: "t", kind: "table" };
    for (const change of [(c) => [c[0], { ...c[1], nullable: false }, col("x", "int")], ...(engine === "sqlite" ? [] : [(c) => [col("x", "int"), c[0], { ...c[1], type: "int" }], (c) => [c[0], { ...c[1], type: "varchar(2)" }, col("x", "int")]])]) {
      assert.throws(() => d.change(t, change));
      assert.deepEqual(d.names(t), ["id", "s"]);
      assert.deepEqual(d.rows("select * from t order by id"), [["1", "abc"], ["2", null]]);
    }
  });

  using("keys, indexes and links", (d) => {
    d.run(`create table c (id int primary key, n int); create table t (id int not null, c_id int, s ${engine === "mysql" ? "varchar(50)" : "text"}); insert into c values (1, 1); insert into t values (1, 1, 'a')`);
    const t = { schema: "public", name: "t", kind: "table" };
    const c = { schema: "public", name: "c", kind: "table" };
    d.change(t, (x) => [{ ...x[0], key: "PRI" }, { ...x[1], name: "customer" }, x[2]], {
      indexes: { add: [{ name: "by s", columns: ["s", "customer"], unique: true }] }, foreignKeys: { add: [{ name: "my link", columns: ["customer"], toTable: "c", toColumns: ["id"], onDelete: "cascade" }] } });
    assert.equal(d.columns(t)[0].key, "PRI");
    assert.deepEqual(d.indexes(t).find((x) => x.name === "by s").names, ["s", "customer"]);
    const [link] = d.links(t);
    assert.deepEqual([link.fromColumn, link.toTable, link.toColumn, link.onDelete], ["customer", "c", "id", "cascade"]);
    // The parent of a link can change, and the link stays.
    d.change(c, (x) => [x[0], { ...x[1], type: engine === "sqlite" ? "TEXT" : "bigint" }]);
    assert.equal(d.links(t).length, 1);
    // Another key; the index and the link go.
    d.change(t, (x) => [x[0], x[1], { ...x[2], key: "PRI", nullable: false }], { indexes: { drop: d.indexes(t).filter((x) => x.name === "by s") }, foreignKeys: { drop: [{ name: link.name, columns: ["customer"], toTable: "c" }] } });
    assert.deepEqual(d.columns(t).map((x) => x.key === "PRI"), [true, false, true]);
    assert.equal(d.links(t).length, 0);
    assert.ok(!d.indexes(t).some((x) => x.name === "by s"));
    d.change(t, (x) => x.map((y) => ({ ...y, key: "" })));
    assert.ok(d.columns(t).every((x) => x.key !== "PRI"));
  });

  using("new table, then rename, comment, duplicate, empty and drop", (d) => {
    const t = { schema: "public", name: "coup'ons", comment: "One's", kind: "table" };
    const auto = { pg: "integer", mysql: "int", sqlite: "INTEGER" }[engine];
    d.go(D.createTableSql(engine, t, [col("id", auto, { key: "PRI", auto: true, nullable: false }), col("code", engine === "mysql" ? "varchar(20)" : "text", { nullable: false }), col("percent_off", "int", { nullable: false, default: "10" }),
      col("at", engine === "mysql" ? "datetime" : "timestamp", { default: "CURRENT_TIMESTAMP" }), col("up", "int", { default: "1 + 2" })], { indexes: [{ columns: ["code"], unique: true }] }));
    d.run(`insert into ${q(t.name)} (code) values ('a'), ('b')`);
    assert.deepEqual(d.rows(`select id, code, percent_off, up from ${q(t.name)} order by id`), [["1", "a", "10", "3"], ["2", "b", "10", "3"]]);
    const object = parseCatalog(engine, d.run(catalogSql(engine, d.db))).find((o) => o.name === t.name);
    if (engine !== "sqlite") { assert.equal(object.comment, "One's"); d.go(D.commentSql(engine, object, "It''s \\ x")); assert.equal(parseCatalog(engine, d.run(catalogSql(engine, d.db))).find((o) => o.name === t.name).comment, "It''s \\ x"); } else assert.throws(() => D.commentSql(engine, object, "x"), /no comments/);
    const { before, options } = d.read(t);
    d.go(D.duplicateSql(engine, t, "copy", { columns: before, source: options.source, rows: true }));
    d.run("insert into copy (code) values ('c')");
    assert.deepEqual(d.rows("select id, code from copy order by id"), [["1", "a"], ["2", "b"], ["3", "c"]]);
    assert.throws(() => d.run("insert into copy (code) values ('c')"));
    d.go(D.renameSql(engine, object, "new name"));
    assert.equal(d.rows(`select count(*) from ${q("new name")}`)[0][0], "2");
    d.go(D.emptySql(engine, { schema: "public", name: "new name" }, 2));
    assert.equal(d.rows(`select count(*) from ${q("new name")}`)[0][0], "0");
    d.go(D.dropSql(engine, { ...object, name: "new name" }));
    assert.deepEqual(parseCatalog(engine, d.run(catalogSql(engine, d.db))).filter((o) => o.kind === "table").map((o) => o.name), ["copy"]);
  });

  using("views", (d) => {
    d.run("create table t (id int, n int); insert into t values (1, 2)");
    const v = { schema: "public", name: "my v", kind: "view" };
    d.go(D.saveViewSql(engine, v, "select id from t -- all", { isNew: true }));
    const def = parseDefinition(engine, d.run(definitionSql(engine, d.db, v)), v);
    d.go(D.saveViewSql(engine, v, "with x as (select id, n from t) select id, n from x where n > 1;", { definition: def.sql }));
    assert.deepEqual(d.rows(`select * from ${q("my v")}`), [["1", "2"]]);
    d.go(D.saveViewSql(engine, v, "select n from t", { definition: def.sql, replace: true }));
    assert.deepEqual(d.rows(`select * from ${q("my v")}`), [["2"]]);
    assert.throws(() => d.go(D.saveViewSql(engine, v, "select nope from t", { definition: def.sql })));
    assert.deepEqual(d.rows(`select * from ${q("my v")}`), [["2"]]);
    assert.throws(() => D.saveViewSql(engine, v, "select 1; drop table t"), /one SELECT/);
    assert.throws(() => D.saveViewSql(engine, v, "drop table t"), /starts with SELECT/);
    d.go(D.dropSql(engine, v));
  });

  using("the starting texts run", (d) => {
    const kinds = { pg: ["table", "view", "matview", "type", "function", "procedure", "sequence"], mysql: ["table", "view", "function", "procedure"], sqlite: ["table", "view", "virtual"] }[engine];
    for (const k of kinds) { const s = D.createObjectTemplate(engine, k); if (k === "matview") d.run("drop view new_view"); d.run(s); }
    d.run(`create table some_table (some_column int, some_date date)`);
    if (engine === "pg") d.run("create function some_function() returns trigger language plpgsql as 'begin return new; end'");
    for (const k of ["index", "trigger", ...(engine === "mysql" ? ["event"] : [])]) d.run(D.createObjectTemplate(engine, k));
    assert.throws(() => D.createObjectTemplate(engine, "nope"));
  });
}

test("pg: types, defaults, generated columns, identity, enums and objects", (t) => {
  const d = open("pg");
  if (!d) return t.skip("not running");
  const go = (r) => assert.ok(wasSaved("pg", d.run(r.sql)));
  try {
    d.run(`create schema other; create type mood as enum ('ok', 'bad'); create table o (id serial primary key, m mood default 'ok', s text default 'ok', n int default 1, b text, c text collate "C", g int generated always as (n * 2) stored, u text, j text);
insert into o (s, b, u, j) values ('bad', 'true', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', '{"a":1}'); create view v as select id, s from o; create materialized view mv as select count(*) n from o; create unique index mi on mv (n); create function f(a int, b text) returns int language sql as 'select 1'`);
    const T = { schema: "public", name: "o", kind: "table" };
    const change = (map, options = {}) => { const before = d.columns(T); go(D.columnChangesSql("pg", T, before, keep(before).map((c) => ({ ...c, ...map[c.name] })), { existingIndexes: d.indexes(T), ...options })); return Object.fromEntries(d.columns(T).map((c) => [c.name, c])); };
    // The view uses s, so Postgres refuses, and nothing else changes either.
    assert.throws(() => change({ s: { type: "varchar(3)" }, b: { type: "boolean" } }), /used by a view/);
    let by = change({ m: { type: "text" }, b: { type: "boolean" }, c: { type: "varchar(30)" }, u: { type: "uuid" }, j: { type: "jsonb" } });
    assert.deepEqual([by.m.type, by.b.type, by.u.type, by.j.type, by.c.collation], ["text", "boolean", "uuid", "jsonb", 'pg_catalog."C"']);
    by = change({ m: { type: "mood" } });
    assert.deepEqual([by.m.type, by.m.default], ["mood", "'ok'::mood"]);
    d.run("drop view v");
    by = change({ id: { type: "bigint" }, s: { type: "mood" } });
    assert.equal(by.s.type, "mood");
    assert.equal(d.rows("select data_type from pg_sequences where sequencename = 'o_id_seq'")[0][0], "bigint");
    // An explicit cast would cut the text without a word.
    d.run("update o set c = 'a long text'");
    assert.throws(() => change({ c: { type: "varchar(3)" } }), /too long/);
    assert.throws(() => change({ c: { type: "serial" } }), /new column/);

    go(D.addEnumValueSql({ schema: "public", name: "mood" }, "so'\\so", { before: "bad" }));
    go(D.renameEnumValueSql({ schema: "public", name: "mood" }, "so'\\so", "meh"));
    assert.deepEqual(d.columns(T).find((c) => c.name === "m").options, ["ok", "meh", "bad"]);
    const mv = { schema: "public", name: "mv", kind: "matview" };
    go(D.refreshSql(mv)); go(D.refreshSql(mv, { concurrently: true }));
    const def = parseDefinition("pg", d.run(definitionSql("pg", d.db, mv)), mv);
    go(D.saveViewSql("pg", mv, "select 5 as n", { definition: def.sql }));
    assert.deepEqual([d.rows("select * from mv"), d.rows("select count(*) from pg_indexes where indexname = 'mi'")], [[["5"]], [["1"]]]);
    d.run("create view sec with (security_invoker = true) as select 1 as a");
    const sec = { schema: "public", name: "sec", kind: "view" };
    go(D.saveViewSql("pg", sec, "select 2 as a", { definition: parseDefinition("pg", d.run(definitionSql("pg", d.db, sec)), sec).sql }));
    assert.match(d.rows("select reloptions::text from pg_class where relname = 'sec'")[0][0], /security_invoker=true/);
    const f = parseCatalog("pg", d.run(catalogSql("pg", d.db))).find((x) => x.name === "f");
    go(D.renameSql("pg", f, "g")); go(D.schemaSql("pg", { ...f, name: "g" }, "other")); go(D.dropSql("pg", { ...f, name: "g", schema: "other" }));
    go(D.ownerSql("pg", T, "shop")); go(D.schemaSql("pg", T, "other"));
    assert.throws(() => D.ownerSql("mysql", T, "x"), /MySQL has no owners/);
    assert.throws(() => D.dropSql("pg", { ...f, args: "); drop table o; --" }));
  } finally { d.close(); }
});

test("mysql: a change keeps the rest of the column", (t) => {
  const d = open("mysql");
  if (!d) return t.skip("not running");
  try {
    d.run("create table o (id bigint unsigned auto_increment primary key, s varchar(20) character set latin1 collate latin1_german1_ci not null default 'a''b\\\\' comment 'it''s', at timestamp(3) null default current_timestamp(3) on update current_timestamp(3), n int, g int generated always as (n * 2) virtual, e enum('a','b;') default 'a'); insert into o (s, n) values ('ä', 1)");
    const T = { schema: "", name: "o", kind: "table" };
    const change = (map, order = (x) => x) => { const before = d.columns(T); const r = D.columnChangesSql("mysql", T, before, order(keep(before).map((c) => ({ ...c, ...map[c.name] }))), {}); assert.ok(wasSaved("mysql", d.run(r.sql))); return Object.fromEntries(d.columns(T).map((c) => [c.name, c])); };
    const was = Object.fromEntries(d.columns(T).map((c) => [c.name, c]));
    const by = change({ s: { type: "varchar(40)" }, at: { nullable: false }, e: { type: "enum('a','b;','c')" }, id: { comment: "x" } }, (c) => [c[1], c[0], ...c.slice(2).reverse()]);
    assert.deepEqual(d.columns(T).map((c) => c.name), ["s", "id", "e", "g", "n", "at"]);
    assert.deepEqual({ ...by.s, type: "" }, { ...was.s, type: "" });
    assert.deepEqual([by.at.extra, by.at.default, by.id.extra, by.id.key, by.g.generated], [was.at.extra, was.at.default, "auto_increment", "PRI", was.g.generated]);
    const swapped = change({ s: { name: "at", type: "varchar(41)" }, at: { name: "s" } });
    assert.deepEqual([swapped.at.type, swapped.s.type], ["varchar(41)", "timestamp(3)"]);
    assert.throws(() => change({ n: { name: "m" } }), /generated column dependency/);
    assert.throws(() => D.renameSql("mysql", { kind: "procedure", name: "p" }, "q"), /can't rename a procedure/);
  } finally { d.close(); }
});

test("sqlite: a rebuild keeps rules, links, indexes, triggers, views and the counter", (t) => {
  const d = open("sqlite");
  if (!d) return t.skip("no python3");
  try {
    d.run(`create table c (id integer primary key); create table "or;der" ( -- the orders
  id integer primary key autoincrement, -- its number
  c_id int constraint k references c(id) on delete set null on update set default deferrable initially deferred,
  "a,b" varchar ( 10 , 2 ) not null on conflict replace default (1 + 2) collate nocase check ("a,b" <> ')'), /* two */
  up text generated always as (upper("a,b")) stored, 'str' text default -5, e text default 'it''s, ok', gone int unique,
  unique (c_id, e), constraint chk check (e <> 'x, y'), foreign key (gone) references c(id) -- last
);
create table child (id int, o int references "or;der"(id) on delete cascade); create index i on "or;der" (e) where e > ''; create index ig on "or;der"(gone); create view v as select id, e from "or;der";
create trigger tr after insert on "or;der" begin insert into child values (new.id, new.id); select 1; end; create trigger tr2 after delete on c begin update "or;der" set e = 'c' where c_id = old.id; end;
insert into c values (1); insert into "or;der" (c_id, e) values (1, 'a'), (1, 'b'); delete from "or;der" where id = 2; insert into child values (9, 77)`);
    const T = { schema: "", name: "or;der", kind: "table" };
    const read = () => { const before = d.columns(T); return [before, keep(before), { source: D.parseSource(d.run(D.sourceSql(T)), T.name), existingIndexes: d.indexes(T), rows: 1 }]; };
    const sqlOf = (name) => d.rows(`select sql from sqlite_master where name = '${name}'`)[0]?.[0];
    const old = { tr: sqlOf("tr"), v: sqlOf("v"), i: sqlOf("i") };
    let [before, after, options] = read();
    const made = D.readCreateTable(options.source.table);
    assert.deepEqual(made.columns.map((c) => [c.name, c.type, c.parts.map((p) => p.kind)]), [["id", "integer", ["primary"]], ["c_id", "int", ["references"]], ["a,b", "varchar ( 10 , 2 )", ["not", "default", "collate", "check"]],
      ["up", "text", ["generated"]], ["str", "text", ["default"]], ["e", "text", ["default"]], ["gone", "int", ["unique"]]]);
    assert.deepEqual(made.rules.map((r) => [r.kind, r.columns]), [["unique", ["c_id", "e"]], ["check", []], ["foreign", ["gone"]]]);
    const r = D.columnChangesSql("sqlite", T, before, after.filter((c) => c.name !== "gone").map((c) => (c.name === "e" ? { ...c, name: "state", type: "VARCHAR(5)", default: null } : c)), options);
    assert.ok(wasSaved("sqlite", d.run(r.sql)));
    assert.ok(r.warnings.some((w) => /rule|link/.test(w.title)));
    const now = sqlOf("or;der");
    for (const part of ["autoincrement", "constraint k references c(id) on delete set null on update set default deferrable initially deferred", 'not null on conflict replace default (1 + 2) collate nocase check ("a,b" <> \')\')', "default -5", 'unique (c_id, "state")', "constraint chk check (\"state\" <> 'x, y')"]) assert.ok(now.includes(part), `${part}\n${now}`);
    assert.ok(!/gone/.test(now));
    assert.deepEqual([sqlOf("tr"), sqlOf("ig")], [old.tr, undefined]);
    assert.match(sqlOf("i"), /"state"\) where "state" > ''/);
    assert.match(sqlOf("v"), /"state"/);
    assert.match(sqlOf("tr2"), /set "state" = 'c'/);
    assert.deepEqual(d.rows(`select id, c_id, "a,b", up, str, state from "or;der"`), [["1", "1", "3", "3", "-5", "a"]]);
    d.run(`insert into "or;der" (c_id, state) values (1, 'n')`);
    assert.deepEqual(d.rows(`select max(id) from "or;der"`)[0][0], "3"); // 2 was used before
    assert.deepEqual(d.links({ name: "child" }).map((x) => [x.toTable, x.onDelete]), [["or;der", "cascade"]]);
    assert.equal(d.rows("pragma integrity_check")[0][0], "ok");

    // Someone changed the table meanwhile.
    [before, after, options] = read();
    d.run(`alter table "or;der" add column late int`);
    const stale = D.columnChangesSql("sqlite", T, before, after.map((c) => (c.name === "c_id" ? { ...c, type: "TEXT" } : c)), options);
    assert.throws(() => d.run(stale.sql), /DBX_TABLE_CHANGED/);
    assert.ok(d.columns(T).some((c) => c.name === "late"));
    // A view that needs the column stops the drop, and links must stay whole.
    [before, after, options] = read();
    assert.throws(() => d.run(D.columnChangesSql("sqlite", T, before, after.filter((c) => c.name !== "state"), options).sql), /no such column/);
    assert.throws(() => d.run(D.columnChangesSql("sqlite", T, before, [...after, col("x", "int", { default: "55" })], { ...options, foreignKeys: { add: [{ columns: ["x"], toTable: "c", toColumns: ["id"] }] } }).sql), /DBX_BROKEN_LINKS/);
    assert.equal(d.rows("select count(*) from child")[0][0], "4");
    assert.equal(d.rows("select count(*) from sqlite_master where name like 'dbx%'")[0][0], "0");
    // A new column with the name of a renamed one.
    d.run(D.columnChangesSql("sqlite", T, before, [...after.map((c) => (c.name === "late" ? { ...c, name: "later" } : c)), col("late", "TEXT", { default: "current_date", nullable: false })], options).sql);
    assert.deepEqual(d.columns(T).slice(-2).map((c) => [c.name, c.type]), [["later", "INT"], ["late", "TEXT"]]);
    // WITHOUT ROWID and STRICT stay.
    d.run("create table w (k text primary key, v int) strict, without rowid; insert into w values ('a', 1)");
    const W = { name: "w", kind: "table" };
    before = d.columns(W);
    d.run(D.columnChangesSql("sqlite", W, before, keep(before).reverse().map((c) => (c.name === "v" ? { ...c, nullable: false } : c)), { source: D.parseSource(d.run(D.sourceSql(W)), "w") }).sql);
    assert.match(sqlOf("w"), /"v" int NOT NULL,[\s\S]*strict, without rowid/i);
  } finally { d.close(); }
});

test("nothing but a type or a default gets into the SQL", () => {
  const T = { schema: "public", name: "t", kind: "table" };
  const before = [col("a", "int", { was: "a" })];
  for (const engine of ["pg", "mysql", "sqlite"]) {
    for (const type of ["int; drop table t", "int, drop column a", "int) ; --", "int -- x", "int /* x */", "int default 5", "int not null", "int using 1", "(int", "int)", "'x'", ";", "int\\g", "$$x$$", "int = 1"]) {
      assert.throws(() => D.columnChangesSql(engine, T, before, [{ ...before[0], type }], { source: { table: "create table t (a int)", objects: [], others: [] } }), undefined, `${engine} ${type}`);
    }
    for (const d of ["1; drop table t", "1, drop column a", "1) --", "'a", "1 /* */", ...(engine === "mysql" ? [] : engine === "pg" ? ["'\\'; drop table t; --'"] : []), "(1", "f(1", "1\\g"]) {
      assert.throws(() => D.createTableSql(engine, T, [col("a", "int", { default: d })]), undefined, `${engine} ${d}`);
    }
    assert.throws(() => D.createTableSql(engine, T, [col("a", "int"), col("a", "int")]), /two columns/);
    assert.throws(() => D.createTableSql(engine, { ...T, name: " " }, [col("a", "int")]), /Enter a table name/);
    assert.throws(() => D.createTableSql(engine, T, [col("a", "int")], { foreignKeys: [{ columns: ["a"], toTable: "b", onDelete: "cascade; drop" }] }), /Not a rule/);
    for (const type of ["varchar(20)", "numeric(10, 2)", "double precision"]) D.safeType(engine, type);
  }
  D.safeType("pg", 'other."My type"[]');
  D.safeType("mysql", "enum('a','b,)')");
  D.safeType("mysql", "varchar(20) character set latin1");
  assert.deepEqual(D.columnChangesSql("pg", T, [col("a", "numeric(5,2)")], [col("a", "integer", { was: "a" })], { rows: 1 }).warnings.map((w) => w.tone), ["danger", "note"]);
  assert.deepEqual(D.columnChangesSql("pg", T, [col("a", "varchar(5)")], [col("a", "text", { was: "a" })]).warnings, []);
});
