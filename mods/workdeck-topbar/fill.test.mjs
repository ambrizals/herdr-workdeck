import test from "node:test"; import assert from "node:assert/strict"; import { front, change } from "./fill.mjs";
test("the agent in front", () => {
  assert.deepEqual(front("  10 Ss   /bin/zsh -lic x kilo\n  12 S+   /opt/homebrew/bin/opencode --prompt hi"), { agent: "opencode", pid: 12 });
  assert.deepEqual(front("  12 S+   node /usr/local/bin/kilo -m x"), { agent: "kilo", pid: 12 });
  assert.equal(front("  10 S+   -zsh\n 12 S kilo"), null); assert.equal(front("  9 S+ vim kilo.md"), null); });
test("sent once, and undone when it has gone", () => {
  const now = { agent: "kilo", pid: 5 }; assert.equal(change(undefined, now, "0d1117"), "0d1117"); assert.equal(change({ pid: 5, color: "0d1117" }, now, "0d1117"), null);
  assert.equal(change({ pid: 4, color: "0d1117" }, now, "0d1117"), "0d1117"); assert.equal(change({ pid: 5, color: "0d1117" }, null, null), "reset"); assert.equal(change(undefined, null, null), null); });
