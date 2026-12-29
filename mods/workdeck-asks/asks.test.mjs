import test from "node:test"; import assert from "node:assert/strict"; import { DatabaseSync } from "node:sqlite";
import { dialogOf, asking, decide, readClaude, readDb } from "./asks.mjs";
const now = 1e12, reply = (text) => ({ id: "m", text, at: now - 1000 });
test("only a reply that ends by asking counts", () => {
  assert.equal(asking("Done.\n\n**Do you want me to push it?**"), "Do you want me to push it?");
  assert.equal(asking("Questions\nNone.\n\nPlease confirm to proceed with implementation."), "Please confirm to proceed with implementation.");
  assert.equal(asking("Why did it fail? Because of x.\n" + "fact\n".repeat(8)), null);
  assert.equal(asking("All done.\n```js\na ? b : c\nwhat?\n```"), null); assert.equal(asking("Let me know if you want more."), null); });
test("which state says what", () => {
  const q = { id: "q", name: "question", at: 1, input: { questions: [{ question: "Tabs?", options: [{ label: "Yes" }] }] } }, b = { id: "b", name: "bash", at: 2, input: { command: "rm x" } };
  assert.deepEqual(decide({ state: "blocked", tools: [q], reply: null }, now), { kind: "question", text: "Tabs?", options: ["Yes"], can: "pick", id: "q", at: 1 });
  assert.equal(decide({ state: null, tools: [q], reply: null }, now).kind, "question");
  assert.equal(decide({ state: "blocked", tools: [b], reply: null }, now).text, "Allow bash: rm x"); assert.equal(decide({ state: "blocked", tools: [], reply: null }, now).kind, "permission");
  assert.equal(decide({ state: "working", tools: [b], reply: reply("ok?") }, now), null); assert.equal(decide({ state: "idle", tools: [], reply: reply("Go on?") }, now).kind, "reply");
  assert.equal(decide({ state: "idle", tools: [], reply: { ...reply("Go on?"), at: now - 9e7 } }, now), null); });
test("Claude Code's transcript", () => {
  const a = (content) => JSON.stringify({ type: "assistant", uuid: "u", timestamp: "2026-01-01", message: { content } }), u = (content) => JSON.stringify({ type: "user", message: { content } });
  const ask = a([{ type: "tool_use", id: "1", name: "AskUserQuestion", input: { questions: [{ question: "Which?", options: [] }] } }]);
  assert.equal(readClaude([ask]).tools.length, 1); assert.equal(readClaude([ask, u([{ type: "tool_result", tool_use_id: "1" }])]).tools.length, 0);
  assert.equal(readClaude([a([{ type: "text", text: "Go on?" }])]).reply.text, "Go on?"); assert.equal(readClaude([a([{ type: "text", text: "Go on?" }]), u("yes")]).reply, null); });
test("Kilo: a subagent's pending tool, and the main session's reply", () => {
  const db = new DatabaseSync(":memory:"); db.exec("CREATE TABLE session(id,title,directory,parent_id,time_updated); CREATE TABLE message(id,session_id,time_created,data); CREATE TABLE part(id,message_id,session_id,data)");
  const s = db.prepare("INSERT INTO session VALUES(?,?,?,?,1)"), m = db.prepare("INSERT INTO message VALUES(?,?,?,?)"), p = db.prepare("INSERT INTO part VALUES(?,?,?,?)");
  s.run("a", "T", "/x", null); s.run("b", "sub", "/x", "a"); m.run("m1", "a", 1, '{"role":"assistant","time":{"completed":5}}'); p.run("p1", "m1", "a", '{"type":"text","text":"Go on?"}');
  m.run("m2", "b", 2, '{"role":"assistant"}'); p.run("p2", "m2", "b", '{"type":"tool","tool":"bash","callID":"c","state":{"status":"running","input":{"command":"ls"}}}');
  const r = readDb(db, "T", "/x", null); assert.equal(r.reply.text, "Go on?"); assert.equal(r.tools[0].name, "bash"); assert.equal(readDb(db, null, "/x", "b").reply.text, "Go on?"); });
test("Claude Code's dialogs on the screen", () => {
  const rule = "─".repeat(40), foot = "\n\nEnter to select · Esc to cancel";
  assert.deepEqual(dialogOf(`old 1. text\n${rule}\n ☐ Indent\n\nTabs or spaces?\n\n❯ 1. Tabs (Recommended)\n     Wide.\n  2. Spaces\n  3. Type something.\n${rule}\n  4. Chat about this${foot}`), { kind: "question", text: "Tabs or spaces?", options: ["Tabs", "Spaces"] });
  const p = dialogOf(`${rule}\n Bash command\n\n   rm -r build\n\n Do you want to proceed?\n ❯ 1. Yes\n   2. No\n\n Esc to cancel`); assert.equal(p.kind, "permission"); assert.equal(p.text, "Bash command · rm -r build: Do you want to proceed?");
  assert.equal(dialogOf("Steps:\n1. one\n2. two\n"), null); });
