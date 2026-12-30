import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync, spawn, spawnSync } from "node:child_process";
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "draw-"))), root = path.join(dir, "project"), backups = path.join(dir, "earlier");
process.env.DRAW_DATA = path.join(dir, "data");
fs.mkdirSync(root);
const { inside, list, save, free, named, exported, hash } = await import("./files.mjs");
const { fromText, toText, blank, same } = await import("./scene.mjs");
const { create, change, summary, tables, edge } = await import("./build.mjs");
const { merge } = await import("./merge.mjs");
const { wrap, names, relink, address } = await import("./link.mjs");
const { unpack } = await import("./setup.mjs");
const { add, drop, parse } = await import("./connect.mjs");
const { HERE, STATE, rootOf, sign } = await import("./paths.mjs");
const empty = toText(blank()), flow = () => create({ shapes: [{ id: "a", text: "Start" }, { id: "b", text: "Paid?", type: "diamond" }, { id: "c", text: "Ship", type: "ellipse" }], arrows: [{ from: "a", to: "b" }, { from: "b", to: "c", text: "yes" }, { from: "b", to: "a", text: "no" }] }).scene;
const get = (s, id) => s.elements.find((e) => e.id === id), edit = (s, id, more) => ({ ...s, elements: s.elements.map((e) => (e.id === id ? { ...e, ...more } : e)) });
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

/** What Excalidraw needs to be true: one id each, both ends of every link, sizes that are numbers. */
function sound(s) {
  const by = new Map(s.elements.map((e) => [e.id, e]));
  assert.equal(by.size, s.elements.length, "ids are unique");
  for (const e of s.elements) {
    for (const k of ["x", "y", "width", "height"]) assert.ok(Number.isFinite(e[k]), `${e.id}.${k}`);
    if (e.containerId) assert.ok(by.get(e.containerId)?.boundElements.some((b) => b.id === e.id), `${e.id} is known to its shape`);
    for (const b of e.boundElements ?? []) { const x = by.get(b.id); assert.ok(x && (x.containerId === e.id || [x.startBinding?.elementId, x.endBinding?.elementId].includes(e.id)), `${e.id} has ${b.id}`); }
    if (e.frameId) assert.equal(by.get(e.frameId)?.type, "frame");
    if (e.type === "arrow") { assert.deepEqual(e.points[0], [0, 0]); for (const end of ["startBinding", "endBinding"]) assert.ok(by.get(e[end].elementId).boundElements.some((b) => b.id === e.id)); }
  }
}
const apart = (l) => l.every((a, i) => l.slice(i + 1).every((b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y));

test("only drawings inside the folder are reached", () => {
  fs.writeFileSync(path.join(dir, "out.excalidraw"), empty); fs.symlinkSync(dir, path.join(root, "link")); fs.symlinkSync(path.join(dir, "not-yet.excalidraw"), path.join(root, "dangling.excalidraw")); fs.symlinkSync(path.join(dir, "out.excalidraw"), path.join(root, "one.excalidraw"));
  for (const bad of ["../out.excalidraw", "/etc/x.excalidraw", ".git/x.excalidraw", "a.txt", "link/out.excalidraw", "dangling.excalidraw", "one.excalidraw", "", "a\0.excalidraw", "a/../../out.excalidraw", null]) assert.throws(() => inside(root, bad), undefined, String(bad));
  assert.equal(inside(root, "a/b.excalidraw"), path.join(root, "a/b.excalidraw"));
});
test("a save over someone else's version is refused, and forcing it keeps that version", () => {
  const one = toText(flow()), a = save(root, "d/a.excalidraw", empty, { backups });
  save(root, "d/a.excalidraw", one, { base: a.hash, backups });
  assert.throws(() => save(root, "d/a.excalidraw", empty, { base: a.hash, backups }), { code: 409 });
  assert.equal(fs.readFileSync(path.join(root, "d/a.excalidraw"), "utf8"), one);
  save(root, "d/a.excalidraw", empty, { base: a.hash, force: true, backups });
  const kept = fs.readdirSync(backups).flatMap((d) => fs.readdirSync(path.join(backups, d)).map((f) => hash(fs.readFileSync(path.join(backups, d, f)))));
  assert.ok(kept.includes(hash(one)));
  assert.throws(() => save(root, "b.excalidraw", "not a drawing", { backups }), { code: 400 });
  assert.deepEqual(fs.readdirSync(path.join(root, "d")), ["a.excalidraw"], "nothing half written stays");
});
test("names, listing and pictures", () => {
  assert.equal(named("order flow"), "drawings/order-flow.excalidraw");
  assert.equal(named("docs/deploy.excalidraw"), "docs/deploy.excalidraw");
  assert.equal(named("../../x"), "x.excalidraw".replace("x", "drawings/x"));
  assert.equal(named(""), "drawings/untitled.excalidraw");
  assert.deepEqual(list(root).map((f) => f.file), ["d/a.excalidraw"]);
  assert.equal(free(root, "d/a.excalidraw"), "d/a-2.excalidraw");
  assert.equal(exported(root, "d/a.excalidraw", ".png", Buffer.from("x")).file, "d/a.png");
  assert.equal(exported(root, "d/a.excalidraw", ".png", Buffer.from("x")).file, "d/a-2.png");
  assert.throws(() => exported(root, "d/a.excalidraw", ".sh", "x"));
  assert.equal(rootOf(os.homedir()), path.join(os.homedir(), "Drawings"));
});
test("a file reads back the same, and a small change is a small diff", () => {
  const s = flow(), text = toText(s);
  assert.equal(toText(fromText(text)), text);
  assert.equal(toText({ ...s, elements: s.elements.map((e) => ({ ...Object.fromEntries(Object.entries(e).reverse()), version: 9, versionNonce: 5, updated: 7, index: "a1" })) }), text, "order of keys and counters don't matter");
  const other = toText(edit(s, "a", { backgroundColor: "#ffc9c9" })).split("\n");
  assert.equal(text.split("\n").filter((l, i) => l !== other[i]).length, 1);
  assert.ok(same(fromText(""), blank()));
  assert.throws(() => fromText("<<<<<<< HEAD\n{"), /merge conflict/); assert.throws(() => fromText('{"type":"x"}'), /isn't an Excalidraw/); assert.throws(() => fromText('{"a":'), /complete/);
  assert.equal(new Set(fromText('{"type":"excalidraw","elements":[{"type":"text","id":"a"},{"type":"text","id":"a"},{"type":"text"}]}').elements.map((e) => e.id)).size, 3);
});
test("shapes are sized for their words, placed apart and joined", () => {
  const s = flow();
  sound(s);
  assert.ok(apart(s.elements.filter((e) => ["a", "b", "c"].includes(e.id))));
  assert.equal(toText(flow()), toText(s), "the same words draw the same file");
  const many = create({ shapes: Array.from({ length: 60 }, (_x, i) => ({ id: `n${i}`, text: `Step ${i} `.repeat((i % 5) + 1).trim() })), arrows: Array.from({ length: 90 }, (_x, i) => ({ from: `n${(i * 7) % 60}`, to: `n${(i * 13 + 5) % 60}` })).filter((a) => a.from !== a.to) }).scene;
  sound(many); assert.ok(apart(many.elements.filter((e) => e.type === "rectangle")));
  const framed = create({ direction: "down", shapes: [{ id: "f", type: "frame", text: "Server" }, { id: "x", text: "In", in: "f" }, { id: "y", text: "Out" }], arrows: [{ from: "x", to: "y" }, { from: "x", to: "x" }] }).scene, f = get(framed, "f"), x = get(framed, "x");
  sound(framed);
  assert.ok(x.x > f.x && x.y > f.y && x.x + x.width < f.x + f.width && x.y + x.height < f.y + f.height); assert.ok(apart([f, get(framed, "y")]));
});
test("a line ends at the outline of each kind of shape", () => {
  for (const type of ["rectangle", "ellipse", "diamond"]) { const [x, y] = edge({ type, x: 0, y: 0, width: 100, height: 60 }, [300, 30]); assert.equal(Math.round(x), 106); assert.equal(Math.round(y), 30); }
});
test("a change touches only what it names, and an error changes nothing", () => {
  const s = flow(), text = toText(s), r = change(s, { change: [{ id: "a", x: -200, y: 40, text: "Begin here" }], add: { shapes: [{ id: "d", text: "Mail" }], arrows: [{ from: "c", to: "d" }] } });
  sound(r.scene);
  assert.equal(get(r.scene, "a").x, -200);
  assert.deepEqual([get(r.scene, "b").x, get(r.scene, "b").y], [get(s, "b").x, get(s, "b").y]);
  assert.ok(apart(["a", "b", "c", "d"].map((id) => get(r.scene, id))));
  assert.equal(toText(s), text, "the drawing given is left alone");
  const gone = change(s, { remove: ["b"] });
  sound(gone.scene);
  assert.deepEqual(gone.scene.elements.map((e) => e.id).sort(), ["a", "a-label", "c", "c-label"]);
  sound(change(s, { change: [{ id: "a-to-b", to: "c", color: "red" }, { id: "b", type: "box" }] }).scene);
  sound(change(s, { layout: true, direction: "down" }).scene);
  for (const bad of [{ remove: ["zz"] }, { change: [{ id: "zz" }] }, { add: { shapes: [{ id: "a", text: "again" }] } }, { add: { arrows: [{ from: "a", to: "zz" }] } }, { add: { shapes: [{ text: "x", color: "constructor" }] } }, { add: { shapes: [{ text: "x", type: "toString" }] } }, { change: [{ id: "a", x: "left" }] }, { change: [{ id: "a-label", text: "x" }] }, { change: {} }]) assert.throws(() => change(s, bad), undefined, JSON.stringify(bad));
  assert.match(summary(s), /b-to-c: b -> c "yes"/);
});
test("a database diagram becomes tables and links", () => {
  const cols = [{ name: "id", type: "bigint", key: "primary" }, { name: "customer_id", type: "bigint", key: "foreign" }];
  const s = tables({ title: "shop", tables: [{ name: "public.orders", columns: cols }, { name: "public.customers", columns: cols }, { name: "a.same", columns: [] }, { name: "b.same", columns: cols }], links: [{ from: "public.orders.customer_id", to: "customers.id" }, { from: { table: "public.orders", column: "id" }, to: { table: "public.customers" } }, { from: "same", to: "public.orders" }] });
  sound(s);
  assert.equal(s.elements.filter((e) => e.type === "arrow").length, 1, "one line for a pair, none for a name two tables have");
  assert.match(s.elements.find((e) => e.id === "public-orders-columns").text, /^PK id .*bigint\nFK customer_id/);
  assert.throws(() => tables({ tables: [] }), /no tables/);
});
test("both sides' changes are put together", () => {
  const b = flow(), mine = change(b, { change: [{ id: "a", x: -300 }] }).scene, theirs = change(b, { change: [{ id: "a", color: "red" }, { id: "c", text: "Send" }], add: { shapes: [{ id: "d", text: "New" }], arrows: [{ from: "c", to: "d" }] } }).scene;
  const r = merge(b, mine, theirs);
  assert.deepEqual(r.conflicts, []);
  sound(r.scene);
  assert.equal(get(r.scene, "a").x, -300); assert.equal(get(r.scene, "a").backgroundColor, "#ffc9c9"); assert.equal(get(r.scene, "c-label").text, "Send"); assert.ok(get(r.scene, "d"));
  assert.ok(same(merge(b, b, theirs).scene, theirs)); assert.ok(same(merge(b, mine, b).scene, mine));
  // Two arrows to one shape, one from each side.
  const two = merge(b, change(b, { add: { shapes: [{ id: "m", text: "M" }], arrows: [{ from: "a", to: "m" }] } }).scene, change(b, { add: { shapes: [{ id: "t", text: "T" }], arrows: [{ from: "a", to: "t" }] } }).scene);
  assert.deepEqual(two.conflicts, []); sound(two.scene); assert.ok(get(two.scene, "m") && get(two.scene, "t"));
});
test("the same thing changed twice is a conflict, with mine kept until someone chooses", () => {
  const b = flow(), r = merge(b, edit(b, "c", { x: 900 }), edit(b, "c", { x: 700 }));
  assert.deepEqual(r.conflicts, ["c"]); assert.equal(get(r.scene, "c").x, 900);
  assert.deepEqual(merge(b, change(b, { remove: ["c"] }).scene, edit(b, "c", { x: 700 })).conflicts, ["c"]);
  assert.deepEqual(merge(b, change(b, { remove: ["c"] }).scene, b).conflicts, []);
  const words = merge(b, edit(b, "a-label", { text: "Mine", originalText: "Mine" }), edit(b, "a-label", { text: "Theirs", originalText: "Theirs" }));
  assert.deepEqual(words.conflicts, ["a-label"]);
  // One takes a shape away while the other joins something to it: no line is left hanging.
  const gone = merge(b, change(b, { remove: ["c"] }).scene, change(b, { add: { shapes: [{ id: "d", text: "D" }], arrows: [{ from: "c", to: "d" }] } }).scene);
  assert.ok(gone.scene.elements.every((e) => !e.startBinding || get(gone.scene, e.startBinding.elementId)));
});
test("what lies on top stays on top", () => {
  const b = flow(), ids = (s) => s.elements.map((e) => e.id), up = { ...b, elements: [...b.elements.filter((e) => e.id !== "a"), get(b, "a")] };
  assert.deepEqual(ids(merge(b, up, edit(b, "c", { opacity: 50 })).scene), ids(up)); assert.deepEqual(ids(merge(b, edit(b, "c", { opacity: 50 }), up).scene), ids(up));
});
test("packages are joined for a page", async () => {
  assert.deepEqual(names("exports.a = 1; module.exports.b = 2; exports.default = 3; Object.defineProperty(exports, 'c', {}); x.exports.d = 1"), ["a", "b", "c"]);
  assert.equal(relink('import{x}from"clsx";import("./a.js");const s="from me"', { clsx: "../clsx/index.js" }), 'import{x}from"../clsx/index.js";import("./a.js");const s="from me"');
  assert.equal(address("node_modules/a/b/c.js", "node_modules/d/e.js"), "../../d/e.js"); assert.equal(address("main.js", "x/y.js"), "./x/y.js");
  const url = (t) => `data:text/javascript,${encodeURIComponent(t)}`, inner = url(wrap("exports.two = 2; module.exports.f = function () { return this === module.exports || 1; };"));
  const m = await import(url(wrap('const d = require("dep"); exports.three = d.two + 1;', { dep: inner })));
  assert.equal(m.three, 3); assert.equal(m.default.three, 3);
});
test("only the files asked for come out of a package", () => {
  const file = (name, text) => { const h = Buffer.alloc(512); h.write(name, 0); h.write(text.length.toString(8).padStart(11, "0"), 124); h.write("0", 156); const b = Buffer.alloc(Math.ceil(text.length / 512) * 512); b.write(text); return Buffer.concat([h, b]); };
  const tar = zlib.gzipSync(Buffer.concat([file("package/a.js", "one"), file("package/../../evil.js", "bad"), file("package/b.js", "two"), Buffer.alloc(1024)]));
  assert.deepEqual([...unpack(tar, new Set(["b.js"]))].map(([k, v]) => [k, v.toString()]), [["b.js", "two"]]);
  assert.throws(() => unpack(tar, new Set(["c.js"])), /no c.js/);
});
test("every package of the lock has a checksum, a licence we know and npm's address", () => {
  const { packages } = JSON.parse(fs.readFileSync(path.join(HERE, "lock.json"), "utf8"));
  for (const p of Object.values(packages)) { assert.match(p.integrity, /^sha512-/); assert.ok(p.url.startsWith("https://registry.npmjs.org/"), p.name); assert.ok(p.license || p.name === "fuzzy", p.name); for (const f of Object.keys(p.files)) assert.ok(!f.split("/").includes(".."), f); }
});
test("agent settings: comments stay, twice is once, and it comes out again", () => {
  const home = path.join(dir, "home"), dirOf = path.join(home, ".config/opencode"), file = path.join(dirOf, "opencode.jsonc"), before = '{\n  // mine\n  "model": "x",\n  "mcp": {\n    "x": { "y": [1,], },\n  },\n}\n', own = path.join(home, ".config/kilo/kilo.json"), go = (...a) => execFileSync(process.execPath, [path.join(HERE, "connect.mjs"), ...a], { env: { ...process.env, CONNECT_HOME: home }, encoding: "utf8" });
  fs.mkdirSync(dirOf, { recursive: true }); fs.writeFileSync(file, before); fs.mkdirSync(path.dirname(own), { recursive: true }); fs.writeFileSync(own, '{ "a": 1 }\n');
  go("opencode", "kilo");
  const after = fs.readFileSync(file, "utf8");
  assert.ok(after.includes("// mine")); assert.equal(parse(after).mcp.drawings.command[1], path.join(HERE, "mcp.sh")); assert.deepEqual(parse(after).mcp.x, { y: [1] });
  assert.match(fs.readFileSync(path.join(dirOf, "skills/drawings/SKILL.md"), "utf8"), /^---\nname: drawings\n/);
  go("opencode"); assert.equal(fs.readFileSync(file, "utf8"), after);
  assert.ok(fs.readdirSync(path.join(process.env.DRAW_DATA, "agents-bak"), { recursive: true }).some((f) => f.endsWith("opencode.jsonc")));
  go("opencode", "kilo", "--undo"); assert.equal(fs.readFileSync(file, "utf8"), before); assert.deepEqual(parse(fs.readFileSync(own, "utf8")), { a: 1 }); assert.ok(!fs.existsSync(path.join(dirOf, "skills/drawings")));
  assert.equal(drop(add("{\n}\n", "mcp", "other", { type: "local", command: ["x"] }), "drawings"), add("{\n}\n", "mcp", "other", { type: "local", command: ["x"] }));
});
test("the tools an agent has: over MCP, in its folder only", () => {
  const ask = (...calls) => spawnSync(process.execPath, [path.join(HERE, "draw.mjs"), "mcp"], { env: { ...process.env, DRAW_ROOT: root }, input: calls.map((c, i) => JSON.stringify({ jsonrpc: "2.0", id: i + 1, ...c })).join("\n") + "\n", encoding: "utf8" }).stdout.trim().split("\n").map((l) => JSON.parse(l)), call = (name, args) => ({ method: "tools/call", params: { name, arguments: args } });
  const [hi, tools, made, read, out, again, none, odd] = ask({ method: "initialize", params: { protocolVersion: "2025-06-18" } }, { method: "tools/list" }, call("create", { file: "drawings/new", shapes: [{ text: "One" }, { text: "Two" }], arrows: [{ from: "one", to: "two" }] }), call("read", { file: path.join(root, "drawings/new.excalidraw") }), call("create", { file: "../out", shapes: [{ text: "x" }] }), call("create", { file: "drawings/new", shapes: [{ text: "x" }] }), call("constructor", {}), { method: "nope" });
  assert.equal(hi.result.serverInfo.name, "drawings"); assert.deepEqual(tools.result.tools.map((t) => t.name), ["list", "read", "create", "change"]);
  assert.match(made.result.content[0].text, /Saved drawings\/new\.excalidraw/); assert.match(read.result.content[0].text, /one-to-two: one -> two/);
  assert.ok(out.result.isError); assert.match(again.result.content[0].text, /there already/); assert.equal(none.error.code, -32602); assert.equal(odd.error.code, -32601);
  sound(fromText(fs.readFileSync(path.join(root, "drawings/new.excalidraw"), "utf8")));
});
test("the server answers only with its key, this computer's page, and folders that were opened", async () => {
  const p = spawn(process.execPath, [path.join(HERE, "server.mjs")], { env: process.env, stdio: "ignore" });
  try {
    let s; for (let i = 0; i < 50 && !s; i++) { await new Promise((r) => setTimeout(r, 100)); try { s = JSON.parse(fs.readFileSync(STATE)); } catch {} }
    const at = `http://127.0.0.1:${s.port}/${s.token}`, q = `root=${encodeURIComponent(root)}&key=${sign(s.secret, root)}`, status = async (u, o) => (await fetch(u, o)).status;
    assert.equal(await status(`${at}/api/health`), 200);
    assert.equal(await status(`http://127.0.0.1:${s.port}/${"0".repeat(32)}/api/health`), 404);
    assert.equal(await status(`http://localhost:${s.port}/${s.token}/api/health`), 403);
    assert.equal(await new Promise((r) => http.get({ host: "127.0.0.1", port: s.port, path: `/${s.token}/api/health`, headers: { host: "evil.example" } }, (a) => { a.resume(); r(a.statusCode); })), 403);
    assert.equal(await status(`${at}/api/new?${q}`, { method: "POST", headers: { origin: "https://example.com" } }), 403);
    assert.equal(await status(`${at}/api/list?${q}`), 200);
    assert.equal(await status(`${at}/api/list?root=${encodeURIComponent(dir)}&key=${sign(s.secret, root)}`), 403, "another folder needs its own key");
    assert.equal(await status(`${at}/api/list?root=${encodeURIComponent(dir)}`), 403);
    assert.equal(await status(`${at}/api/file?${q}&file=${encodeURIComponent("../out.excalidraw")}`), 403);
    assert.equal(await status(`${at}/api/file?${q}&file=link/out.excalidraw`), 403);
    assert.equal(await status(`${at}/api/save?${q}&file=d/a.excalidraw&base=old`, { method: "POST", body: empty }), 409);
    assert.equal(await status(`${at}/api/save?${q}&file=d/z.excalidraw`, { method: "POST", body: "<html>" }), 400);
    assert.equal(await status(`${at}/api/save?${q}&file=d/big.excalidraw`, { method: "POST", body: Buffer.alloc(51e6, 32) }), 413);
    assert.equal(await status(`${at}/api/export?${q}&file=d/a.excalidraw&ext=.html`, { method: "POST", body: "x" }), 400);
    assert.equal(await status(`${at}/app/..%2f..%2fserver.json`), 404); assert.equal(await status(`${at}/server.mjs`), 404); assert.equal(await status(`${at}/api/list?${q}`, { method: "DELETE" }), 405);
    const page = await fetch(`${at}/draw?${q}`), policy = page.headers.get("content-security-policy");
    assert.match(policy, /default-src 'none'/); assert.doesNotMatch(policy, /https?:|'unsafe-eval'|\*/); assert.doesNotMatch(await page.text(), /https?:\/\//);
    assert.equal(fs.statSync(STATE).mode & 0o777, 0o600);
    // An agent's change reaches the page.
    const w = await fetch(`${at}/api/watch?${q}&tab=t1&file=d/a.excalidraw&hash=${hash(fs.readFileSync(path.join(root, "d/a.excalidraw")))}`), r = w.body.getReader(), text = async (re) => { let all = ""; while (!re.test(all)) all += new TextDecoder().decode((await r.read()).value); return all; };
    await text(/hello/); fs.writeFileSync(path.join(root, "d/a.excalidraw"), toText(flow())); await text(/"changed"/);
    assert.equal(await status(`${at}/api/do?tab=t1&what=save`, { method: "POST" }), 200); await text(/"do":"save"/); await r.cancel();
  } finally { p.kill(); }
});
test("the list: words anywhere in the path, names that start with it first", async () => {
  const { found, ago } = await import("./find.mjs"), l = ["docs/order.excalidraw", "drawings/old-order.excalidraw", "drawings/order-flow.excalidraw"].map((file) => ({ file }));
  assert.deepEqual(found(l, "order").map((f) => f.file), [l[0], l[2], l[1]].map((f) => f.file)); assert.deepEqual(found(l, "draw FLOW"), [l[2]]); assert.deepEqual(found(l, "excalidraw"), []); assert.equal(found(l, " "), l);
  assert.deepEqual([0, 5, 200, 1500, 4000, 11000].map((m) => ago(1e12 - m * 6e4, 1e12)), ["just now", "5m ago", "3h ago", "yesterday", "2 days ago", "last week"]);
});
