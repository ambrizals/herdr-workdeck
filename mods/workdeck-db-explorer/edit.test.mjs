// Reading and saving rows, on real databases; skipped where one isn't there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NULL_MARK, runnable } from "./logic.js";
import { cellSql, changesSql, conflictOf, countSql2, DEFAULT, explainError, NOW, parseCell, parseRows2, rowKey, rowsSql2, seen, textLiteral, wasSaved } from "./edit.js";
import { open } from "./testkit.mjs";

const NASTY = ["", NULL_MARK, "NULL", "'", "''", "\\", "\\'", "\\\\", "a\\nb", "a\nb", "a\r\nb\r", "\ttab ", " lead", "trail ", "é ü 漢字 🙂 e\u0301", '"q"', "`b`", "$$x$$", "$1 :a :'b' %s {0}", "'; DROP TABLE t; --",
  "\\'; DROP TABLE t; -- ", "/* c */ -- x", "a,b;c", "<a>&amp;</a>", "DBX_SAVED", "0x41", "x\u001ay", "\\N", "\\g", "\\!", "50%_|", "{}", "delimiter ;;\nfoo", "?"];

const T = { schema: "public", name: 'My "T`a\\b;\'e', kind: "table" };
const q = (e, n) => (e === "mysql" ? `\`${n.replaceAll("`", "``")}\`` : `"${n.replaceAll('"', '""')}"`);

for (const engine of ["pg", "mysql", "sqlite"]) {
  const using = (title, fn) => test(`${engine}: ${title}`, async (t) => {
    const d = open(engine);
    if (!d) return t.skip("not running");
    // Loads a table the way the grid does.
    const load = (table, options) => {
      const columns = d.columns(table);
      const key = rowKey(columns, d.indexes(table));
      const r = parseRows2(engine, d.run(rowsSql2(engine, table, columns, { key, ...options }), { readOnly: true }), columns);
      const rows = r.rows.map((row, i) => { const s = seen(columns, row, r.marks[i]); return { row, seen: s, key: Object.fromEntries((key ?? []).map((k) => [k, s[k]])) }; });
      return { columns, key, rows, marks: r.marks, save: (changes) => save(table, columns, key, changes) };
    };
    const save = (table, columns, key, changes) => { const out = d.run(changesSql(engine, table, columns, key, changes).sql); assert.equal(wasSaved(engine, out), true, out); return out; };
    const refused = (l, changes) => { try { l.save(changes); } catch (e) { const c = conflictOf(engine, e.message); assert.ok(c, e.message); return c; } assert.fail("it was saved"); };
    try { await fn({ d, load, save, refused }); } finally { d.close(); }
  });
  const table = (name) => ({ schema: "public", name, kind: "table" });

  using("every text comes back the same: inserted, edited, searched, matched, deleted", ({ d, load }) => {
    const n = q(engine, T.name);
    const c = q(engine, "select 'x` \\ \"");
    d.run(`create table ${n} (id ${engine === "sqlite" ? "integer" : "int"} primary key, ${c} ${engine === "mysql" ? "varchar(200)" : "text"}, ${q(engine, "Order")} ${engine === "mysql" ? "text" : "text"})`);
    const name = "select 'x` \\ \"";
    let l = load(T);
    l.save(NASTY.map((v, i) => ({ type: "insert", values: { id: String(i), [name]: v, Order: i % 2 ? null : v } })));
    l = load(T);
    assert.deepEqual(l.rows.map((r) => r.row[1]), NASTY);
    assert.deepEqual(l.rows.map((r) => r.row[2]), NASTY.map((v, i) => (i % 2 ? null : v)));
    // Every value as `before`, and as a new value in the other column.
    l.save(l.rows.map((r) => ({ type: "update", key: r.key, before: r.seen, after: { Order: r.row[1], [name]: null } })));
    l = load(T);
    assert.deepEqual(l.rows.map((r) => r.row.slice(1)), NASTY.map((v) => [null, v]));
    for (const [i, v] of NASTY.entries()) {
      const hit = load(T, { filters: [{ column: "Order", op: "is", value: v }] }).rows.map((r) => r.row[2]);
      assert.ok(hit.includes(v), `is ${JSON.stringify(v)}`);
      if (engine !== "mysql") assert.deepEqual(hit, [v]);
      if (i < 25) assert.ok(load(T, { filters: [{ column: "Order", op: "contains", value: v }] }).rows.some((r) => r.row[2] === v), `contains ${JSON.stringify(v)}`);
      const cell = parseCell(engine, d.run(cellSql(engine, T, l.key, { id: String(i) }, "Order", l.columns), { readOnly: true }));
      assert.deepEqual(cell, { found: true, value: v, blob: false });
    }
    assert.equal(load(T, { search: "drop table" }).rows.length, 2);
    assert.equal(load(T, { search: "50%" }).rows.length, 1);
    assert.equal(parseCell(engine, d.run(cellSql(engine, T, l.key, { id: "999" }, "Order", l.columns))).found, false);
    l.save(l.rows.map((r) => ({ type: "delete", key: r.key, before: r.seen })));
    assert.equal(load(T).rows.length, 0);
  });

  using("a text key with quotes, letter case and trailing blanks", ({ d, load, refused }) => {
    const t = table("k");
    d.run(`create table k (k ${engine === "mysql" ? "varchar(50)" : "text"} primary key, v int)`);
    let l = load(t);
    const keys = NASTY.filter((v) => v.length < 40 && (engine !== "mysql" || !["\ttab ", "trail "].includes(v)));
    l.save(keys.map((k, i) => ({ type: "insert", values: { k, v: String(i) } })));
    l = load(t);
    l.save(l.rows.map((r) => ({ type: "update", key: r.key, before: r.seen, after: { v: "7" } })));
    assert.ok(load(t).rows.every((r) => r.row[1] === "7"));
    l.save([{ type: "insert", values: { k: "abc", v: "1" } }]);
    assert.deepEqual(refused(l, [{ type: "delete", key: { k: "ABC" }, before: { v: "1" } }]), { index: 0, reason: "changed", found: 0 });
  });

  using("one conflict and nothing is saved; it says which change", ({ d, load, refused }) => {
    d.run("create table o (id int primary key, s varchar(20), n int); insert into o values (1, 'a', 1), (2, 'b', null), (3, 'c', 3)");
    const t = table("o");
    const l = load(t);
    const [r1, r2, r3] = l.rows;
    d.run("update o set n = 5 where id = 2");
    const changes = [{ type: "insert", values: { id: "9", s: "new" } }, { type: "update", key: r1.key, before: r1.seen, after: { s: "x" } }, { type: "update", key: r2.key, before: r2.seen, after: { s: "y" } }, { type: "delete", key: r3.key, before: r3.seen }];
    assert.deepEqual(refused(l, changes), { index: 2, reason: "changed", found: 0 });
    assert.deepEqual(load(t).rows.map((r) => r.row), [["1", "a", "1"], ["2", "b", "5"], ["3", "c", "3"]]);
    // A row that is gone, and letter case that differs.
    d.run("delete from o where id = 3; update o set s = 'A' where id = 1");
    assert.equal(refused(l, [{ type: "delete", key: r3.key, before: r3.seen }]).index, 0);
    assert.equal(refused(l, [{ type: "delete", key: r1.key, before: r1.seen }]).index, 0);
    // An ordinary error also takes everything back.
    assert.throws(() => load(t).save([{ type: "insert", values: { id: "10" } }, { type: "insert", values: { id: "1" } }]), (e) => conflictOf(engine, e.message) === null);
    assert.equal(load(t).rows.length, 2);
    // Writing the value that is already there is fine.
    const [now] = load(t).rows;
    load(t).save([{ type: "update", key: now.key, before: now.seen, after: { s: now.row[1] } }]);
    // A deleted row makes room for a new one with the same key.
    load(t).save([{ type: "insert", values: { id: "1", s: "again" } }, { type: "delete", key: now.key, before: now.seen }]);
    assert.equal(load(t).rows[0].row[1], "again");
    // A key can change.
    const [again] = load(t).rows;
    load(t).save([{ type: "update", key: again.key, before: again.seen, after: { id: "77" } }]);
    assert.deepEqual(load(t).rows.map((r) => r.row[0]), ["2", "77"]);
  });

  using("two people save the same row at the same time: one wins", async ({ d, load }) => {
    d.run("create table o (id int primary key, n int); insert into o values (1, 0), (2, 0)");
    const t = table("o");
    const l = load(t);
    const [a, b] = l.rows;
    for (let round = 0; round < 3; round++) {
      const now = load(t).rows;
      const jobs = [1, 2, 3, 4].map((i) => d.more(changesSql(engine, t, l.columns, l.key, [
        { type: "update", key: a.key, before: now[0].seen, after: { n: String(round * 10 + i) } },
        { type: "update", key: b.key, before: now[1].seen, after: { n: String(round * 10 + i) } }]).sql));
      const done = await Promise.all(jobs);
      const won = done.filter((x) => x.out && wasSaved(engine, x.out));
      assert.equal(won.length, 1, done.map((x) => x.error?.message ?? "saved").join(" | "));
      for (const x of done.filter((y) => y.error)) assert.ok(conflictOf(engine, x.error.message)?.reason === "changed", x.error.message);
      const after = load(t).rows.map((r) => r.row[1]);
      assert.equal(after[0], after[1]);
    }
  });

  using("someone holds the row while we save: we wait, then see their change", async ({ d, load }) => {
    d.run("create table o (id int primary key, n int); insert into o values (1, 0)");
    const t = table("o");
    const l = load(t);
    const [a] = l.rows;
    const theirs = engine === "sqlite" ? null : engine === "pg" ? "begin; update o set n = 5; select pg_sleep(2); commit" : "start transaction; update o set n = 5; select sleep(2); commit";
    if (!theirs) return;
    const hold = d.more(theirs);
    await new Promise((r) => setTimeout(r, 700));
    const mine = await d.more(changesSql(engine, t, l.columns, l.key, [{ type: "update", key: a.key, before: a.seen, after: { n: "9" } }]).sql);
    await hold;
    assert.deepEqual(conflictOf(engine, mine.error.message), { index: 0, reason: "changed", found: 0 });
    assert.equal(load(t).rows[0].row[1], "5");
  });

  using("long cells are cut for display and never written back", ({ d, load, refused }) => {
    const long = `${"é🙂'\\".repeat(300)}end`;
    d.run(`create table o (id int primary key, s ${engine === "mysql" ? "mediumtext" : "text"}, n int)`);
    const t = table("o");
    let l = load(t);
    l.save([{ type: "insert", values: { id: "1", s: long, n: "1" } }]);
    l = load(t);
    const [r] = l.rows;
    assert.deepEqual([[...r.row[1]].length, l.marks[0][1].cut], [500, 1203]);
    assert.throws(() => l.save([{ type: "insert", values: { id: "2", s: r.seen.s } }]), /Open the whole value/);
    assert.throws(() => l.save([{ type: "update", key: r.key, before: r.seen, after: { s: r.seen.s } }]), /Open the whole value/);
    l.save([{ type: "update", key: r.key, before: r.seen, after: { n: "2" } }]);
    const cell = parseCell(engine, d.run(cellSql(engine, t, l.key, r.key, "s", l.columns), { readOnly: true }));
    assert.equal(cell.value, long);
    assert.deepEqual(load(t, { full: true }).rows[0].row[1], long);
    // Someone changes the part that wasn't shown, with the same length and with another.
    d.run("update o set s = replace(s, 'end', 'END')");
    assert.equal(refused(l, [{ type: "update", key: r.key, before: { ...r.seen, n: "2" }, after: { n: "3" } }]).reason, "changed");
    d.run(`update o set s = ${engine === "mysql" ? "concat(s, 'x')" : "s || 'x'"}`);
    assert.equal(refused(l, [{ type: "update", key: r.key, before: { ...r.seen, n: "2" }, after: { n: "3" } }]).reason, "changed");
    // A value longer than one command argument on Linux.
    const huge = "0123456789abcdé\n".repeat(20000);
    const now = load(t).rows[0];
    l.save([{ type: "update", key: now.key, before: now.seen, after: { s: huge } }]);
    assert.equal(parseCell(engine, d.run(cellSql(engine, t, l.key, r.key, "s", l.columns))).value, huge);
    assert.throws(() => l.save([{ type: "update", key: r.key, before: {}, after: { s: "x".repeat(1_000_000) } }]), /too much/);
  });

  using("NULL, empty text, DEFAULT and NOW stay apart; keys without a primary key", ({ d, load, refused }) => {
    d.run(`create table o (a int not null, b int not null, s varchar(20) default 'std', n int default 7, at ${engine === "pg" ? "timestamptz" : "datetime"}, unique (a, b)); create unique index maybe on o (n)`);
    const t = table("o");
    let l = load(t);
    assert.deepEqual(l.key, ["a", "b"]);
    l.save([{ type: "insert", values: { a: "1", b: "1", s: "", n: null, at: NOW } }, { type: "insert", values: { a: "1", b: "2", s: null, n: DEFAULT } }, { type: "insert", values: { a: "2", b: "2", s: NULL_MARK, n: "1" } }]);
    l = load(t);
    assert.deepEqual(l.rows.map((r) => r.row.slice(2, 4)), [["", null], [null, "7"], [NULL_MARK, "1"]]);
    assert.match(l.rows[0].row[4], /^20\d\d-/);
    l.save(l.rows.map((r) => ({ type: "update", key: r.key, before: r.seen, after: { s: r.row[2] === "" ? null : r.row[2] === null ? "" : DEFAULT } })));
    l = load(t);
    assert.deepEqual(l.rows.map((r) => r.row[2]), [null, "", "std"]);
    assert.equal(refused(l, [{ type: "delete", key: l.rows[0].key, before: { ...l.rows[0].seen, s: "" } }]).index, 0);
    assert.equal(refused(l, [{ type: "delete", key: l.rows[1].key, before: { ...l.rows[1].seen, s: null } }]).index, 0);
    assert.deepEqual(load(t, { filters: [{ column: "s", op: "is not", value: "std" }] }).rows.length, 2);
    assert.deepEqual(load(t, { filters: [{ column: "s", op: "null" }], sort: [{ column: "a", desc: true }] }).rows.length, 1);
    assert.deepEqual(load(t, { sort: [{ column: "a", desc: true }], limit: 1, offset: 1 }).rows[0].row.slice(0, 2), ["1", "1"]);
    assert.match(d.run(countSql2(engine, t, l.columns, { filters: [{ column: "a", op: "<=", value: "1" }] })), /2/);
  });

  using("types", ({ d, load }) => {
    const t = table("o");
    const big = "9007199254740993";
    const make = {
      pg: `create type mood as enum ('ok', 'it''s'); create table o (id bigint generated always as identity primary key, big bigint, num numeric(30,5), f float8, b boolean, bin bytea, j json, jb jsonb, arr text[], e mood, u uuid, d date, ts timestamptz, iv interval, twice bigint generated always as (big * 2) stored, c char(5), x xml, p point)`,
      mysql: `create table o (id bigint unsigned auto_increment primary key, big bigint unsigned, num decimal(30,5), f double, b tinyint(1), bin blob, j json, bits bit(8), e enum('ok','it''s','2'), d date, ts datetime(3), twice decimal(40) generated always as (big * 2) stored, fl float, vb varbinary(20), se set('a','b'), y year, g point)`,
      sqlite: "create table o (id integer primary key autoincrement, big bigint, num numeric, f real, b boolean, bin blob, j json, any_, e text, twice integer generated always as (big * 2) stored)",
    }[engine];
    d.run(make);
    const values = {
      pg: { id: "18", big, num: "1234567890123456789012345.12345", f: "0.1", b: "true", bin: "\\x00ff5c27", j: '{"a": "it\'s \\\\ \\u00e9",  "a":1}', jb: '{"a": 12345678901234567890}', arr: '{a,"b,\\"c\\\\",NULL,"NULL"}', e: "it's", u: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", d: "2026-02-28", ts: "2026-01-01 10:00:00.123456+00", iv: "1 day 02:00:00", c: "ab   ", x: "<a>&lt;</a>", p: "(1,2)" },
      mysql: { id: "18446744073709550000", big: "9007199254740993", num: "1234567890123456789012345.12345", f: "0.1", b: "1", bin: "0x00FF5C27", j: '{"a": "it\'s \\\\ é"}', bits: "129", e: "it's", d: "2026-02-28", ts: "2026-01-01 10:00:00.123", fl: "1.1", vb: "0x00", se: "a,b", y: "2026", g: "0x00000000010100000000000000000000000000000000000000" },
      sqlite: { id: "5", big: "9223372036854775807", num: "1.5", f: "0.30000000000000004", b: "1", bin: "0x00FF5C27", j: '{"a": 1}', any_: "12", e: "1.0" },
    }[engine];
    let l = load(t);
    l.save([{ type: "insert", values }]);
    l = load(t);
    const back = Object.fromEntries(l.columns.map((c, i) => [c.name, l.rows[0].row[i]]));
    for (const [k, v] of Object.entries(values)) assert.equal(back[k], k === "c" ? "ab" : v, k);
    // Each value as `before` and as a new value, then a copy of the row with everything it holds.
    const r = l.rows[0];
    const editable = Object.fromEntries(Object.entries(r.seen).filter(([k]) => !["twice", "id"].includes(k)));
    l.save([{ type: "update", key: r.key, before: r.seen, after: editable }]);
    const { id: _id, ...copy } = r.seen;
    l.save([{ type: "insert", values: copy }]);
    l = load(t, { full: true });
    assert.deepEqual(l.rows[0].row.slice(1), l.rows[1].row.slice(1));
    assert.throws(() => l.save([{ type: "update", key: r.key, before: {}, after: { twice: "1" } }]), /worked out by the database/);
    if (engine === "mysql") {
      assert.throws(() => l.save([{ type: "update", key: r.key, before: {}, after: { big: "1.7" } }]), /whole number/);
      assert.throws(() => l.save([{ type: "update", key: r.key, before: {}, after: { e: "3" } }]), /not one of/);
      l.save([{ type: "update", key: r.key, before: {}, after: { e: "2", b: "false" } }]);
      assert.throws(() => l.save([{ type: "update", key: r.key, before: {}, after: { d: "2026-02-31" } }]), /Incorrect date/);
    }
    if (engine === "sqlite") {
      assert.throws(() => l.save([{ type: "update", key: r.key, before: {}, after: { big: "9223372036854775808" } }]), /too large/);
      assert.deepEqual(d.rows("select typeof(bin), typeof(any_), typeof(e) from o where id = 5")[0], ["blob", "integer", "text"]);
    }
    for (const [k, v] of Object.entries(values)) if (!["j", "x", "p", "g", "c", "bin", "vb", "fl"].includes(k)) assert.ok(load(t, { filters: [{ column: k, op: "is", value: v }] }).rows.length >= 1, `is: ${k}`);
    for (const c of l.columns) load(t, { sort: [{ column: c.name, desc: true }], search: "a" });
  });

  using("a server that reads backslashes the other way", ({ d, load }) => {
    if (engine === "sqlite") return;
    if (engine === "pg") d.run(`alter database ${d.db} set standard_conforming_strings = off`);
    d.run("create table o (id int primary key, s varchar(100))");
    const pre = engine === "mysql" ? "SET SESSION sql_mode = 'NO_BACKSLASH_ESCAPES';\n" : "";
    const t = table("o");
    const l = load(t);
    d.run(pre + changesSql(engine, t, l.columns, l.key, NASTY.map((s, i) => ({ type: "insert", values: { id: String(i), s } }))).sql);
    assert.deepEqual(load(t).rows.map((r) => r.row[1]), NASTY);
    for (const [i, s] of NASTY.entries()) {
      const r = parseRows2(engine, d.run(pre + rowsSql2(engine, t, l.columns, { filters: [{ column: "s", op: "is", value: s }, { column: "id", op: "is", value: String(i) }] })), l.columns);
      assert.deepEqual(r.rows[0], [String(i), s]);
    }
  });
}

test("pg: a trigger that skips the row counts as a conflict; mysql: MyISAM saves one change at a time", (t) => {
  const pg = open("pg");
  const my = open("mysql");
  if (!pg || !my) return t.skip("not running");
  try {
    pg.run("create table o (id int primary key, n int); insert into o values (1, 1); create function no() returns trigger language plpgsql as 'begin return null; end'; create trigger x before update on o for each row execute function no()");
    const o = { schema: "public", name: "o" };
    assert.throws(() => pg.run(changesSql("pg", o, pg.columns(o), ["id"], [{ type: "update", key: { id: "1" }, before: {}, after: { n: "2" } }]).sql), /DBX_CONFLICT:0:0/);
    my.run("create table o (id int primary key, n int) engine = myisam; insert into o values (1, 1)");
    const one = { type: "update", key: { id: "1" }, before: { n: "1" }, after: { n: "2" } };
    assert.ok(wasSaved("mysql", my.run(changesSql("mysql", o, my.columns(o), ["id"], [one]).sql)));
    assert.throws(() => my.run(changesSql("mysql", o, my.columns(o), ["id"], [{ type: "insert", values: { id: "2" } }, one]).sql), (e) => /one at a time/.test(explainError("mysql", e.message)));
    assert.equal(my.rows("select count(*) from o")[0][0], "1");
  } finally { pg.close(); my.close(); }
});

test("which key: primary, else the shortest whole unique index", () => {
  const c = (name, nullable = false, key = "") => ({ name, nullable, key });
  const u = (names, more) => ({ kind: "unique", names, ...more });
  assert.deepEqual(rowKey([c("a", false, "PRI"), c("b")], []), ["a"]);
  assert.deepEqual(rowKey([c("a"), c("b"), c("c")], [u(["a", "b"]), u(["c"])]), ["c"]);
  assert.equal(rowKey([c("a", true), c("b")], [u(["a"]), u(["b"], { partial: true }), u([null, "b"]), { kind: "", names: ["b"] }, u(null)]), null);
  assert.equal(rowKey([c("a")]), null);
});

test("nothing is saved without a whole key, and errors name the change", () => {
  const cols = [{ name: "id", type: "integer", key: "PRI", extra: "" }, { name: "s", type: "text", key: "", extra: "" }];
  const t = { schema: "public", name: "o" };
  assert.throws(() => changesSql("pg", t, cols, null, [{ type: "delete", key: {}, before: {} }]), /no key/);
  assert.throws(() => changesSql("pg", t, cols, ["id"], [{ type: "delete", key: {}, before: {} }]), /missing/);
  assert.throws(() => changesSql("pg", t, cols, ["id"], [{ type: "insert", values: {} }, { type: "insert", values: { nope: "1" } }]), (e) => e.index === 1);
  assert.throws(() => changesSql("pg", t, cols, ["id"], [{ type: "drop" }]));
  assert.throws(() => rowsSql2("pg", t, cols, { sort: [{ column: "id; drop table o" }] }), /no column/);
  assert.throws(() => rowsSql2("pg", t, cols, { filters: [{ column: "id", op: "= 1; --", value: "1" }] }), /Not a filter/);
  assert.match(rowsSql2("pg", t, cols, { limit: "1; drop", offset: -4 }), /LIMIT 200$/);
  assert.throws(() => textLiteral("pg", "a\0"), /NUL/);
  assert.equal(wasSaved("pg", ""), false);
  assert.equal(wasSaved("pg", "dbx\n1\n"), false);
  const { lines } = changesSql("pg", t, cols, ["id"], [{ type: "update", key: { id: "1" }, before: { s: "a" }, after: { s: "b" } }, { type: "insert", values: { s: null } }]);
  assert.deepEqual(lines.map((l) => l.text).filter((x) => !x.startsWith("--")), ["BEGIN;", "UPDATE o", "  SET s = 'b'", "  WHERE id = 1;", "INSERT INTO o (s)", "  VALUES (NULL);", "COMMIT;"]);
});

test("a lost connection is never taken for saved", async (t) => {
  const pg = open("pg");
  const my = open("mysql");
  if (!pg || !my) return t.skip("not running");
  const o = { schema: "public", name: "o" };
  try {
    for (const [d, sleep, kill] of [[pg, "select pg_sleep(20);", `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${pg.db}' and pid <> pg_backend_pid()`],
      [my, "select sleep(20);", null]]) {
      d.run("create table o (id int primary key, n int); insert into o values (1, 1)");
      const { sql } = changesSql(d.engine, o, d.columns(o), ["id"], [{ type: "update", key: { id: "1" }, before: { n: "1" }, after: { n: "2" } }]);
      const running = d.more(sql.replace("COMMIT;", `${sleep}\nCOMMIT;`));
      await new Promise((r) => setTimeout(r, 1000));
      d.run(kill ?? `KILL ${d.rows(`select id from information_schema.processlist where db = '${d.db}' and command <> 'Sleep' and id <> connection_id()`)[0][0]}`);
      const r = await running;
      assert.ok(r.error || !wasSaved(d.engine, r.out));
      assert.equal(d.rows("select n from o")[0][0], "1");
    }
  } finally { pg.close(); my.close(); }
});

test("mysql: a routine with a body runs from the SQL tab", (t) => {
  const d = open("mysql");
  if (!d) return t.skip("not running");
  try {
    d.run(runnable("mysql", "create procedure p() begin select 1; if 1 then select ';' as x; end if; end;"));
    assert.deepEqual(d.rows("call p()"), [[";"]]);
  } finally { d.close(); }
});
