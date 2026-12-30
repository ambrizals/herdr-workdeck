import test from "node:test";
import assert from "node:assert/strict";
import { checkNews } from "./github/model.js";

const look = (oid, kinds) => ({ oid, kinds });

test("the first look is no news", () => {
  assert.deepEqual(checkNews(undefined, look("a", { unit: "failure" })), { failed: [], passed: 0 });
});
test("a check that fails is told once", () => {
  const running = look("a", { unit: "running", lint: "failure" }), failed = look("a", { unit: "failure", lint: "failure" });
  assert.deepEqual(checkNews(running, failed), { failed: ["unit"], passed: 0 });
  assert.deepEqual(checkNews(failed, failed), { failed: [], passed: 0 });
});
test("all done is told when the last one passes, without those that were skipped", () => {
  const done = look("a", { unit: "success", lint: "success", publish: "skipped" });
  assert.deepEqual(checkNews(look("a", { unit: "running", lint: "success", publish: "pending" }), done), { failed: [], passed: 2 });
  assert.deepEqual(checkNews(done, done), { failed: [], passed: 0 });
  assert.equal(checkNews(look("a", { unit: "running" }), look("a", { unit: "running", lint: "success" })).passed, 0);
});
test("a new commit starts anew: its failures are news, its passes aren't", () => {
  assert.deepEqual(checkNews(look("a", { unit: "failure" }), look("b", { unit: "failure" })).failed, ["unit"]);
  assert.equal(checkNews(look("a", { unit: "running" }), look("b", { unit: "success" })).passed, 0);
});
