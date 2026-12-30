import test from "node:test";
import assert from "node:assert/strict";
import { nameOf } from "./agent-name.js";

const agent = (title, more) => ({ address: "t1", tab_name: "2", title, program: { key: "claude", name: "Claude Code" }, ...more });
const auto = { name: "2", named: false };

test("a tab's number is no name: the conversation's title is", () => {
  assert.equal(nameOf(agent("✳ Fix the login"), auto), "Fix the login");
  assert.equal(nameOf(agent("OC | Fix the login"), auto), "Fix the login");
  assert.equal(nameOf(agent("Fix the login"), { name: "2", named: true }), "Fix the login");
  assert.equal(nameOf(agent("Fix the login")), "Fix the login");
});
test("a name someone gave comes first", () => {
  assert.equal(nameOf(agent("Fix the login"), { name: "Backend", named: true }), "Backend");
  assert.equal(nameOf(agent("Fix the login", { pane_name: "Left" }), { name: "Backend", named: true }), "Left");
  assert.equal(nameOf(agent("Fix the login"), auto, "Mine"), "Mine");
  assert.equal(nameOf(agent("Fix the login"), { name: "Claude Code", named: true }), "Fix the login");
});
test("without a title that tells something it is a new session", () => {
  for (const title of ["", "✳ Claude Code", "t1", "~/Project/me", "/Users/me", "claude"]) assert.equal(nameOf(agent(title), auto), "New session");
  assert.equal(nameOf(null), "agent");
});
