import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeRow, inside, modelOf, said, talk, talks } from "./talks.mjs";
const J = (...x) => x.map((r) => JSON.stringify(r)).join("\n") + "\n";
test("folders", () => {
  assert.deepEqual([["/h/p", "/h/p/"], ["/h/p/a", "/h/p"], ["/h/pa", "/h/p"], ["/h/p", "/h"], ["/h", "/h"], [null, "/h"]].map(([a, b]) => inside(a, b, "/h")), [true, true, false, false, true, false]);
});
test("what a person wrote, and model names", () => {
  assert.equal(said("<system-reminder>x\ny</system-reminder>\nFix it"), "Fix it");
  assert.equal(said("<command-message>a</command-message>\n<command-name>/plan</command-name>\n<command-args>the login</command-args>"), "/plan the login");
  assert.equal(said("<local-command-stdout>x</local-command-stdout>"), "");
  assert.deepEqual([modelOf('{"id":"z-ai/glm-5","providerID":"kilo"}'), modelOf("claude-opus-5-6-20261101"), modelOf(null), modelOf("null"), modelOf("<synthetic>")], ["glm-5", "opus-5-6", null, null, null]);
});
test("a log of Claude Code", () => {
  const head = J({ type: "mode" }, { type: "user", cwd: "/w/app", timestamp: "2026-12-01T10:00:00Z", message: { content: "Fix the login" } });
  assert.equal(claudeRow(head, "", "s", 5).title, "Fix the login");
  const r = claudeRow(head, 'cut":1}\n' + J({ type: "ai-title", aiTitle: "Login fix" }, { type: "assistant", timestamp: "2026-12-02T10:00:00Z", message: { model: "claude-opus-5-6" } }), "s", 5);
  assert.deepEqual([r.title, r.folder, r.model, r.at], ["Login fix", "/w/app", "opus-5-6", Date.parse("2026-12-02T10:00:00Z")]);
  assert.equal(claudeRow(J({ type: "mode" }), "", "s", 5), null);
});
test("a folder's conversations of three agents, and one of them", async () => {
  const { DatabaseSync } = await import("node:sqlite"), home = fs.mkdtempSync(path.join(os.tmpdir(), "talks-"));
  try {
    fs.mkdirSync(path.join(home, ".claude/projects/-w-app"), { recursive: true }); fs.mkdirSync(path.join(home, ".local/share/kilo"), { recursive: true }); fs.mkdirSync(path.join(home, ".local/share/opencode"), { recursive: true });
    fs.writeFileSync(path.join(home, ".claude/projects/-w-app/c-1.jsonl"), J({ type: "user", uuid: "1", cwd: "/w/app", timestamp: "2026-12-01T10:00:00Z", message: { content: "Fix <b>it</b>" } }, { type: "user", uuid: "s", isSidechain: true, message: { content: "inner" } }, { type: "assistant", uuid: "2", message: { content: [{ type: "tool_use", id: "t", name: "Read", input: { file_path: "a.js" } }, { type: "text", text: "Done" }] } }, { type: "user", uuid: "3", message: { content: [{ type: "tool_result", tool_use_id: "t", content: "x" }] } }));
    fs.writeFileSync(path.join(home, ".local/share/opencode/opencode.db"), "not a database, but long enough to be read as one".repeat(20));
    const db = new DatabaseSync(path.join(home, ".local/share/kilo/kilo.db"));
    db.exec("CREATE TABLE session (id, parent_id, directory, title, time_updated, time_archived, model, cost); CREATE TABLE message (id, session_id, time_created, data); CREATE TABLE part (id, message_id, session_id, data)");
    const add = db.prepare("INSERT INTO session VALUES (?,?,?,?,?,?,?,?)");
    add.run("a", null, "/w/app/api", "Add tests", 9e12, null, '{"id":"glm-5"}', 0.5); add.run("b", "a", "/w/app", "Sub", 1, null, null, 0); add.run("c", null, "/w/other", "Other", 1, null, null, 0); add.run("d", null, "/w/app", "New session - 1", 1, null, null, 0); add.run("e", null, "/w/app", "New session - 2", 2, null, null, 0); add.run("f", null, "/w/app", "Old", 2, 5, null, 0);
    db.prepare("INSERT INTO message VALUES ('m','e',1,?)").run('{"role":"user"}'); db.prepare("INSERT INTO part VALUES ('p','m','e',?)").run('{"type":"text","text":"What is this?"}'); db.close();
    const r = await talks("/w/app", home);
    assert.deepEqual(r.rows.map((x) => [x.agent, x.session, x.title, x.model, x.cost]), [["kilo", "a", "Add tests", "glm-5", 0.5], ["claude", "c-1", "Fix <b>it</b>", null, null], ["kilo", "e", "What is this?", null, null]]);
    assert.deepEqual(r.failed, ["opencode"]);
    assert.deepEqual((await talk("claude", "c-1", home)).steps.map((s) => [s.kind, s.text ?? s.about]), [["asked", "Fix <b>it</b>"], ["tool", "a.js"], ["text", "Done"]]);
    assert.deepEqual((await talk("kilo", "e", home)).steps.map((s) => s.text), ["What is this?"]);
    await assert.rejects(talk("claude", "../x", home)); await assert.rejects(talk("bash", "x", home));
  } finally { fs.rmSync(home, { recursive: true }); }
});
