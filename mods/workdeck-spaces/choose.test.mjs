import test from "node:test";
import assert from "node:assert/strict";
import { choose, remember } from "./choose.js";

test("choosing a space comes back to its page or its tab", () => {
  const last = { a: "tab", b: "page" };
  assert.equal(choose(last, "b", "a"), "tab");
  assert.equal(choose(last, "a", "b"), "page");
  assert.equal(choose(last, "a", "new"), "page");
  assert.equal(choose(last, "a", "a"), "page"); // left on a tab, but it is in front
  assert.equal(choose(last, "b", "b"), "page");
});

test("a space is left on its page or on a tab", () => {
  const ids = ["a", "b"];
  let last = remember({}, null, "a", ids);
  assert.deepEqual(last, { a: "tab" });
  assert.equal(remember(last, null, "a", ids), last);
  assert.equal(remember(last, { space: "b", at: 1 }, "a", ids), last); // b's page is asked for, a is still in front
  last = remember(last, { space: "b", tab: "t" }, "b", ids);
  assert.deepEqual(last, { a: "tab", b: "page" });
  assert.deepEqual(remember(last, null, "a", ["a"]), { a: "tab" }); // b was closed
});
