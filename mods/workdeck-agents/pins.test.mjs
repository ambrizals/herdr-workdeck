import test from "node:test"; import assert from "node:assert/strict"; import { toggled, pinnedFirst } from "./pins.js";
const spaces = [{ tabs: [{ id: "a" }, { id: "b" }] }, { tabs: [{ id: "c" }] }];
test("pin, unpin, and drop tabs that are gone", () => {
  assert.deepEqual(toggled(null, "a", spaces), ["a"]); assert.deepEqual(toggled(["gone", "a"], "c", spaces), ["a", "c"]);
  assert.deepEqual(toggled(["a", "c"], "a", spaces), ["c"]); assert.deepEqual(toggled(["x"], "a", []), ["x", "a"]); });
test("pinned tabs come first, in the order they were pinned", () => {
  const tabs = ["a", "b", "c", "d"].map((id) => ({ tab: { id } })), ids = (l) => l.map((x) => x.tab.id).join("");
  assert.equal(ids(pinnedFirst(tabs, ["d", "b"])), "dbac"); assert.equal(pinnedFirst(tabs, ["z"]), tabs); assert.equal(pinnedFirst(tabs, undefined), tabs); });
