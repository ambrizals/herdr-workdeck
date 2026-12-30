import { test } from "node:test";
import assert from "node:assert/strict";
import { editingOver, effectsOf, environmentOf, mayRun, parseSettings, RULES, rulesOf } from "./env.js";
import { runnable, splitStatements, statementAt } from "./logic.js";

const on = { editing: true, named: true };
const sql = (text, engine = "pg", rules = RULES.production, state = on, more = {}) => mayRun(rules, state, { type: "sql", sql: text, engine, ...more });

test("the starting rules, and what a person chose", () => {
  assert.equal(environmentOf({ id: "a", production: true }, {}).key, "production");
  assert.deepEqual(environmentOf({ id: "a", production: true }, parseSettings('{"a":{"environment":"local"}}')), { key: "local", guessed: false });
  assert.equal(environmentOf({ id: "shop-staging-db" }, {}).key, "staging");
  assert.equal(environmentOf({ id: "a", name: "product-db" }, {}).key, "local");
  const saved = parseSettings('{"a":{"environment":"production","rules":{"drop":"ask","offAfter":"x","readOnly":1}},"b":{"environment":"__proto__"},"c":3}');
  assert.deepEqual(rulesOf({ id: "a" }, saved), { ...RULES.production, drop: "ask" });
  assert.equal(environmentOf({ id: "b" }, saved).guessed, true);
  assert.deepEqual({ ...parseSettings("") }, {});
  assert.throws(() => parseSettings("{oops"));
  assert.equal(editingOver(RULES.production, 0, 14 * 60_000), false);
  assert.equal(editingOver(RULES.production, 0, 15 * 60_000), true);
  assert.equal(editingOver(RULES.local, 0, 1e12), false);
});

test("the order of the steps", () => {
  const r = RULES.production;
  assert.equal(mayRun(r, {}, { type: "editing" }).needs, "name");
  assert.equal(mayRun(r, { named: true }, { type: "editing" }).ok, true);
  assert.equal(mayRun(RULES.staging, {}, { type: "editing" }).ok, true);
  assert.equal(mayRun(r, {}, { type: "rows" }).needs, "name");
  assert.equal(mayRun(RULES.staging, {}, { type: "rows" }).needs, "editing");
  assert.equal(mayRun(r, on, { type: "rows" }).needs, "review");
  assert.equal(mayRun(r, { ...on, reviewed: true }, { type: "rows" }).ok, true);
  assert.equal(mayRun(RULES.local, on, { type: "rows" }).ok, true);
  assert.equal(mayRun(RULES.local, on, { type: "columns" }).needs, "review");
  for (const type of ["drop", "empty"]) {
    assert.deepEqual([mayRun(r, { ...on, reviewed: true }, { type }).ok, mayRun(r, on, { type }).needs], [false, null]);
    assert.equal(mayRun(RULES.local, on, { type }).needs, "review");
  }
  assert.equal(mayRun(r, { ...on, reviewed: true }, { type: "typo" }).ok, false);
  assert.equal(mayRun(r, { ...on, reviewed: true }, undefined).ok, false);
});

test("reads pass without editing, writes don't", () => {
  for (const [q, e] of [["select 1"], ["with a as (select 1) select * from a"], ["select replace(a, 'x', 'y') from t", "mysql"], ["select 'drop table x'"],
    ["select 1 -- drop table x"], ["select \"drop\" from t"], ["explain select 1"], ["pragma table_info(t)", "sqlite"], ["select t.delete from t"],
    ["select truncate(1.234, 2)", "mysql"]]) {
    assert.equal(sql(q, e, RULES.production, {}).ok, true, q);
  }
  for (const [q, e] of [["with a as (delete from t where id = 1 returning *) select * from a"], ["WITH a AS (InSeRt into t values (1) returning 1) select 1"],
    ["select 1; update t set a = 1 where b = 2"], ["explain analyze delete from t where a = 1"], ["select * into t2 from t"], ["pragma user_version = 3", "sqlite"],
    ["/*!50000 insert into t values (1) */", "mysql"], ["do $$ begin perform 1; end $$"], ["vacuum"], ["select 1;;;set x = 1"], ["call p()", "mysql"], ["xyz"]]) {
    assert.equal(effectsOf(q, e ?? "pg").writes, true, q);
    assert.equal(sql(q, e, RULES.production, {}).ok, false, q);
  }
});

test("a drop or an emptied table can't hide", () => {
  const reviewed = { ...on, reviewed: true };
  for (const [q, e] of [["drop table t"], ["DrOp TaBlE t"], ["/* x */ drop /* y */ table t"], ["--x\ndrop\ntable t"], ["select 1; drop table t"], ["select 1;/**/drop table t"],
    ["/* /* */ */ drop table t"], ["truncate t"], ["TRUNCATE TABLE t"], ["delete from t"], ["with x as (delete from t returning 1) select 1 where true"], ["delete from t where a = 1; delete from t"],
    ["select '\\'; drop table t; --'"], ["select E'\\'; ' ; drop table t"], ["do $$ begin execute 'drop table t'; end $$"], ["do $a$ begin truncate t; end $a$"],
    ["prepare a from 'drop table t'", "mysql"], ["/*!50000 drop table t */", "mysql"], ["/*M! drop table t */", "mysql"], ["select 1 # x\n; drop table t", "mysql"],
    ["select 1 # 2; drop table t"], ["select 1--1; drop table t", "mysql"], ["select 1\\g drop table t", "mysql"], ["select 'a\\'; drop table t; -- '", "mysql"],
    ["alter table t drop partition p1", "mysql"], ["alter table t truncate partition p1", "mysql"], ["create or replace table t (a int)", "mysql"], ["drop database shop"], ["drop view v"],
    ["delete t from t join u", "mysql"], ["delete from t returning (select 1 where true)"], ["select dblink_exec('x', 'drop table t')"], ["drop table `t;`", "sqlite"], ["select [a;b]; drop table t", "sqlite"],
    ["drop table t; select '"]]) {
    const r = sql(q, e, RULES.production, reviewed);
    assert.deepEqual([r.ok, r.needs], [false, null], q);
    assert.equal(sql(q, null, RULES.production, reviewed).ok, false, `no engine: ${q}`);
  }
  for (const [q, e] of [["delete from t where id = 1"], ["alter table t drop column a"], ["update t set a = 1"], ["insert into t values ('drop table x')"],
    ["create table a (b int references c on delete cascade)"], ["insert or replace into t values (1)", "sqlite"]]) assert.equal(sql(q, e, RULES.production, reviewed).ok, true, q);
  assert.equal(sql("call p()", "mysql", RULES.production).needs, "review");
  assert.equal(sql("drop table t", "pg", RULES.local).needs, "review");
});

test("client commands and protected tables", () => {
  for (const q of ["\\! rm x", "select 1 \\! rm x", "system rm x", "source /x"]) assert.equal(sql(q, "mysql", RULES.local).needs, null, q);
  assert.equal(sql("\\! rm x", "pg", RULES.local).ok, false);
  const p = { protected: ["public.orders"] };
  assert.equal(sql('update "Orders" set a = 1', "pg", RULES.local, on, p).ok, false);
  assert.equal(sql("select * from orders", "pg", RULES.local, on, p).ok, true);
  assert.equal(sql("update items set a = 1", "pg", RULES.local, on, p).ok, true);
  assert.equal(mayRun(RULES.local, on, { type: "rows", table: { schema: "public", name: "orders" }, ...p }).ok, false);
  assert.equal(mayRun(RULES.local, on, { type: "rows", table: { schema: "audit", name: "orders" }, ...p }).ok, true);
});

test("statements with a body stay whole", () => {
  const trig = "create trigger a after insert on t begin update t set b = case when 1 then 2 end; select 1; end";
  assert.deepEqual(splitStatements(`${trig}; select 2`, "sqlite"), [trig, "select 2"]);
  assert.equal(statementAt(`select 1;\n${trig};\nselect 3`, 30, "sqlite"), trig);
  const proc = "create procedure p() begin if 1 then select 1; end if; case 1 when 1 then select 2; end case; end";
  assert.deepEqual(splitStatements(`${proc}; select 2`, "mysql"), [proc, "select 2"]);
  assert.match(runnable("mysql", proc), /^DELIMITER \$\$\ncreate/);
  assert.equal(runnable("mysql", "select 1;"), "select 1;");
  assert.deepEqual(splitStatements("select 1 # 2; select 3", "pg"), ["select 1 # 2", "select 3"]);
});
