import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { DATA, HERE } from "./paths.mjs";
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "simple-")));
// The tests with FigCraft itself run where it has been downloaded; FIGCRAFT_CLI_DATA says where, when it isn't this mod's own.
const cliData = process.env.FIGCRAFT_CLI_DATA || DATA, there = fs.existsSync(path.join(cliData, "cli"));
const sh = path.join(dir, "mcp.sh");
fs.writeFileSync(sh, `FIGCRAFT_DATA='${cliData}' exec /bin/sh '${path.join(HERE, "mcp.sh")}'\n`);
Object.assign(process.env, { FIGCRAFT_ROOT: path.join(dir, "project"), FIGCRAFT_DATA: path.join(dir, "data"), FIGCRAFT_MCP: sh });
const { TYPES, color, pieces, screen, tidy } = await import("./parts.mjs");
const { TOOLS, outline, problems, run, stop } = await import(`./simple.mjs?own=${Date.now()}`);
test.after(() => { stop(); fs.rmSync(dir, { recursive: true, force: true }); });

const all = (n) => [n, ...(n.children ?? []).flatMap(all)], names = (n) => all(n).map((x) => x.name);
const FULL = { heading: { text: "A" }, text: { text: "A" }, button: { text: "A" }, input: { text: "A" }, textarea: { text: "A" }, select: { text: "A" }, checkbox: { text: "A" }, toggle: { text: "A" }, badge: { text: "A" }, link: { text: "A" }, alert: { text: "A" }, list: { items: ["A | b | [Paid]"] }, stats: { items: ["A | 1 | +2%"] }, bars: { items: ["Mon | 3"] }, tabs: { items: ["A", "B"] }, bottombar: { items: ["A"] }, sidebar: { items: ["A"] }, table: { columns: ["A"], rows: [["1"]] }, card: { parts: ["A"] }, row: { parts: ["A"] }, column: { parts: ["A"] }, dialog: { text: "A", parts: ["B"] }, progress: { note: "40%" } };

test("the tools stay small enough for a small model", () => { assert.ok(JSON.stringify(TOOLS).length < 8000, `${JSON.stringify(TOOLS).length} characters`); });
test("every part can be drawn, on every size and theme", () => {
  for (const size of ["phone", "tablet", "desktop"]) for (const theme of ["light", "dark"]) for (const type of TYPES) {
    const t = screen({ size, theme, parts: [{ type, ...FULL[type] }] });
    for (const n of all(t)) { assert.ok(n.type && n.name, type); if (n.type === "text") assert.ok(n.text, `${type}: an empty text`); assert.doesNotMatch(JSON.stringify(n.props ?? {}), /undefined|NaN|null/); }
  }
});
test("the many ways a small model writes the same thing", () => {
  assert.equal(tidy({ type: "Text Field", label: "Email", placeholder: "a@b.c" }, "p").type, "input");
  assert.equal(tidy({ type: "navbar", title: "Hi" }, "p").text, "Hi");
  assert.deepEqual(tidy({ type: "stats", items: [{ label: "Orders", value: 128 }] }, "p").items, [["Orders", "128"]]);
  assert.ok(names(screen({ parts: '[{"type":"row","items":[{"type":"text","text":"Hi"}]}]}' })).includes("Row"));
  assert.throws(() => screen({ parts: "a heading" }), /parts is not a list/);
  assert.equal(tidy({ columns: ["A"], rows: [["1"]] }, "p").type, "table"); assert.equal(tidy({ text: "Hi" }, "p").type, "text");
  assert.equal(tidy({ table: { columns: ["A"] } }, "p").type, "table"); assert.equal(tidy({ text: { type: "text", text: "Hi" } }, "p").text, "Hi");
  assert.equal(names(screen({ parts: ["Hi", { type: "table", text: "Hi", columns: ["A"] }] })).filter((n) => ["Text", "Title"].includes(n)).length, 1);
  assert.equal(tidy({ type: "input", note: "Email" }, "p").text, "Email");
  assert.deepEqual(tidy({ type: "bars", rows: ["Mon | 1"] }, "p").items, [["Mon", "1"]]);
  assert.deepEqual(tidy({ type: "stats", items: ["Visitors: 1,204"] }, "p").items, [["Visitors", "1,204"]]);
  assert.equal(names(screen({ parts: [{ type: "table", columns: ["Id", "Status"], rows: [["1", "Paid"], ["2", "[Open]"]] }] })).filter((n) => n === "Badge").length, 2);
  assert.deepEqual(tidy({ type: "list", items: "One, Two" }, "p").items, [["One"], ["Two"]]);
  assert.deepEqual(tidy({ type: "table", columns: "A, B", rows: ["1 | 2"] }, "p").rows, [["1", "2"]]);
  assert.ok(names(screen({ parts: '[{"type":"title","text":"Hi"}]' })).includes("Heading"));
  assert.ok(names(screen({ parts: ["Just words"] })).includes("Text"));
});
test("a mistake is named with its place and how to correct it", () => {
  assert.throws(() => screen({ parts: [{ type: "card", parts: [{ type: "carousel" }] }] }), /parts\[0\]\.parts\[0\] has the unknown type "carousel"\. Use one of: heading/);
  assert.throws(() => screen({ parts: [{ type: "button" }] }), /needs "text"/);
  assert.throws(() => screen({ parts: [{ type: "stats" }] }), /Orders \| 128/);
  assert.throws(() => screen({ parts: [{ type: "table", columns: ["A"], rows: [["1", "2"]] }] }), /2 cells and there are 1 columns/);
  assert.throws(() => screen({ parts: [] }), /at least one part/);
  assert.throws(() => screen({ size: "watch", parts: ["a"] }), /phone, tablet, desktop/);
  assert.throws(() => color("mauve"), /Use blue, green/);
  let deep = { type: "text", text: "x" }; for (let i = 0; i < 12; i++) deep = { type: "card", parts: [deep] };
  assert.throws(() => screen({ parts: [deep] }), /Too many/);
});
test("a phone has its links at the bottom, a desktop at the side; words on a button can be read", () => {
  const parts = [{ type: "sidebar", items: ["Home", "Me"] }, "Hi"];
  assert.ok(names(screen({ size: "phone", parts })).includes("Bottom bar")); assert.ok(names(screen({ size: "desktop", parts })).includes("Sidebar"));
  const label = (c) => all(pieces({ parts: [{ type: "button", text: "A", color: c }], width: 390 })[0]).find((n) => n.name === "Label").props.fill;
  assert.equal(label("#FFEE55"), "#16181D"); assert.equal(label("blue"), "#FFFFFF");
});
test("the outline is short, and what sticks out or overlaps is found", () => {
  const at = (x, y, width, height) => ({ absoluteBounds: { x, y, width, height }, x, y, width, height });
  const t = (id, characters, ...b) => ({ id, name: "Label", type: "TEXT", characters, ...at(...b) });
  const s = { id: 1, name: "S", type: "FRAME", ...at(0, 0, 100, 100), children: [{ id: 2, name: "Button", type: "FRAME", layout: {}, ...at(0, 0, 50, 20), children: [t(3, "Save", 0, 0, 90, 10)] }, t(4, "A", 0, 50, 50, 20), t(5, "B", 10, 55, 50, 20), t(6, "Fine", 0, 80, 40, 10)] };
  assert.equal(outline(s)[1], '  2 Button "Save"  50x20');
  const p = problems(s).join("\n");
  assert.match(p, /3 Save sticks out of 2 Button by 40 px/); assert.match(p, /4 A and 5 B overlap/); assert.doesNotMatch(p, /Fine/);
});

test("with FigCraft: draw, add, change, copy, undo, and nothing half done", { skip: there ? false : "FigCraft isn't downloaded here" }, async () => {
  const file = "designs/a.figcraft", full = path.join(process.env.FIGCRAFT_ROOT, file), bytes = () => fs.readFileSync(full);
  const every = TYPES.map((type) => ({ type, ...FULL[type] }));
  for (const size of ["phone", "tablet", "desktop"]) assert.match(await run.draw({ file: "a", name: size, size, parts: every }), /Checked: nothing/, size);
  const id = (text, re) => Number(re.exec(text)[1]);
  const made = await run.draw({ file, name: "Pay", size: "phone", theme: "dark", parts: [{ type: "input", text: "Card", note: "1234" }, { type: "button", text: "Pay" }, { type: "progress", text: "Step", note: "50%" }] });
  const pay = id(made, /(\d+) Button "Pay"/), scr = id(made, /(\d+) Pay  /), input = id(made, /(\d+) Input/);
  assert.match(await run.add({ file, id: scr, parts: [{ type: "text", text: "Safe" }] }), /Added in \d+ Content[\s\S]*Text "Safe"/);
  await run.change({ file, set: [{ id: pay, text: "Pay now", background: "green", before: input }, { id: input, note: "9999" }] });
  const now = await run.read({ file, id: scr });
  assert.match(now, /Button "Pay now"[\s\S]*Input "Card \| 9999"/);
  await run.change({ file, set: [{ id: pay, color: "#FFEE55" }] });
  const button = (await run.look({ file, id: pay, picture: true })); assert.match(button.text, /Nothing is cut/);
  // A part is replaced where it stands; beside a chart means below it, not in it.
  const shop = await run.draw({ file, name: "Shop", parts: [{ type: "sidebar", items: ["A"] }, { type: "bars", items: ["Mon | 1"] }, { type: "text", text: "End" }] }), chart = id(shop, /(\d+) Chart/);
  assert.match(shop, /Bars? "Mon \| 1"/);
  assert.match(await run.add({ file, id: chart, parts: [{ type: "table", text: "Orders", columns: ["A"], rows: [["1"]] }] }), /Added in \d+ Content/);
  await run.redraw({ file, id: chart, parts: [{ type: "bars", items: ["Tue | 2"] }] });
  assert.match(await run.read({ file, id: id(shop, /(\d+) Shop /) }), /Tue \| 2[\s\S]*Orders[\s\S]*Text "End"/);
  await assert.rejects(run.change({ file, set: [{ id: id(await run.read({ file, id: id(shop, /(\d+) Shop /) }), /(\d+) Bars/), text: "x" }] }), /draw it again/);
  assert.match(await run.read({ file, id: input }), /Input "Card \| 9999"[^\n]*\n  \d+ "Card"\n  \d+ "9999"/);
  // A screen with a fixed height grows when something is added: a model told "it sticks out" removed what was there.
  const fixed = await run.draw({ file, name: "Fixed", parts: [{ type: "sidebar", items: ["A"] }, { type: "image" }, { type: "tabs", items: ["All"] }, { type: "image" }] }), inner = id(fixed, /(\d+) Content/), main = id(fixed, /(\d+) Main/);
  await run.change({ file, set: [{ id: main, height: 900 }, { id: inner, height: 900 }] });
  assert.match(await run.add({ file, id: id(fixed, /(\d+) Tabs/), where: "below", parts: Array(6).fill({ type: "image" }) }), /Checked: nothing/);
  // Small models drew the same screen twice, and lost a table by replacing it: both are said clearly now.
  await assert.rejects(run.draw({ file, name: "shop", parts: ["x"] }), /There is a screen "Shop" already: \d+\. To put more on it, use add/);
  await assert.rejects(run.draw({ file, id: scr, parts: ["x"] }), /Use add/); await assert.rejects(run.add({ file, parts: ["x"] }), /add needs "id"/);
  const inShop = async () => run.read({ file, id: id(shop, /(\d+) Shop /) }), end = id(await inShop(), /(\d+) Text "End"/);
  await run.add({ file, id: end, where: "above", parts: ["Before"] }); await run.add({ file, id: end, where: "below", parts: ["After"] });
  assert.match(await inShop(), /Orders[\s\S]*"Before"[\s\S]*"End"[\s\S]*"After"/);
  assert.match(await run.redraw({ file, id: end, parts: ["Last"] }), /Text "End" is gone; in its place/);
  const was = bytes();
  await assert.rejects(run.change({ file, set: [{ id: pay, text: "Half" }, { id: 99999, text: "x" }] }), /no layer 99999/);
  await assert.rejects(run.change({ file, set: [{ id: scr, text: "x" }] }), /several texts/);
  assert.ok(was.equals(bytes()), "a failed change saves nothing");
  assert.match(await run.change({ file, copy: [{ id: scr, name: "Twin" }] }), /Twin/);
  await run.undo({ file });
  assert.ok(was.equals(bytes()), "undo gives the same file back");
  await run.change({ file, set: [{ id: pay, text: "Mine" }] }); fs.writeFileSync(full, was);
  await assert.rejects(run.undo({ file }), /The person changed/);
  assert.match(await run.draw({ file, page: "Two", parts: ["Hi"] }), /page Two/);
  await run.draw({ file: "b", parts: ["Hi"] }); await run.undo({ file: "b" });
  assert.deepEqual(fs.readdirSync(path.join(process.env.FIGCRAFT_ROOT, "designs")), ["a.figcraft"]);
  await assert.rejects(run.draw({ file: "../out", parts: ["Hi"] }), /Outside this folder/);
  await assert.rejects(run.read({ file: "none" }), /The designs here: designs\/a\.figcraft/);
  assert.equal((await run.look({ file, picture: true })).image.mimeType, "image/png");
});
test("the agents: easy tools for designer, all of them for designer-pro, and --undo takes everything out", () => {
  const home = path.join(dir, "home"), conf = path.join(home, ".config/kilo"), before = '{\n  // mine\n  "model": "x"\n}\n', other = '---\nmode: all\npermission:\n  "*": allow\n---\nHi\n';
  fs.mkdirSync(path.join(conf, "agents"), { recursive: true }); fs.writeFileSync(path.join(conf, "kilo.jsonc"), before); fs.writeFileSync(path.join(conf, "agents/build.md"), other);
  const go = (...a) => execFileSync(process.execPath, [path.join(HERE, "connect.mjs"), "kilo", ...a], { env: { ...process.env, CONNECT_HOME: home } }), get = (f) => fs.readFileSync(path.join(conf, f), "utf8");
  go();
  assert.match(get("agents/designer.md"), /"\*": deny\n[\s\S]*"designs_\*": allow/); assert.doesNotMatch(get("agents/designer.md"), /figcraft_/);
  assert.match(get("agents/designer-pro.md"), /"figcraft_\*": allow/);
  for (const t of ["designs", "figcraft"]) { assert.match(get("kilo.jsonc"), new RegExp(`"${t}_\\*": "deny"`)); assert.match(get("agents/build.md"), new RegExp(`"${t}_\\*": deny`)); }
  const once = get("kilo.jsonc"); go(); assert.equal(get("kilo.jsonc"), once);
  go("--undo");
  assert.deepEqual([get("kilo.jsonc"), get("agents/build.md"), fs.readdirSync(path.join(conf, "agents"))], [before, other, ["build.md"]]);
});
test("over MCP, one answer for each question", { skip: there ? false : "FigCraft isn't downloaded here" }, () => {
  const q = [["initialize", {}], ["tools/list", {}], ["tools/call", { name: "draw", arguments: { file: "m", parts: ["Hi"] } }], ["tools/call", { name: "read", arguments: { file: "m" } }], ["tools/call", { name: "nope" }]].map(([method, params], i) => JSON.stringify({ jsonrpc: "2.0", id: i, method, params })).join("\n");
  const r = spawnSync(process.execPath, [path.join(HERE, "simple.mjs"), "mcp"], { input: `${q}\n`, encoding: "utf8", timeout: 30_000 }).stdout.trim().split("\n").map((l) => JSON.parse(l)), by = Object.fromEntries(r.map((x) => [x.id, x]));
  assert.equal(r.length, 5); assert.equal(by[1].result.tools.length, 8); assert.match(by[3].result.content[0].text, /"Hi"/); assert.equal(by[4].error.code, -32602);
});
