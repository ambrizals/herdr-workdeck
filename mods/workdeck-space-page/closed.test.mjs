import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const C = await import("data:text/javascript," + encodeURIComponent(fs.readFileSync(new URL("./closed.js", import.meta.url), "utf8")));
const now = new Date(2026, 11, 30, 12, 0).getTime(), h = 3600e3;
const core = [{ terminal: "t1", name: "1", title: "me@mac:~/app", folder: "/app", at: now - h, code: 0 }, { terminal: "t2", name: "2", title: "OC | Add tests", folder: "/app", at: now - 2 * h, code: 0 }, { terminal: "t3", name: "npm test", title: "", folder: "/app", at: now - 26 * h, code: 1 }];
test("terminals and conversations in one list, newest first", () => {
  const rows = C.merge([{ terminal: null, title: "Add tests", agent: "opencode", session: "s2", folder: "/app", at: null }, { terminal: "t9", title: "Fix login", agent: "claude", session: "c9", folder: "/app", at: now - 60e3 }], core);
  assert.deepEqual(rows.map((r) => [r.key, r.title, r.kind, r.text]), [["t9", "Fix login", "Claude Code", false], ["t1", "Terminal", "Terminal", true], ["t2", "Add tests", "OpenCode", true], ["t3", "npm test", "Terminal", true]]);
  assert.deepEqual(rows.map(C.actionOf), ["Continue", "Open again", "Continue", "Open again"]);
  assert.deepEqual(C.tabOf(rows[0]), { folder: "/app", argv: ["claude", "--resume", "c9"] });
  assert.deepEqual(C.tabOf(rows[3]), { folder: "/app", name: "npm test" });
  assert.equal(C.filter(rows, "claude", "").length, 1); assert.equal(C.filter(rows, "all", "NPM app").length, 1);
});
test("what is open or removed isn't listed, a conversation once", () => {
  assert.deepEqual(C.merge([], core, { hidden: ["t1"], open: ["t2"] }).map((r) => r.key), ["t3"]);
  const twice = [{ terminal: "t5", agent: "claude", session: "c", title: "A", at: 2 }, { terminal: "t4", agent: "claude", session: "c", title: "A", at: 1 }];
  assert.deepEqual(C.merge(twice, []).map((r) => r.key), ["t5"]);
  assert.equal(C.merge(twice, [], { open: ["c"] }).length, 0);
});
test("an agent without a known conversation only opens a terminal", () => assert.equal(C.actionOf(C.merge([], [core[1]])[0]), "Open again"));
test("days and times", () => {
  assert.deepEqual([now, now - 5 * 60e3, now - 3 * h, now - 26 * h, now - 72 * h, null].map((x) => C.when(x, now)), ["just now", "5m ago", "3h ago", "Yesterday, 10:00", "27 December, 12:00", ""]);
  assert.deepEqual(C.days(C.merge([], core), now).map((d) => [d.day, d.rows.length]), [["Today", 2], ["Yesterday", 1]]);
});
test("text of a terminal", () => {
  const l = C.linesOf("\n\x1b[31mred\x1b[0m  \r\nTwo\n\n\n"); assert.deepEqual(l, ["red", "Two"]); assert.deepEqual(C.found(l, "tw"), [1]); assert.deepEqual(C.found(l, ""), []); assert.deepEqual(C.wrap(["abcde", "", "ab"], 2), ["ab", "cd", "e", "", "ab"]);
});
const talks = [{ agent: "opencode", session: "s2", title: "Add tests", folder: "/app", at: now - 60e3, model: "glm-5", cost: 0.5 }, { agent: "claude", session: "c1", title: "Fix login", folder: "/app/a", at: now - 30 * h, model: "opus-5-6", cost: null }];
test("conversations and closed terminals in one list", () => {
  const rows = C.history(C.merge([{ terminal: "t8", title: "Fix login", agent: "claude", session: "c1", folder: "/app", at: now }, { terminal: "t7", title: "Elsewhere", agent: "kilo", session: "k", folder: "/b", at: now }], core), talks, { sessions: { c1: "p1" } });
  assert.deepEqual(rows.map((r) => [r.key, r.title, r.text, C.actionOf(r)]), [["k", "Elsewhere", true, "Continue"], ["s2", "Add tests", true, "Continue"], ["t1", "Terminal", true, "Open again"], ["t3", "npm test", true, "Open again"], ["c1", "Fix login", true, "Go to tab"]]);
  assert.deepEqual(["all", "claude", "opencode", "kilo", "terminals"].map((k) => C.filter(rows, k, "").length), [5, 1, 1, 1, 2]);
  assert.deepEqual(C.history([], talks, { hidden: ["s2"] }).map((r) => r.key), ["c1"]);
  assert.deepEqual([C.timeOf(now - 60e3, now), C.timeOf(now - 26 * h, now), C.money(0.421), C.money(0.001), C.money(null)], ["1m ago", "10:00", "$0.42", "<$0.01", ""]);
});
test("a conversation with its work folded", () => {
  const tool = (key, name, about, status = "completed") => ({ key, kind: "tool", name, about, status });
  const b = C.blocks([{ key: "1", kind: "asked", text: "Fix" }, tool("2", "Read", "/a/x.js"), tool("3", "read", "/a/y.js"), tool("4", "Bash", "npm test", "error"), tool("5", "mcp__a", ""), { key: "6", kind: "text", text: "Done" }]);
  assert.deepEqual(b.map((x) => x.label ?? x.text), ["Fix", "Read 2 files", "Ran a command", "Used mcp__a", "Done"]); assert.equal(b[1].about, "x.js, y.js"); assert.equal(b[2].bad, 1);
  assert.equal(C.plain(b.slice(0, 2), "Kilo Code"), "You:\nFix\n\n[Read 2 files: x.js, y.js]"); assert.deepEqual(C.hitsIn(b, "npm"), [2]);
});
test("folders as the space calls them", () => assert.deepEqual(["/w/app", "/w/app/api", "/w/apple", "/x"].map((f) => C.shortFolder(f, "/w/app")), ["app", "app/api", "/w/apple", "/x"]));
