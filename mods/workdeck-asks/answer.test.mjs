import test from "node:test"; import assert from "node:assert/strict"; import { plan } from "./answer.mjs"; import { ofTool } from "./asks.mjs";
const q = { ...ofTool("question", { questions: [{ question: "Tabs or spaces?", options: [{ label: "Tabs" }, { label: "Spaces" }] }] }), id: "q" };
const qs = "┃ Tabs or spaces?\n┃ 1. Tabs\n┃    wide\n┃ 2. Spaces\n┃ 3. Type your own answer";
test("a choice is its number, only while it is on the screen", () => {
  assert.deepEqual(plan("kilo", q, { ask: q, pick: 2 }, qs), { keys: ["2"] }); assert.ok(plan("kilo", q, { ask: q, pick: 2 }, "┃ >").why); assert.ok(plan("kilo", q, { ask: q, pick: 3 }, qs).why);
  assert.ok(plan("kilo", { ...q, text: "Other?" }, { ask: q, pick: 1 }, qs).why); assert.ok(plan("kilo", null, { ask: q, pick: 1 }, qs).why); });
const b = { ...ofTool("bash", { command: "rm -r build &&\n  ls" }), id: "b" }, box = (c) => `△ Permission required\n┃ $ ${c}\n┃ Allow once   Allow always   Reject`;
test("Kilo and OpenCode: allow once or reject exactly that command", () => {
  assert.deepEqual(plan("kilo", b, { ask: b, allow: true }, box("rm -r build &&\n┃ ls")), { keys: ["enter"] }); assert.deepEqual(plan("opencode", b, { ask: b, allow: false }, box("rm -r build && ls")), { keys: ["right", "right", "enter"] });
  assert.ok(plan("kilo", b, { ask: b, allow: true }, "$ rm -r build && ls\n" + box("rm -rf /")).why); });
test("Claude Code: the numbers of Yes and No", () => {
  const s = (c) => `${"─".repeat(9)}\n Bash command\n ${c}\n Do you want to proceed?\n ❯ 1. Yes\n   2. Yes, and don't ask again\n   3. No\n`;
  assert.deepEqual(plan("claude", b, { ask: b, allow: true }, s("rm -r build && ls")), { keys: ["1"] }); assert.deepEqual(plan("claude", b, { ask: b, allow: false }, s("rm -r build && ls")), { keys: ["3"] }); assert.ok(plan("claude", b, { ask: b, allow: true }, "rm -r build && ls\n" + s("other")).why); });
test("changes to files and several questions need the window", () => {
  const e = ofTool("edit", { filePath: "a.js" }), m = ofTool("question", { questions: [{ question: "A?", options: ["x"] }, { question: "B?", options: ["y"] }] });
  assert.equal(e.can, null); assert.equal(m.can, null); assert.equal(ofTool("bash", { command: "x".repeat(1001) }).can, null); assert.ok(plan("kilo", e, { ask: e, allow: true }, box("a.js")).why); });
