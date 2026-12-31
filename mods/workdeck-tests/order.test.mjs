import test from "node:test";
import assert from "node:assert/strict";
import { choose, failedIn, order } from "./order.mjs";

const c = (id, feature, file, needs = []) => ({ id, feature, file, needs });
const need = (id, run = "once") => ({ case: id, take: null, run });
const cases = [
  c("PRD-001", "Products", "tests/cases/products.yaml"),
  c("ORD-001", "Orders", "tests/cases/orders.yaml", [need("PRD-001")]),
  c("ORD-002", "Orders", "tests/cases/orders.yaml", [need("PRD-001", "every")]),
  c("ORD-003", "Orders", "tests/cases/orders.yaml", [need("ORD-001")]),
  c("ORD-004", "Orders", "tests/cases/orders.yaml", [need("ORD-003"), need("PRD-002", "every")]),
  c("PRD-002", "Products", "tests/cases/products.yaml", [need("PRD-001")]),
  c("LOG-001", "Login", "tests/cases/login.yaml"),
];

test("choose: everything in file order when nothing is asked", () => {
  assert.deepEqual(choose(cases, {}).ids, cases.map((x) => x.id));
});

test("choose: by case id, by feature name (any letter case) and by file name", () => {
  assert.deepEqual(choose(cases, { ids: ["ORD-004"] }).ids, ["ORD-004"]);
  assert.deepEqual(choose(cases, { feature: "orders" }).ids, ["ORD-001", "ORD-002", "ORD-003", "ORD-004"]);
  assert.deepEqual(choose(cases, { feature: "Products" }).ids, ["PRD-001", "PRD-002"]);
  assert.deepEqual(choose(cases, { feature: "login" }).ids, ["LOG-001"]);
});

test("choose: failed keeps only the ids given", () => {
  assert.deepEqual(choose(cases, { failed: ["ORD-003", "LOG-001"] }).ids, ["ORD-003", "LOG-001"]);
  assert.deepEqual(choose(cases, { failed: [] }).ids, []);
});

test("choose: wrong input is a plain message", () => {
  assert.match(choose(cases, { ids: ["NOPE-1"] }).error, /no case NOPE-1 in tests\/cases/);
  assert.match(choose(cases, { feature: "Shipping" }).error, /no feature Shipping/);
  assert.match(choose(cases, { ids: ["LOG-001"], feature: "Orders" }).error, /case LOG-001 is not in feature Orders/);
});

test("order: a case comes after the cases it needs, and those after theirs", () => {
  assert.deepEqual(order(cases, ["ORD-004"]), ["PRD-001", "ORD-001", "ORD-003", "ORD-004"]);
});

test("order: a case needed with run every is not run on its own, but what it needs is", () => {
  // ORD-002 needs PRD-001 every time, so PRD-001 is not listed; the run gives it to ORD-002 each time.
  assert.deepEqual(order(cases, ["ORD-002"]), ["ORD-002"]);
  // PRD-002 is needed every time by ORD-004 and needs PRD-001 once: PRD-001 comes first, PRD-002 is not listed.
  assert.deepEqual(order(cases, ["ORD-004"]), ["PRD-001", "ORD-001", "ORD-003", "ORD-004"]);
});

test("order: a case chosen and also needed is listed once; independent cases keep their order", () => {
  assert.deepEqual(order(cases, ["ORD-001", "PRD-001", "LOG-001"]), ["PRD-001", "ORD-001", "LOG-001"]);
  assert.deepEqual(order(cases, ["LOG-001", "PRD-001"]), ["LOG-001", "PRD-001"]);
  assert.deepEqual(order(cases, []), []);
});

test("order: the same case needed in two places is run once", () => {
  const two = [c("A", "x", "a.yaml"), c("B", "x", "a.yaml", [need("A")]), c("C", "x", "a.yaml", [need("A")])];
  assert.deepEqual(order(two, ["B", "C"]), ["A", "B", "C"]);
});
