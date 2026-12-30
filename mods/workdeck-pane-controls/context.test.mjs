import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { priceOf, readClaude, sessionTitle, pickSession, readDb, isRunning, kindsOfUse, readKinds } from "./context.mjs";

const reply = (tokens, more = {}) => JSON.stringify({ type: "assistant", message: { model: "m1", usage: { input_tokens: 1, cache_read_input_tokens: tokens - 1, output_tokens: 0 } }, ...more }) + "\n";
test("Claude: last main reply, picked up where it left off, and compaction", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctx-")); t.after(() => fs.rmSync(dir, { recursive: true }));
  const f = path.join(dir, "a.jsonl");
  fs.writeFileSync(f, reply(100) + reply(900, { isSidechain: true }) + reply(200).slice(0, 20));
  let st = readClaude(f, null);
  assert.equal(st.used, 100); // subagent and half-written line left out
  fs.appendFileSync(f, reply(200).slice(20));
  st = readClaude(f, st); assert.equal(st.used, 200);
  fs.appendFileSync(f, JSON.stringify({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: 360, postTokens: 50 } }) + "\n");
  st = readClaude(f, st);
  assert.equal(st.used, 50); assert.deepEqual(st.compacts, { m1: 360 });
});
test("window titles name the session", () => {
  assert.equal(sessionTitle("OC | Fix a | b"), "Fix a | b");
  assert.equal(sessionTitle("Kilo CLI | X"), "X");
  assert.equal(sessionTitle("OpenCode"), null);
  const s = [{ id: 1, title: "Same", directory: "/a" }, { id: 2, title: "Same", directory: "/b" }, { id: 3, title: "A long title here", directory: "/a" }];
  assert.equal(pickSession(s, "Same", "/b").id, 2);
  assert.equal(pickSession(s, "Same", "/z").id, 1);
  assert.equal(pickSession(s, "A long ti...", "/a").id, 3);
  assert.equal(pickSession(s, "Other", "/a"), null);
});
test("database: the newest reply that has tokens", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE session(id,parent_id,title,directory,time_created,time_updated); CREATE TABLE message(id,session_id,time_created,data)");
  db.prepare("INSERT INTO session VALUES ('s',NULL,'T','/a',1,1)").run();
  const add = (id, at, tokens) => db.prepare("INSERT INTO message VALUES (?,?,?,?)").run(id, "s", at, JSON.stringify({ role: "assistant", providerID: "p", modelID: "m", tokens }));
  add("1", 1, { input: 5, output: 1, reasoning: 1, cache: { read: 90, write: 3 } });
  add("2", 2, { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }); // still running
  assert.deepEqual(readDb(db, "T", "/a"), { used: 100, provider: "p", model: "m", kinds: null, cost: 0 });
  assert.equal(readDb(db, "Nope", "/a"), null);
});

test("subagents: OpenCode's busy and idle times", () => {
  const now = 1e12, s = (busy, idle, updated = now) => ({ time_busy: busy, time_idle: idle, time_updated: updated });
  assert.equal(isRunning(s(now - 5, null), null, now), true);
  assert.equal(isRunning(s(now - 9, now - 5), null, now), false);
  assert.equal(isRunning(s(now - 5, now - 9), null, now), true); // started again
  assert.equal(isRunning(s(now - 2e6, null, now - 2e6), null, now), false); // crashed long ago
});
test("subagents: Kilo's last message, children of children, running first", () => {
  const db = new DatabaseSync(":memory:"), now = Date.now();
  db.exec("CREATE TABLE session(id,parent_id,title,directory,time_created,time_updated); CREATE TABLE message(id,session_id,time_created,data)");
  const ses = (id, parent, title, at) => db.prepare("INSERT INTO session VALUES (?,?,?,'/a',?,?)").run(id, parent, title, at, at);
  const msg = (id, sid, at, data) => db.prepare("INSERT INTO message VALUES (?,?,?,?)").run(id, sid, at, JSON.stringify(data));
  ses("s", null, "T", now); ses("a", "s", "Look (@explore subagent)", now - 30); ses("b", "s", "Done", now - 20); ses("c", "a", "Nested", now - 10); ses("x", "other", "Not ours", now);
  const r = { role: "assistant", providerID: "p", modelID: "m", tokens: { input: 7 } };
  msg("1", "a", now - 9, { ...r, finish: "tool-calls", time: { completed: now } }); // between two steps
  msg("2", "b", now - 9, { ...r, finish: "stop", time: { completed: now } });
  msg("3", "c", now - 9, { ...r, error: { name: "MessageAbortedError" }, time: {} });
  const { subs } = readDb(db, "T", "/a");
  ses("copy", "s", "Copied", now + 500); msg("4", "copy", now - 100, { ...r, finish: "stop", time: { completed: now - 60 } });
  assert.equal(readDb(db, "T", "/a").subs.list.find((x) => x.title === "Copied").ms, 40); // older than its session
  assert.equal(subs.list[2].ms, 20); // from the last reply, not time_updated
  assert.equal(subs.total, 3); assert.equal(subs.running, 1);
  assert.deepEqual(subs.list.map((x) => [x.title, x.running, x.used]), [["Look", true, 7], ["Nested", false, 7], ["Done", false, 7]]);
});
test("Claude's cost: its own total, then the replies since, each once", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctx-")); t.after(() => fs.rmSync(dir, { recursive: true }));
  const f = path.join(dir, "a.jsonl"), say = (id) => JSON.stringify({ type: "assistant", message: { id, model: "m", usage: { input_tokens: 10 } } }) + "\n";
  const price = (m) => (m === "m" ? 1 : null);
  fs.writeFileSync(f, say("1") + say("1") + say("2"));
  let st = readClaude(f, null, price); assert.deepEqual([st.told, st.since], [null, 2]);
  fs.appendFileSync(f, say("2") + JSON.stringify({ type: "cost-state", totalCostUSD: 2.5 }) + "\n" + say("2") + say("3"));
  st = readClaude(f, st, price); assert.deepEqual([st.told, st.since], [2.5, 1]);
  assert.equal(readClaude(f, { at: 5, used: 1, compacts: {} }, price).since, 1); // kept by an older version: read again
});
test("prices: cache kinds and the long-context tier", () => {
  const c = { input: 4, output: 20, cache_read: 0.2, cache_write: 5, tiers: [{ input: 8, output: 40, cache_read: 1, cache_write: 10, tier: { type: "context", size: 3e6 } }] };
  assert.equal(priceOf(c, { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 0, cache_creation_input_tokens: 2e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } }), 4 + 20 + 5 + 8);
  assert.equal(priceOf(c, { input_tokens: 4e6 }), 32); assert.equal(priceOf(null, {}), null);
});
test("Kilo's cost has its subagents' once", () => {
  const make = (own, kid, said) => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE session(id,parent_id,title,directory,cost,time_created,time_updated); CREATE TABLE message(id,session_id,time_created,data)");
    db.prepare("INSERT INTO session VALUES ('s',NULL,'T','/a',?,1,1),('k','s','K','/a',?,1,1)").run(own, kid);
    db.prepare("INSERT INTO message VALUES ('m','s',1,?)").run(JSON.stringify({ role: "assistant", cost: said }));
    return readDb(db, "T", "/a").cost;
  };
  assert.equal(make(1, 0.5, 1.5), 1.5); assert.equal(make(1, 0.5, 1), 1.5); assert.equal(make(0, 0, 0.25), 0.25);
});

test("how a subagent ended", async () => {
  const { stateOf } = await import("./context.mjs");
  const a = (data) => ({ role: "assistant", data });
  assert.equal(stateOf(true, null), "running");
  assert.equal(stateOf(false, a({ finish: "stop", time: { completed: 5 } })), "completed");
  assert.equal(stateOf(false, a({ error: { name: "MessageAbortedError" }, time: { completed: 5 } })), "stopped");
  assert.equal(stateOf(false, a({ error: { type: "aborted" } })), "stopped");
  assert.equal(stateOf(false, a({ error: { name: "UnknownError" }, time: { completed: 5 } })), "failed");
  assert.equal(stateOf(false, a({ finish: "tool-calls", time: { completed: 5 } })), "stopped"); // went silent
  assert.equal(stateOf(false, { role: "user", data: {} }), "stopped");
});

test("what fills it: Claude's tools, read in two goes, start again after a compaction", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ctx-")); t.after(() => fs.rmSync(dir, { recursive: true }));
  const f = path.join(dir, "a.jsonl"), row = (x) => JSON.stringify(x) + "\n";
  const use = (id, name, input, more) => row({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] , usage: {} }, ...more });
  const result = (id, content, more) => row({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content }] }, ...more });
  fs.writeFileSync(f, use("1", "Read", {}) + use("2", "Bash", {}) + use("3", "Edit", { a: "xx" }) + use("4", "Agent", {}) + result("4", "y".repeat(99)));
  let st = readClaude(f, null);
  fs.appendFileSync(f, result("1", "x".repeat(98)) + result("2", [{ type: "text", text: "x".repeat(48) }])
    + result("3", [{ type: "image", source: { data: "z".repeat(5000) } }], { toolUseResult: { file: { dimensions: { displayWidth: 75, displayHeight: 10 } } } }));
  st = readClaude(f, JSON.parse(JSON.stringify(st)));
  assert.deepEqual(st.chars, { read: 100, write: 14, run: 50 });
  assert.deepEqual(st.open, {});
  fs.appendFileSync(f, row({ type: "system", subtype: "compact_boundary", compactMetadata: { postTokens: 5 } }));
  assert.deepEqual(readClaude(f, st).chars, { read: 0, write: 0, run: 0 });
});
test("what fills it: never more than the context", () => {
  assert.deepEqual(kindsOfUse({ read: 400, write: 0, run: 400 }, 1000), { read: 100, write: 0, run: 100 });
  assert.deepEqual(kindsOfUse({ read: 400, write: 0, run: 400 }, 100), { read: 50, write: 0, run: 50 });
  assert.equal(kindsOfUse({ read: 0, write: 0, run: 0 }, 100), null);
});
test("what fills it: Kilo's parts after a compaction, without cleared results; OpenCode's two places", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE message(id,time_created); CREATE TABLE part(session_id,time_created,data); CREATE TABLE session_message(session_id,type,time_created,data); CREATE TABLE session_part(session_id,type,time_created,data)");
  const part = (at, x) => db.prepare("INSERT INTO part VALUES ('s',?,?)").run(at, JSON.stringify(x));
  const tool = (name, output, time = {}) => ({ type: "tool", tool: name, state: { input: {}, output, time } });
  part(1, tool("read", "x".repeat(500)));
  part(2, { type: "compaction" });
  part(3, tool("read", "x".repeat(8))); part(3, tool("bash", "x".repeat(18))); part(3, tool("bash", "x".repeat(90), { compacted: 5 })); part(3, tool("task", "x".repeat(70)));
  assert.deepEqual(readKinds(db, "session", "s"), { read: 10, write: 0, run: 22 });
  const v2 = (name) => ({ type: "tool", name, state: { input: {}, content: [] } });
  db.prepare("INSERT INTO session_message VALUES ('s','assistant',1,?)").run(JSON.stringify({ content: [v2("grep")] }));
  db.prepare("INSERT INTO session_part VALUES ('s','tool',1,?)").run(JSON.stringify(v2("write")));
  assert.deepEqual(readKinds(db, "session_v2", "s"), { read: 4, write: 4, run: 0 });
});

test('a Claude Code that only views a background conversation gives that one', async () => {
  const { claudeSession } = await import('./context.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-view-')), dir = path.join(home, '.claude', 'sessions');
  fs.mkdirSync(dir, { recursive: true });
  const put = (pid, x) => fs.writeFileSync(path.join(dir, `${pid}.json`), JSON.stringify({ pid, ...x }));
  const me = process.pid, up = process.ppid;
  put(1000001, { sessionId: 'plain', kind: 'interactive' });
  put(1000002, { sessionId: 'viewer', kind: 'interactive', parkedJobId: 'gone' });
  put(me, { sessionId: 'login', kind: 'bg', jobId: 'a', name: 'Fix the login' });
  put(up, { sessionId: 'report', kind: 'bg', jobId: 'b', name: 'Report' });
  put(1000003, { sessionId: 'dead', kind: 'bg', jobId: 'c', name: 'Old one' });
  try {
    assert.equal(claudeSession(home, 1000001, 'Fix the login'), 'plain');
    assert.equal(claudeSession(home, 1000002, '✳ Fix the login'), 'login');
    assert.equal(claudeSession(home, 1000002, 'Report'), 'report');
    assert.equal(claudeSession(home, 1000002, 'Old one'), 'viewer');
    put(1000002, { sessionId: 'viewer', kind: 'interactive', parkedJobId: 'b' });
    assert.equal(claudeSession(home, 1000002, 'claude'), 'report');
    put(up, { sessionId: 'report', kind: 'bg', jobId: 'b', name: 'Fix the login' });
    put(1000002, { sessionId: 'viewer', kind: 'interactive', parkedJobId: 'gone' });
    assert.equal(claudeSession(home, 1000002, 'Fix the login'), 'viewer');
    assert.equal(claudeSession(home, 999999, 'x'), null);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
