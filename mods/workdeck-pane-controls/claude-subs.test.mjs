import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { readClaudeSubs } from "./claude-subs.mjs";

const T = Date.parse("2026-01-01T10:00:00Z"), at = (s) => new Date(T + s * 1000).toISOString();
const line = (type, s, message, more = {}) => JSON.stringify({ parentUuid: null, isSidechain: true, type, timestamp: at(s), message, ...more }) + "\n";
const said = (s, stop, id, tokens = 100) => line("assistant", s, { id, model: "m1", stop_reason: stop, content: [], usage: { input_tokens: tokens, output_tokens: 1 } });
function make(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "subs-")); t.after(() => fs.rmSync(dir, { recursive: true }));
  for (const [id, text] of Object.entries(files)) { fs.writeFileSync(path.join(dir, `agent-${id}.jsonl`), text); fs.writeFileSync(path.join(dir, `agent-${id}.meta.json`), JSON.stringify({ agentType: "Explore", description: `Task ${id}` })); }
  return dir;
}
test("Claude's subagents: running first, names, time, each reply priced once", (t) => {
  const ask = line("user", 0, { content: "Do it" });
  const dir = make(t, { a: ask + said(5, "tool_use", "r1") + said(5, "tool_use", "r1") + said(20, "end_turn", "r2", 300), b: ask + said(9, "tool_use", "r3"), c: ask + line("user", 4, { content: [{ type: "text", text: "[Request interrupted by user]" }] }), d: ask + line("assistant", 3, { content: [], stop_reason: "stop_sequence" }, { isApiErrorMessage: true }) });
  const r = readClaudeSubs(dir, "s", {}, () => 1, T + 30_000);
  assert.deepEqual([r.total, r.running, r.list[0].id, r.list[0].state, r.list[0].ms], [4, 1, "s/b", "running", 30_000]);
  const by = Object.fromEntries(r.list.map((x) => [x.id, x]));
  assert.deepEqual([by["s/a"].state, by["s/a"].ms, by["s/a"].used, by["s/a"].cost, by["s/a"].title, by["s/a"].agent], ["completed", 20_000, 301, 2, "Task a", "Explore"]);
  assert.deepEqual([by["s/c"].state, by["s/d"].state], ["stopped", "failed"]);
});
test("Claude's subagents: handing the report back is the end, until a new message", (t) => {
  const result = (s, more) => line("user", s, { content: [{ type: "tool_result", tool_use_id: "x", content: "ok" }] }, more);
  const dir = make(t, { a: line("user", 0, { content: "Do it" }) + said(5, "tool_use", "r1") + result(6) + said(7, "tool_use", "r2") + result(8, { toolEndsTurn: true }) }), kept = {};
  assert.deepEqual([readClaudeSubs(dir, "s", kept, null, T + 9000)].map((r) => [r.running, r.list[0].state, r.list[0].ms])[0], [0, "completed", 8000]);
  fs.appendFileSync(path.join(dir, "agent-a.jsonl"), line("user", 20, { content: "One more thing" }));
  assert.equal(readClaudeSubs(dir, "s", kept, null, T + 21000).running, 1);
});
test("Claude's subagents: picked up where it left off, started again, silent for long", (t) => {
  const dir = make(t, { a: line("user", 0, { content: "Do it" }) + said(5, "end_turn", "r1") }), kept = {}, f = path.join(dir, "agent-a.jsonl");
  assert.equal(readClaudeSubs(dir, "s", kept, null, T + 6000).list[0].state, "completed");
  fs.appendFileSync(f, line("user", 8, { content: "One more thing" }) + '{"type":"assistant","cut');
  assert.equal(readClaudeSubs(dir, "s", kept, null, T + 9000).running, 1);
  assert.equal(readClaudeSubs(dir, "s", kept, null, T + 3 * 3600e3).list[0].state, "stopped");
  assert.equal(readClaudeSubs(path.join(dir, "none"), "s", {}, null), null);
});
test("Claude's subagents: the model, those without a price among all, and only as many as asked", (t) => {
  const files = {};
  for (let i = 0; i < 10; i++) files[`x${i}`] = line("user", 0, { content: "Do it" }) + said(5, "end_turn", `r${i}`);
  const dir = make(t, files);
  const few = readClaudeSubs(dir, "s", {}, null, T + 6000);
  assert.deepEqual([few.total, few.list.length, few.unpriced, few.list[0].model], [10, 8, 10, "m1"]);
  const all = readClaudeSubs(dir, "s", {}, () => 1, T + 6000, Infinity);
  assert.deepEqual([all.list.length, all.unpriced, all.cost], [10, 0, 10]);
});
