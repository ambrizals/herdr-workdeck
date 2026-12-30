// The catalog against real databases; skipped where one isn't there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { catalogSql, databaseInfoSql, definitionSql, enumCountsSql, enumValuesSql, groupCatalog, parseCatalog, parseDatabaseInfo, parseDefinition, parseEnumCounts, parseEnumValues, parseTableInfo, tableInfoSql } from "./catalog.js";
import { open } from "./testkit.mjs";

const SETUP = {
  pg: `create type level as enum ('standard', 'it''s', 'gold'); create type address as (street text, zip int); create domain pos as int check (value > 0);
create table customers (id int generated always as identity primary key, name text not null default 'a''b\\c', level level, w pos, up text generated always as (upper(name)) stored);
create table "Order s" (id serial primary key, customer_id int references customers on delete cascade, total numeric(10,2) default 0 check (total >= 0), unique (customer_id, total));
comment on table "Order s" is 'One row''s'; create index partial_i on customers (name) where id > 3;
create view open_orders as select o.id, c.name from "Order s" o join customers c on c.id = o.customer_id; create materialized view daily as select count(*) n from customers;
create function f(a int) returns int language sql as 'select a'; create function f(a text) returns int language sql as 'select 1'; create procedure p() language sql as 'select 1';
create function tf() returns trigger language plpgsql as 'begin return new; end'; create trigger tr before update on customers for each row execute function tf();
create sequence s; create schema empty; create table logs (id int, d date) partition by range (d); create table logs_1 partition of logs for values from ('2026-01-01') to ('2027-01-01');
insert into customers (name, level) values ('x', 'gold'), ('y', 'gold'), ('z', 'it''s'); create extension postgres_fdw; create server stock foreign data wrapper postgres_fdw; create foreign table far (id int) server stock options (table_name 'it''s')`,
  mysql: `create table customers (id int auto_increment primary key, name varchar(20) not null default 'a''b\\\\c', kind enum('a','it''s') default 'a', made timestamp default current_timestamp, e int default (1 + 2), t varchar(9) default (concat('x', 'y')), g int generated always as (length(name) + 1)) comment 'Peo''ple';
create table \`Order s\` (id int primary key, customer_id int, foreign key (customer_id) references customers(id) on delete cascade);
create view open_orders as select o.id, c.name from \`Order s\` o join customers c on c.id = o.customer_id; create procedure p() select 1; create function f(a int) returns int deterministic return a;
create trigger tr before update on customers for each row set new.name = new.name; create event ev on schedule every 1 day disable do select 1`,
  sqlite: `create table customers (id integer primary key, name text not null default 'a''b'); create table "Order s" (id integer primary key, customer_id int references customers on delete cascade);
create view open_orders as select o.id, c.name from "Order s" o join customers c on c.id = o.customer_id; create virtual table page_search using fts5(title); create index i on customers(name);
create trigger tr after insert on customers begin select 1; select 2; end`,
};

for (const engine of ["pg", "mysql", "sqlite"]) {
  test(`${engine}: the catalog, definitions and information`, (t) => {
    const d = open(engine);
    if (!d) return t.skip("not running");
    try {
      d.run(SETUP[engine]);
      const read = (sql) => d.run(sql, { readOnly: true });
      const items = parseCatalog(engine, read(catalogSql(engine, d.db)));
      const groups = groupCatalog(items, engine, "");
      const main = groups[0];
      const names = (kind) => main.groups.find((g) => g.kind === kind)?.items.map((i) => i.name) ?? [];
      assert.deepEqual(names("view"), ["open_orders"]);
      assert.deepEqual(names("trigger"), ["tr"]);
      const find = (kind, name) => items.find((i) => i.kind === kind && i.name === name);
      assert.equal(find("trigger", "tr").table, "customers");
      if (engine === "pg") {
        assert.deepEqual(groups.map((g) => g.schema), ["public", "empty", null]);
        assert.deepEqual(names("table").sort(), ["Order s", "customers", "logs"]);
        assert.deepEqual(names("function"), ["f", "f", "tf"]);
        assert.deepEqual(main.groups.find((g) => g.kind === "type").items.map((i) => i.tag), ["composite", "enum", "domain"]);
        assert.deepEqual([find("foreign", "far").tag, find("foreign", "far").detail], ["remote", "stock"]);
        assert.equal(find("table", "logs").partitions, 1);
        assert.deepEqual([names("matview"), names("procedure")], [["daily"], ["p"]]);
        const v = parseEnumValues(read(enumValuesSql(find("type", "level"))));
        assert.deepEqual(v, { values: ["standard", "it's", "gold"], usedBy: [{ schema: "public", table: "customers", column: "level" }] });
        assert.deepEqual(parseEnumCounts(read(enumCountsSql(v.usedBy))), { gold: 2, "it's": 1 });
      }
      if (engine === "mysql") assert.deepEqual([names("procedure"), names("function"), names("event")], [["p"], ["f"], ["ev"]]);
      if (engine === "sqlite") assert.deepEqual([names("virtual"), find("virtual", "page_search").tag, names("index"), names("table").length], [["page_search"], "fts5", ["i"], 2]);
      assert.deepEqual(groupCatalog(items, engine, "open").map((g) => g.groups.map((x) => x.kind)), [["view"]]);

      // Every definition can be read, and the ones of tables and views make the same thing again.
      for (const i of items.filter((x) => !["schema"].includes(x.kind))) {
        const def = parseDefinition(engine, read(definitionSql(engine, d.db, i)), i);
        assert.match(def.sql, /^CREATE [\s\S]*;\s*$|^create [\s\S]*;\s*$/, `${i.kind} ${i.name}: ${def.sql}`);
      }
      const view = parseDefinition(engine, read(definitionSql(engine, d.db, find("view", "open_orders"))), find("view", "open_orders"));
      assert.deepEqual(view.reads.map((r) => r.name).sort(), ["Order s", "customers"]);
      assert.match(view.body, /^\s*select/i);
      const orders = find("table", "Order s");
      const sql = parseDefinition(engine, read(definitionSql(engine, d.db, orders)), orders).sql;
      if (engine === "pg") {
        d.run(sql.replaceAll('"Order s"', '"Again"').replaceAll('"Order s_', '"Again_').replace(/nextval\('[^)]*\)/, "0"));
        assert.deepEqual(d.columns({ schema: "public", name: "Again" }).map((c) => c.type), d.columns(orders).map((c) => c.type));
      }

      const info = parseTableInfo(engine, read(tableInfoSql(engine, d.db, find("table", "customers"))));
      assert.deepEqual(info.primaryKey, ["id"]);
      assert.deepEqual(info.linksIn.map((x) => x.name).filter((n) => n !== "Again"), ["Order s"]);
      assert.deepEqual(info.usedBy.map((x) => x.name), engine === "pg" ? ["daily", "open_orders"] : ["open_orders"]);
      if (engine === "mysql") assert.deepEqual([info.comment, info.storage], ["Peo'ple", "InnoDB"]);
      if (engine === "pg") assert.equal(info.owner, "shop");
      const db = parseDatabaseInfo(engine, read(databaseInfoSql(engine, d.db)));
      assert.equal(db.views, 1);
      assert.ok(db.bytes > 0 && db.can.rows && db.can.columns, JSON.stringify(db));
      assert.match(db.version, { pg: /^Postgres 1\d/, mysql: /^MySQL 8\.4/, sqlite: /^SQLite 3/ }[engine]);

      // Defaults are SQL text, and extras are filled in.
      const col = Object.fromEntries(d.columns(find("table", "customers")).map((c) => [c.name, c]));
      assert.match(col.name.default, /^'a''b|^'a\\'b/);
      if (engine === "pg") assert.deepEqual([col.up.extra, col.up.generated !== "", col.level.options], ["generated, stored", true, ["standard", "it's", "gold"]]);
      if (engine === "mysql") assert.deepEqual([col.made.default, col.e.default, col.kind.options, col.kind.default, col.id.default], ["CURRENT_TIMESTAMP", "((1 + 2))", ["a", "it's"], "'a'", null]);
      assert.equal(d.links(orders)[0].onDelete, "cascade");
      const idx = d.indexes(find("table", "customers"));
      if (engine === "pg") assert.deepEqual(idx.map((x) => [x.primary, x.partial, x.names]), [[true, false, ["id"]], [false, true, ["name"]]]);
      if (engine === "mysql") assert.deepEqual(idx.map((x) => [x.primary, x.names]), [[true, ["id"]]]);
      if (engine === "sqlite") assert.deepEqual(idx.map((x) => [x.primary, x.names]), [[false, ["name"]]]);
    } finally { d.close(); }
  });
}
