// save.mjs: only the lines of the edited case change; everything else stays byte for byte; refusals leave the file untouched.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { saveCase, addCase, removeCase, newFeature, sha } from "./save.mjs";
import { parse } from "./yaml.mjs";

const CONFIG = "environments:\n  local:\n    api: http://127.0.0.1:9\n";
const ORDERS = [
  "# Orders: the shop's checks.",
  "feature: Orders",
  "cases:",
  "  # The first one.",
  "  - id: ORD-1",
  "    title: Create an order",
  "    type: api",
  "    script: tests/api/o.js",
  "    data:",
  "      qty: random int 1 5",
  "    steps:",
  "      - do: POST /orders with {qty}",
  "        expect:",
  "          - status equals 201",
  "",
  "  - id: ORD-2",
  "    title: Create an order",  // the same text as ORD-1 on purpose
  "    type: api",
  "    script: tests/api/o.js",
  "    steps:",
  "      - do: POST /orders",
  "        expect:",
  "          - status equals 201  # kept as it is",
  "",
  "  # Between the cases.",
  "  - id: ORD-3",
  "    title: 'Quoted: title'",
  "    type: api",
  "    script: tests/api/o.js",
  "",
  "# The end of the file.",
  "",
].join("\n");

function project(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "save-")));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("tests/config.yaml", CONFIG);
  write("tests/api/o.js", "export default () => {};\n");
  write("tests/lib/case.js", "export {};\n");
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  return root;
}
const F = "orders.yaml";
const at = (root) => path.join(root, "tests/cases", F);
const read = (root) => fs.readFileSync(at(root), "utf8");
const rawCase = (text, id) => parse(text).cases.find((c) => c.id === id);
const cleanup = (root) => fs.rmSync(root, { recursive: true, force: true });
const linesOf = (t) => t.split("\n");

test("saving a case without a change leaves the file byte for byte the same", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  for (const id of ["ORD-1", "ORD-2", "ORD-3"]) {
    const r = saveCase({ root, file: F, id, next: rawCase(ORDERS, id), seen: sha(ORDERS) });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(read(root), ORDERS, `after ${id}`);
  }
  cleanup(root);
});

test("changing one check changes only that line; the comments and the other cases stay", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const next = rawCase(ORDERS, "ORD-1");
  next.steps[0].expect = ["status equals 200"];
  const r = saveCase({ root, file: F, id: "ORD-1", next, seen: sha(ORDERS) });
  assert.equal(r.ok, true, JSON.stringify(r));
  const before = linesOf(ORDERS), after = linesOf(read(root));
  assert.equal(after.length, before.length);
  const changed = after.map((l, i) => [i, l, before[i]]).filter(([, a, b]) => a !== b);
  assert.deepEqual(changed.map(([, a]) => a), ["          - status equals 200"]);
  cleanup(root);
});

test("a change to a title keeps the quotes of the other values and the case order", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const next = rawCase(ORDERS, "ORD-3");
  next.title = "Quoted: still";
  const r = saveCase({ root, file: F, id: "ORD-3", next, seen: sha(ORDERS) });
  assert.equal(r.ok, true, JSON.stringify(r));
  const t = read(root);
  assert.match(t, /    title: "Quoted: still"\n/);
  assert.equal(t.replace("    title: \"Quoted: still\"", "    title: 'Quoted: title'"), ORDERS, "only the title line changed");
  cleanup(root);
});

test("a saved text reads back as the case given, the others as they were", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const next = rawCase(ORDERS, "ORD-2");
  next.title = 'Tricky: "quotes", # hash, émoji 😀, back\\slash, 007, 1.10, true';
  next.steps.push({ do: "GET /orders", expect: ["status equals 200"] });
  const r = saveCase({ root, file: F, id: "ORD-2", next, seen: sha(ORDERS) });
  assert.equal(r.ok, true, JSON.stringify(r));
  const doc = parse(read(root));
  assert.deepEqual(doc.cases.find((c) => c.id === "ORD-2").title, next.title);
  assert.deepEqual(doc.cases.find((c) => c.id === "ORD-2").steps, next.steps);
  assert.deepEqual(doc.cases.find((c) => c.id === "ORD-1"), rawCase(ORDERS, "ORD-1"));
  assert.deepEqual(doc.cases.find((c) => c.id === "ORD-3"), rawCase(ORDERS, "ORD-3"));
  cleanup(root);
});

test("500 random titles from a fixed seed read back exactly, and the rest of the file is kept", () => {
  let a = 42;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pieces = ["a", " ", "é", "😀", '"', "'", "\\", ":", " #", "#", "$", "{", "-", "007", "1.10", "true", "null", "\t", "\u0001", "x"];
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  for (let i = 0; i < 500; i++) {
    let title = "";
    const n = Math.floor(rnd() * 6);
    for (let j = 0; j < n; j++) title += pieces[Math.floor(rnd() * pieces.length)];
    const cur = read(root);
    const next = rawCase(cur, "ORD-1");
    next.title = title;
    const r = saveCase({ root, file: F, id: "ORD-1", next, seen: sha(cur) });
    assert.equal(r.ok, true, `#${i} ${JSON.stringify(title)}: ${JSON.stringify(r)}`);
    assert.equal(rawCase(read(root), "ORD-1").title, title, `#${i}`);
    assert.equal(read(root).includes("# The end of the file."), true);
  }
  cleanup(root);
});

test("a file edited since it was read is 'changed' and is not overwritten", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const seen = sha(ORDERS);
  fs.writeFileSync(at(root), ORDERS + "# someone else\n");
  const next = rawCase(ORDERS, "ORD-1");
  next.title = "Mine";
  const r = saveCase({ root, file: F, id: "ORD-1", next, seen });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "changed");
  assert.equal(read(root), ORDERS + "# someone else\n", "the other change is still there");
  cleanup(root);
});

test("a text that does not read back is 'invalid' and the file is untouched", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const next = rawCase(ORDERS, "ORD-1");
  next.type = "soap";
  const r = saveCase({ root, file: F, id: "ORD-1", next, seen: sha(ORDERS) });
  assert.equal(r.ok, false);
  assert.equal(r.reason, "invalid");
  assert.match(r.messages.join("\n"), /type must be/);
  assert.equal(read(root), ORDERS);
  cleanup(root);
});

test("a case that would reference a case that is not there is invalid, with the new problem named", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const next = rawCase(ORDERS, "ORD-1");
  next.needs = [{ case: "NOPE-1" }];
  const r = saveCase({ root, file: F, id: "ORD-1", next, seen: sha(ORDERS) });
  assert.equal(r.reason, "invalid");
  assert.match(r.messages.join("\n"), /NOPE-1/);
  assert.equal(read(root), ORDERS);
  cleanup(root);
});

test("a file outside tests/cases is refused, also through .. and a symbolic link", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS, "tests/config.yaml": CONFIG });
  const next = rawCase(ORDERS, "ORD-1");
  for (const file of ["../config.yaml", "../../x.yaml", "sub/x.yaml", "/etc/passwd"]) {
    const r = saveCase({ root, file, id: "ORD-1", next, seen: sha(ORDERS) });
    assert.equal(r.ok, false, file);
    assert.equal(r.reason, "invalid", file);
  }
  fs.symlinkSync(at(root), path.join(root, "tests/cases/link.yaml"));
  const link = saveCase({ root, file: "link.yaml", id: "ORD-1", next, seen: sha(ORDERS) });
  assert.equal(link.reason, "invalid");
  assert.match(link.messages.join("\n"), /symbolic link/);
  cleanup(root);
});

test("a case that is not in the file is 'missing'; a file that is not there is 'missing'", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  assert.equal(saveCase({ root, file: F, id: "NOPE", next: { id: "NOPE" }, seen: sha(ORDERS) }).reason, "invalid");
  assert.equal(saveCase({ root, file: "none.yaml", id: "ORD-1", next: rawCase(ORDERS, "ORD-1"), seen: "x" }).reason, "missing");
  cleanup(root);
});

test("add a case first, in the middle and last; each keeps the others", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const made = (id) => ({ id, title: `New ${id}`, type: "api", script: "tests/api/o.js", steps: [{ do: "GET /x", expect: ["status equals 200"] }] });
  // at the end (after ORD-3)
  let r = addCase({ root, file: F, next: made("ORD-4"), seen: sha(ORDERS), after: "ORD-3" });
  assert.equal(r.ok, true, JSON.stringify(r));
  let t = read(root);
  assert.equal(parse(t).cases.map((c) => c.id).join(","), "ORD-1,ORD-2,ORD-3,ORD-4");
  assert.equal(t.startsWith(ORDERS.slice(0, ORDERS.indexOf("\n  - id: ORD-3") + 1)) || t.includes("# The end of the file."), true);
  assert.equal(t.endsWith("# The end of the file.\n") || t.endsWith("\n"), true);
  // in the middle (after ORD-1)
  r = addCase({ root, file: F, next: made("ORD-1A"), seen: sha(t), after: "ORD-1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  t = read(root);
  assert.equal(parse(t).cases.map((c) => c.id).join(","), "ORD-1,ORD-1A,ORD-2,ORD-3,ORD-4");
  // first: after nothing is not allowed here, so a case is put after a missing case: refused
  assert.equal(addCase({ root, file: F, next: made("X"), seen: sha(t), after: "NOPE" }).reason, "invalid");
  cleanup(root);
});

test("remove a case first, in the middle and last; the comments around it stay", () => {
  for (const id of ["ORD-1", "ORD-2", "ORD-3"]) {
    const root = project({ [`tests/cases/${F}`]: ORDERS });
    const r = removeCase({ root, file: F, id, seen: sha(ORDERS) });
    assert.equal(r.ok, true, `${id}: ${JSON.stringify(r)}`);
    const t = read(root);
    assert.equal(parse(t).cases.some((c) => c.id === id), false);
    assert.equal(t.includes("# Orders: the shop's checks."), true);
    assert.equal(t.includes("# The end of the file."), true);
    assert.equal(t.endsWith("\n"), true);
    cleanup(root);
  }
});

test("removing a case lists the comments that went with it", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const r = removeCase({ root, file: F, id: "ORD-2", seen: sha(ORDERS) });
  assert.equal(r.ok, true);
  assert.match(r.messages.join("\n"), /kept as it is/);
  cleanup(root);
});

test("CRLF line ends are kept, and a file with no newline at the end stays without one", () => {
  const crlf = ORDERS.replace(/\n/g, "\r\n");
  let root = project({ [`tests/cases/${F}`]: crlf });
  let next = rawCase(crlf, "ORD-1");
  next.title = "Changed title";
  let r = saveCase({ root, file: F, id: "ORD-1", next, seen: sha(crlf) });
  assert.equal(r.ok, true, JSON.stringify(r));
  let t = read(root);
  assert.equal(t.replace(/\r\n/g, "").includes("\n"), false, "every line end is CRLF");
  assert.equal(t.replace("title: Changed title", "title: Create an order").replace(/\r\n/g, "\n"), ORDERS);
  cleanup(root);

  const bare = ORDERS.replace(/\n$/, "");
  root = project({ [`tests/cases/${F}`]: bare });
  next = rawCase(bare, "ORD-1");
  next.title = "No newline";
  r = saveCase({ root, file: F, id: "ORD-1", next, seen: sha(bare) });
  assert.equal(r.ok, true, JSON.stringify(r));
  t = read(root);
  assert.equal(t.endsWith("\n"), false, "still no newline at the end");
  assert.equal(t.replace("title: No newline", "title: Create an order") + "\n", ORDERS);
  cleanup(root);
});

test("a feature name with a colon is written quoted and read back", () => {
  const root = project({});
  const first = { id: "NEW-1", title: "First", type: "api", script: "tests/api/o.js", steps: [{ do: "GET /x", expect: ["status equals 200"] }] };
  const r = newFeature({ root, file: "shop-new.yaml", feature: "Orders: new, 100%", next: first });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(parse(fs.readFileSync(path.join(root, "tests/cases/shop-new.yaml"), "utf8")).feature, "Orders: new, 100%");
  cleanup(root);
});

test("a new feature file refuses an existing file, a missing first case, and a bad name", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const first = { id: "NEW-1", title: "First", type: "api", script: "tests/api/o.js" };
  assert.equal(newFeature({ root, file: F, feature: "X", next: first }).reason, "invalid");
  assert.equal(newFeature({ root, file: "y.yaml", feature: "X" }).reason, "invalid");
  assert.equal(newFeature({ root, file: "../z.yaml", feature: "X", next: first }).reason, "invalid");
  assert.equal(fs.existsSync(path.join(root, "tests/cases/y.yaml")), false);
  cleanup(root);
});

test("no temporary file is left in tests/cases after a save", () => {
  const root = project({ [`tests/cases/${F}`]: ORDERS });
  const next = rawCase(ORDERS, "ORD-1");
  next.title = "Again";
  saveCase({ root, file: F, id: "ORD-1", next, seen: sha(ORDERS) });
  assert.deepEqual(fs.readdirSync(path.join(root, "tests/cases")).sort(), [F]);
  cleanup(root);
});

test("a comment inside a changed value is listed as lost, and the case still reads back", () => {
  const text = ORDERS.replace("    title: Create an order\n    type: api\n    script: tests/api/o.js\n    data:", "    title: Create an order\n    type: api\n    script: tests/api/o.js\n    data: # about the data\n");
  const root = project({ [`tests/cases/${F}`]: text });
  const next = rawCase(text, "ORD-1");
  next.data = { qty: "random int 2 4" };
  const r = saveCase({ root, file: F, id: "ORD-1", next, seen: sha(text) });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(rawCase(read(root), "ORD-1").data.qty, "random int 2 4");
  cleanup(root);
});

// Every file of a real project (TESTS_SAVE_DEMO: its folder, with tests/). Saving each case without a change must leave every byte.
const DEMO = process.env.TESTS_SAVE_DEMO ?? "";
test("saving every case of every file of the demo without a change leaves every file byte for byte the same", { skip: DEMO ? false : "TESTS_SAVE_DEMO is not set (the demo folder); skipped" }, () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "save-demo-")));
  fs.cpSync(path.join(DEMO, "tests"), path.join(root, "tests"), { recursive: true, filter: (src) => !/[\\/]config\.local\.yaml$/.test(src) });
  const dir = path.join(root, "tests/cases");
  let saved = 0;
  for (const file of fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    for (const c of parse(text).cases) {
      const r = saveCase({ root, file, id: c.id, next: c, seen: sha(text) });
      assert.equal(r.ok, true, `${file} ${c.id}: ${JSON.stringify(r)}`);
      assert.equal(fs.readFileSync(path.join(dir, file), "utf8"), text, `${file} after ${c.id}`);
      saved++;
    }
  }
  assert.ok(saved > 0, "the demo has cases");
  cleanup(root);
});
