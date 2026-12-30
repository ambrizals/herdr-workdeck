import test from "node:test";
import assert from "node:assert/strict";
import { buildTree } from "./tree.js";

const conn = { id: "a", engine: "pg", project: "shop" };
const items = [{ kind: "table", schema: "public", name: "orders" }, { kind: "type", schema: "public", name: "level" }, { kind: "table", schema: "audit", name: "log" }];
const group = (list, _engine, filter) => {
  const out = new Map();
  for (const it of list.filter((x) => x.name.includes(filter))) {
    const s = out.get(it.schema) ?? out.set(it.schema, { schema: it.schema, groups: [] }).get(it.schema);
    let g = s.groups.find((x) => x.kind === it.kind);
    if (!g) s.groups.push(g = { kind: it.kind, label: it.kind, items: [] });
    g.items.push(it);
  }
  return [...out.values()];
};
const open = { a: { expanded: true, databases: ["shop", "postgres"], dbs: { shop: { expanded: true, items } } } };
const keys = (rows) => rows.map((r) => `${r.kind}:${r.object?.name ?? r.group ?? r.schema ?? r.db ?? ""}${r.expanded === false ? "-" : ""}`);

test("tables start open, types and other schemas folded, system databases hidden", () => {
  assert.deepEqual(keys(buildTree([conn], open, { group })), ["project:", "conn:", "db:shop", "schema:public", "group:table", "object:orders", "group:type-", "schema:audit-"]);
});

test("what the person folded or opened is kept", () => {
  const folds = { "g/a/shop/public/table": false, "s/a/shop/audit": true };
  assert.deepEqual(keys(buildTree([conn], open, { group, folds })).slice(3), ["schema:public", "group:table-", "group:type-", "schema:audit", "group:table", "object:log"]);
});

test("a filter opens what holds a match", () => {
  assert.deepEqual(keys(buildTree([conn], open, { group, filter: "lev" })).slice(2), ["db:shop", "schema:public", "group:type", "object:level"]);
});

test("a SQLite file shows its groups right under the file; the project you work in comes first", () => {
  const file = { id: "f", engine: "sqlite", project: "" };
  const state = { f: { expanded: true, databases: ["main"], dbs: { main: { expanded: true, items: [{ kind: "table", schema: "", name: "pages" }] } } } };
  assert.deepEqual(keys(buildTree([file, conn], state, { group, pinned: "shop" })), ["project:", "conn:-", "section:", "project:", "conn:", "group:table", "object:pages"]);
});

test("extra rows can end a connection, as for one that has not started", () => {
  const rows = buildTree([conn], open, { group, extra: () => ({ rows: [{ kind: "start", key: "x" }], stop: true }) });
  assert.deepEqual(rows.map((r) => r.kind), ["project", "conn", "start"]);
});
