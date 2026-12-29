import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { kiloRow, claudeRow, spentIn, spentRows } from "./balances.mjs";

test("Kilo's balance, zero included", () => {
  assert.deepEqual(kiloRow('{"email":"x","balance":0}'), { id: "kilo", name: "Kilo Gateway", usd: 0 });
  assert.equal(kiloRow("Not logged in"), null); assert.equal(kiloRow('{"balance":null}'), null);
});
test("Claude: what is left, after other lines, with a limit missing", () => {
  const reply = (l) => `starting\n{"type":"system"}\n${JSON.stringify({ type: "control_response", response: { request_id: "usage", subtype: "success", response: { subscription_type: "team", rate_limits: l } } })}\n`;
  assert.deepEqual(claudeRow(reply({ five_hour: { utilization: 2.4, resets_at: "2026-01-01T00:00:00Z" }, seven_day: null })),
    { id: "claude", name: "Claude", plan: "team", limits: [{ id: "5h", name: "5 hours", left: 98, resets: Date.UTC(2026, 0, 1) }] });
  assert.equal(claudeRow(reply({})), null); assert.equal(claudeRow(""), null);
});
test("spent this month by provider, without Kilo's own", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE message(time_created,data); CREATE TABLE session_message(type,time_created,data)");
  const add = (at, providerID, cost, role = "assistant") => db.prepare("INSERT INTO message VALUES (?,?)").run(at, JSON.stringify({ role, providerID, cost }));
  add(1, "openai", 9); add(5, "openai", 1); add(6, "openai", 0.5); add(6, "kilo", 3); add(6, "groq", 0);
  db.prepare("INSERT INTO session_message VALUES ('assistant',6,?)").run(JSON.stringify({ model: { providerID: "openai" }, cost: 2 }));
  assert.deepEqual(spentRows(spentIn(db, 5)), [{ id: "openai", name: "OpenAI", spent: 3.5 }]);
});
