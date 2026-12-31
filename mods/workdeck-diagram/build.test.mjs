import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { execFileSync, spawnSync } from "node:child_process";
import { change, create, summary } from "./build.mjs";
import { parse, write } from "./tree.mjs";
import { route } from "./route.mjs";
import { normal } from "./xml.mjs";

const here = import.meta.dirname, read = (id) => fs.readFileSync(path.join(here, "templates", `${id}.drawio`), "utf8");
const shop = () => create({ title: "Shop", tables: [
  { name: "customers", columns: [{ name: "id", type: "uuid", key: "pk" }, { name: "email", type: "text", key: "unique" }] },
  { name: "orders", columns: [{ name: "id", type: "uuid", key: "pk" }, { name: "customer_id", type: "uuid", ref: "customers.id" }, "status text"] },
  { name: "categories", columns: [{ name: "id", type: "int", key: "pk" }, { name: "parent_id", type: "int", ref: "categories.id", optional: true }] }] });
const boxes = (text) => [...text.matchAll(/<mxCell id="([^"]*)"[^>]*vertex="1" parent="1">\s*<mxGeometry x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => ({ id: m[1], x: +m[2], y: +m[3], w: +m[4], h: +m[5] }));
const apart = (l) => l.every((a, i) => l.every((b, j) => i >= j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
const cells = (text) => { const ids = [...text.matchAll(/<mxCell id="([^"]*)"/g)].map((m) => m[1]); assert.equal(new Set(ids).size, ids.length); for (const m of text.matchAll(/ (?:source|target|parent)="([^"]*)"/g)) assert.ok(ids.includes(m[1]), m[1]); };

test("tables with keys and relations, none on another", () => {
  const { text, done } = shop(), s = summary(text);
  assert.deepEqual(done.tables, ["customers", "orders", "categories"]);
  assert.match(s, /id uuid PK/); assert.match(s, /customer_id uuid FK/); assert.match(s, /parent_id int NULL FK/); assert.match(s, /email text UQ/);
  assert.match(s, /orders\.customer_id -> customers\.id many-to-one/); assert.match(s, /categories\.parent_id -> categories\.id/);
  cells(text); assert.ok(apart(boxes(text)));
});
test("a change adds beside what is there, and moves nothing", () => {
  const before = shop().text, was = boxes(before);
  const r = change(before, { add: { tables: [{ name: "payments", columns: [{ name: "id", key: "pk" }, { name: "order_id", ref: "orders.id" }] }] }, change: [{ id: "orders.status", type: "varchar(20)", optional: true }, { id: "customers", columns: [{ name: "phone", type: "text" }] }], remove: ["customers.email"] });
  const now = boxes(r.text), s = summary(r.text);
  for (const b of was) assert.deepEqual([now.find((x) => x.id === b.id).x, now.find((x) => x.id === b.id).y], [b.x, b.y]);
  assert.match(s, /status varchar\(20\) NULL/); assert.match(s, /phone text/); assert.doesNotMatch(s, /email/); assert.match(s, /payments\.order_id -> orders\.id/);
  cells(r.text); assert.ok(apart(now));
});
test("removing a column or a table takes its links along", () => {
  const r = change(shop().text, { remove: ["customers"] });
  assert.doesNotMatch(summary(r.text), /-> customers/); cells(r.text);
  assert.doesNotMatch(summary(change(shop().text, { remove: ["orders.customer_id"] }).text), /orders\.customer_id/);
});
test("what doesn't fit says so, and changes nothing", () => {
  const t = shop().text;
  assert.throws(() => change(t, { remove: ["nothing"] }), /no shape "nothing"/);
  assert.throws(() => change(t, { change: [{ id: "orders.nope", type: "x" }] }), /has no column "nope"\. It has id, customer_id, status/);
  assert.throws(() => create({ tables: [{ name: "a", columns: ["id int", "id int"] }] }), /twice/);
  assert.throws(() => create({ shapes: [{ text: "a", type: "blob" }] }), /Unknown shape/);
  assert.throws(() => create({ shapes: [{ text: "a", color: "pinkish" }] }), /Unknown colour/);
});
test("words stay words: no markup from an agent gets into the page", () => {
  const { text } = create({ shapes: [{ id: "a", text: '<img src=x onerror="alert(1)">' }] });
  assert.doesNotMatch(text, /value="[^"]*(?:<|&lt;)img/); assert.match(summary(text), /<img src=x/);
});
test("reads every template, and a changed one keeps the rest as it was", () => {
  for (const f of fs.readdirSync(path.join(here, "templates")).filter((x) => x.endsWith(".drawio"))) {
    const text = read(f.replace(".drawio", "")), again = normal(write(parse(text)));
    assert.deepEqual(parse(again), parse(text), f); assert.doesNotMatch(summary(text), /empty/, f);
  }
  const text = read("database-tables"), r = change(text, { change: [{ id: "orders.status", type: "varchar(20)" }] });
  assert.match(summary(r.text), /status varchar\(20\)/); cells(r.text);
});
test("a packed page, a cut off file, and one with its own properties", () => {
  const model = /<mxGraphModel[\s\S]*<\/mxGraphModel>/.exec(shop().text)[0], packed = `<mxfile><diagram id="a" name="P">${deflateRawSync(encodeURIComponent(model)).toString("base64")}</diagram></mxfile>`;
  assert.match(summary(packed), /customer_id uuid FK/);
  assert.throws(() => summary("<mxfile><diagram></mxfile>"));
  const object = '<mxfile><diagram id="a" name="P"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><object label="Host" ip="10.0.0.1" id="h"><mxCell style="rounded=0;" vertex="1" parent="1"><mxGeometry x="10" y="10" width="80" height="40" as="geometry"/></mxCell></object></root></mxGraphModel></diagram></mxfile>';
  const r = change(object, { change: [{ id: "h", text: "Server" }] });
  assert.match(r.text, /label="Server" ip="10\.0\.0\.1"/);
});
test("lines go round what is between", () => {
  const wall = { x: 100, y: -100, w: 50, h: 300 }, r = route([{ x: 0, y: 0, w: 50, h: 50 }, wall, { x: 250, y: 0, w: 50, h: 50 }], [{ x: 50, y: 25, side: "r" }], [{ x: 250, y: 25, side: "l" }]);
  const p = [[50, 25], ...r.points, [250, 25]];
  p.slice(1).forEach(([x, y], i) => { const [a, b] = p[i]; assert.ok(a === x || b === y); assert.ok(Math.max(a, x) <= 100 || Math.min(a, x) >= 150 || Math.max(b, y) <= -100 || Math.min(b, y) >= 200); });
});
test("the four tools, over MCP and from a terminal", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "diagram-"))), env = { ...process.env, DIAGRAM_ROOT: root, DIAGRAM_DATA: path.join(root, ".data") };
  const ask = (id, method, params) => JSON.stringify({ jsonrpc: "2.0", id, method, params }), tool = (id, name, args) => ask(id, "tools/call", { name, arguments: args });
  const out = spawnSync(process.execPath, [path.join(here, "diagram.mjs"), "mcp"], { env, encoding: "utf8", input: [ask(1, "initialize", {}), ask(2, "tools/list"), tool(3, "create", { file: "diagrams/a", tables: [{ name: "t", columns: ["id int"] }] }), tool(4, "create", { file: "diagrams/a", tables: [{ name: "t", columns: ["id int"] }] }), tool(5, "read", { file: "../x.drawio" }), tool(6, "create", { file: "b", template: "class" })].join("\n") }).stdout.trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(out[1].result.tools.map((t) => t.name), ["list", "read", "create", "change"]);
  assert.ok(!out[2].result.isError); assert.match(out[3].result.content[0].text, /there already/); assert.ok(out[4].result.isError); assert.match(out[5].result.content[0].text, /Saved diagrams\/b\.drawio/);
  assert.match(execFileSync(process.execPath, [path.join(here, "diagram.mjs"), "list"], { env, encoding: "utf8" }), /diagrams\/a\.drawio/);
});
