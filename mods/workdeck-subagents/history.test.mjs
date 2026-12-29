import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readHistory, step } from "./history.mjs";

test("OpenCode: parts in their own table and in the message", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE session_v2(id); CREATE TABLE session_message(id,session_id,type,seq,data); CREATE TABLE session_part(message_id,session_id,ordinal,data); INSERT INTO session_v2 VALUES('s')");
  const msg = (id, type, seq, d) => db.prepare("INSERT INTO session_message VALUES (?,'s',?,?,?)").run(id, type, seq, JSON.stringify(d));
  msg("u", "user", 1, { text: "Do it" }); msg("i", "idle", 9, {});
  msg("a", "assistant", 2, { content: [] }); msg("b", "assistant", 3, { content: [{ type: "text", text: "Old way" }] });
  const part = (o, d) => db.prepare("INSERT INTO session_part VALUES ('a','s',?,?)").run(o, JSON.stringify(d));
  part(1, { type: "tool", name: "read", state: { status: "completed", input: { path: "/x" }, content: [{ type: "text", text: "body" }] } });
  part(0, { type: "reasoning", text: "Hmm" });
  assert.deepEqual(readHistory(db, "s").steps.map((x) => [x.kind, x.text ?? `${x.name} ${x.about} ${x.output}`]),
    [["asked", "Do it"], ["thinking", "Hmm"], ["tool", "read /x body"], ["text", "Old way"]]);
});
test("Kilo: messages with parts, and an error", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE message(id,session_id,time_created,data); CREATE TABLE part(id,message_id,session_id,data)");
  const msg = (id, at, d) => db.prepare("INSERT INTO message VALUES (?,'s',?,?)").run(id, at, JSON.stringify(d));
  const part = (id, m, d) => db.prepare("INSERT INTO part VALUES (?,?,'s',?)").run(id, m, JSON.stringify(d));
  msg("u", 1, { role: "user" }); part("1", "u", { type: "text", text: "Look" }); part("2", "u", { type: "text", text: "hidden", synthetic: true });
  msg("a", 2, { role: "assistant", error: { name: "MessageAbortedError" } }); part("3", "a", { type: "step-start" }); part("4", "a", { type: "tool", tool: "bash", state: { status: "error", input: { command: "ls\npwd" }, error: "denied" } });
  assert.deepEqual(readHistory(db, "s").steps.map((x) => [x.kind, x.text ?? `${x.name} ${x.about} ${x.output}`]),
    [["asked", "Look"], ["tool", "bash ls denied"], ["error", "MessageAbortedError"]]);
});
test("long output is cut", () => assert.match(step({ type: "tool", tool: "x", state: { output: "a".repeat(7000) } }).output, /1,000 more characters$/));
