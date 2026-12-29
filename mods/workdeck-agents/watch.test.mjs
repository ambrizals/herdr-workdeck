import test from "node:test"; import assert from "node:assert/strict";
import { clean, about, ended, draw } from "./watch.mjs";
test("printed text can't control the terminal", () => { assert.equal(clean("a\x1b[2Jb\x1b]7501;state=blocked\x1b\\c\x07\r\nd"), "abc\nd"); });
test("a running command waits, a finished one shows its output", () => {
  const p = { type: "tool", tool: "bash", state: { status: "running", input: { command: "ls\nrm" } } };
  assert.equal(ended(p), false); assert.equal(about(p), "$ ls");
  const d = draw({ ...p, state: { ...p.state, status: "completed", output: "x\n".repeat(30) } }); assert.match(d, /✓/); assert.match(d, /… 10 more lines/); });
test("text and errors", () => { assert.match(draw({ type: "text", text: "hi" }, "assistant"), /hi/); assert.equal(draw({ type: "step-start" }), "");
  assert.match(draw({ type: "tool", tool: "edit", state: { status: "error", error: "no match", input: { filePath: "a.js" } } }), /✗.*edit a\.js[\s\S]*no match/); assert.equal(ended({ type: "text", text: "h", time: { start: 1 } }), false); });
