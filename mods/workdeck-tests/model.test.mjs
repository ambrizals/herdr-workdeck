// The logic of the screen (model.js, checks.js): a case to a draft and back, checks, test data, ids, the list, run events.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { BARE, OPS, buildCheck, editCheck, halfCheck, newCheck, parseCheck } from "./checks.js";
import {
  draftProblems, featureFile, fromCase, isDirty, listRows, move, newKind, nextId, parseData, readEvents, same, scalar,
  setArg, shortAddress, toCase, whyNotCase, whyNotCases, wouldCircle,
} from "./model.js";
import { parse } from "./yaml.mjs";

const full = {
  id: "ORD-001", title: "Create", type: "api", script: "tests/api/o.js", signed_in_as: "customer",
  data: { name: "random full_name", qty: 2, code: "007", ok: true }, needs: [{ case: "PRD-001", take: "product_id" }],
  steps: [{ do: "POST /orders", expect: ["status equals 201", "the order is listed", "status  equals 5"] }, { do: "look" }],
};

test("a check in the form is split, and builds back to the same text", () => {
  for (const text of ["status equals 201", "response time below 500", "body.id is not empty", "body.name does not equal {name}"]) {
    const c = parseCheck(text);
    assert.equal(c.form, true, text);
    assert.equal(buildCheck(c), text);
  }
  assert.deepEqual(parseCheck("response time below 500").what, "response time");
});

test("a check that does not fit the form stays one text, untouched", () => {
  for (const text of ["the order is listed", "status  equals 5", "status equals", "body.id is not empty at all", ""]) {
    assert.deepEqual(parseCheck(text), { form: false, text });
  }
});

test("editing a part rebuilds the text; a comparison without a value drops the value", () => {
  const c = parseCheck("status equals 201");
  assert.equal(editCheck(c, "value", "200").text, "status equals 200");
  for (const op of OPS.filter((o) => BARE.includes(o))) assert.equal(editCheck(c, "op", op).text, `status ${op}`);
  assert.equal(editCheck(parseCheck("free words"), "text", "other").text, "other");
});

test("a new check with one side only is reported, an empty new one is not written", () => {
  const half = editCheck(newCheck("api"), "what", "status");
  assert.equal(halfCheck(half), true);
  assert.equal(halfCheck(newCheck("api")), false);
  assert.equal(newCheck("ui").form, false);
  const d = fromCase({ id: "A-1", type: "api", steps: [{ do: "x" }] });
  d.steps[0].checks.push(newCheck("api"));
  assert.deepEqual(toCase(d, { id: "A-1", type: "api", steps: [{ do: "x" }] }).steps, [{ do: "x" }]);
});

test("a case to a draft and back is the same, key order included", () => {
  const back = toCase(fromCase(full), full);
  assert.deepEqual(back, full);
  assert.deepEqual(Object.keys(back), Object.keys(full));
  assert.equal(isDirty(fromCase(full), full), false);
});

test("every demo case comes back the same", { skip: !process.env.TESTS_SAVE_DEMO && "set TESTS_SAVE_DEMO" }, () => {
  const dir = path.join(process.env.TESTS_SAVE_DEMO, "tests", "cases");
  let n = 0;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".yaml"))) {
    for (const c of parse(fs.readFileSync(path.join(dir, name), "utf8")).cases) {
      assert.equal(JSON.stringify(toCase(fromCase(c), c)), JSON.stringify(c), c.id);
      n++;
    }
  }
  assert.ok(n > 5);
});

test("only the edited check changes", () => {
  const d = fromCase(full);
  d.steps[0].checks[0] = { ...editCheck(d.steps[0].checks[0], "value", "200"), original: "status equals 201" };
  assert.deepEqual(toCase(d, full).steps[0].expect, ["status equals 200", "the order is listed", "status  equals 5"]);
  assert.equal(isDirty(d, full), true);
});

test("nothing is added that the file did not have, and emptied settings are left out", () => {
  const c = { id: "A-1", title: "T", type: "ui" };
  const d = fromCase(c);
  assert.deepEqual(toCase(d, c), c);
  d.description = "now";
  assert.deepEqual(Object.keys(toCase(d, c)), ["id", "title", "description", "type"]);
  d.title = "";
  assert.equal("title" in toCase(d, c), false);
});

test("rows keep a missing cell missing", () => {
  const c = { id: "A-1", type: "api", rows: [{ a: 1, b: "x" }, { a: 2 }] };
  assert.deepEqual(toCase(fromCase(c), c).rows, c.rows);
});

test("names that are missing or twice are refused", () => {
  const d = fromCase({ id: "A-1", title: "T", type: "api", data: { a: 1 }, steps: [{ do: "x", expect: ["status equals 1"] }] });
  assert.deepEqual(draftProblems(d), []);
  d.data.push({ name: "a", value: 2 }, { name: "", value: 3 });
  d.steps[0].do = "";
  assert.equal(draftProblems(d).length, 3);
});

test("an empty title is refused", () => {
  const d = fromCase({ id: "A-1", title: "T", type: "ui" });
  d.title = "  ";
  assert.deepEqual(draftProblems(d), ["Give the case a title."]);
});

test("typed values: text stays text, a new number or true becomes one", () => {
  assert.equal(scalar("5", undefined), 5);
  assert.equal(scalar("5", "4"), "5");
  assert.equal(scalar("007", undefined), "007");
  assert.equal(scalar("true", undefined), true);
  assert.equal(same({ a: 1, b: 2 }, { b: 2, a: 1 }), true);
});

test("random kinds are read and written", () => {
  assert.deepEqual(parseData("random int 1 5"), { kind: "int", args: ["1", "5"] });
  assert.deepEqual(parseData("random one_of red, blue"), { kind: "one_of", args: ["red, blue"] });
  assert.deepEqual(parseData("random thing"), { kind: "plain", args: ["random thing"] });
  assert.equal(newKind("email"), "random email");
  assert.equal(setArg("random int 1 5", 1, "9"), "random int 1 9");
});

test("new ids and files do not collide", () => {
  assert.equal(nextId(["ORD-001", "ORD-008"], ["ORD-001", "ORD-008"]), "ORD-009");
  assert.equal(nextId([], [], "Pay ments"), "PAY-001");
  assert.equal(featureFile("Orders", ["tests/cases/orders.yaml"]), "orders-2.yaml");
});

test("a need that would go in a circle is found", () => {
  const cases = [{ id: "a", needs: [] }, { id: "b", needs: [{ case: "a" }] }, { id: "c", needs: [{ case: "b" }] }];
  assert.equal(wouldCircle(cases, "a", "c"), true);
  assert.equal(wouldCircle(cases, "c", "a"), false);
});

test("a run is off when a program it uses is missing", () => {
  const api = { tools: ["k6"] }, ui = { tools: ["playwright"] }, both = { tools: ["k6", "playwright"] };
  assert.equal(whyNotCase(api, { k6: true, playwright: false }), null);
  assert.match(whyNotCase(both, { k6: true, playwright: false }), /Playwright/);
  assert.match(whyNotCase(api, { k6: false, playwright: true }), /k6/);
  assert.equal(whyNotCases([api, ui], { k6: true, playwright: false }), null);
  assert.match(whyNotCases([ui], { k6: true, playwright: false }), /Playwright/);
  assert.match(whyNotCases([api, ui], { k6: false, playwright: true }), /k6/);
  assert.equal(whyNotCases([ui], { k6: false, playwright: true }), null);
});

test("the list is grouped by feature, searched, and folded", () => {
  const cases = [{ id: "A-1", title: "Buy", file: "a", feature: "A" }, { id: "B-1", title: "Sell", file: "b", feature: "B" }];
  assert.deepEqual(listRows(cases).map((r) => r.key), ["feature:a", "case:A-1", "feature:b", "case:B-1"]);
  assert.deepEqual(listRows(cases, "sel").map((r) => r.key), ["feature:b", "case:B-1"]);
  assert.deepEqual(listRows(cases, "", { a: true }).map((r) => r.key), ["feature:a", "feature:b", "case:B-1"]);
  const list = [1, 2];
  assert.equal(move(list, 0, -1), false);
  assert.equal(move(list, 0, 1), true);
  assert.deepEqual(list, [2, 1]);
});

test("run events: progress from whole lines only, and the end", () => {
  const lines = [{ event: "start", total: 2, order: ["a", "b"] }, { event: "case", id: "a", state: "passed" }, { event: "case", id: "b", state: "running" }];
  const text = lines.map((l) => JSON.stringify(l)).join("\n") + "\n{\"event\":\"end\"";
  const e = readEvents(text);
  assert.deepEqual([e.total, e.done, e.current, e.end], [2, 1, "b", null]);
  assert.equal(readEvents(`${JSON.stringify({ event: "end", code: 2 })}\n`).end.code, 2);
});

test("addresses in the top bar", () => {
  assert.equal(shortAddress("http://localhost:13000/x"), ":13000");
  assert.equal(shortAddress("https://shop.example.com"), "shop.example.com");
  assert.equal(shortAddress(""), "-");
});
