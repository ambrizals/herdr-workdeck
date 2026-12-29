import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { contextOf } from "../workdeck-pane-controls/context.mjs";
import { rowsOf } from "./own-rows.js";
const sub = (id, running = false) => ({ id, title: `T${id}`, running, state: running ? "running" : "completed", ms: 133000, used: 15072, agent: "fixers" });
const of = (list, total = list.length) => rowsOf({ agent: "kilo", subs: { session: "s", total, running: 0, list } });
test("no subagents, no rows", () => { assert.deepEqual(rowsOf(null), []); assert.deepEqual(rowsOf({ agent: "opencode" }), []); });
test("rows open their own history; with mode, state and time", () => {
  const r = of([sub("a", true), sub("b")]);
  assert.deepEqual(r.map((x) => [x.t.status, x.open.pick, x.mode, x.state, x.took]), [["working", "a", "fixers", "running", "2m 13s"], ["idle", "b", "fixers", "completed", "2m 13s"]]);
});
test("many: five and a row for the rest, but every running one", () => {
  const eight = [..."abcdefgh"].map((x) => sub(x));
  assert.deepEqual(of(eight, 87).map((x) => x.more ?? 1), [1, 1, 1, 1, 1, 82]);
  assert.equal(of([..."abcdefg"].map((x) => sub(x, true)), 7).length, 7);
});
test("from the database to the rows: each opens itself, the oldest too", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "own-")); t.after(() => fs.rmSync(home, { recursive: true }));
  fs.mkdirSync(path.join(home, ".local/share/kilo"), { recursive: true });
  const db = new DatabaseSync(path.join(home, ".local/share/kilo/kilo.db"));
  db.exec(`CREATE TABLE session(id,parent_id,title,directory,agent,time_created,time_updated); CREATE TABLE message(id,session_id,time_created,data);
    INSERT INTO session VALUES ('s',NULL,'T','/a',NULL,1,1),('old','s','Same','/a','fixers',2,2),('mid','s','Same','/a','fixers',3,3),('new','s','Same','/a','fixers',4,4)`);
  db.close();
  const c = await contextOf({ title: "Kilo CLI | T", foreground: { argv: ["kilo"], cwd: "/a" } }, home, { limits: {} });
  const rows = rowsOf(c);
  assert.deepEqual(rows.map((r) => r.open), ["new", "mid", "old"].map((pick) => ({ agent: "kilo", session: "s", pick })));
  assert.equal(rows[2].dir, "/a");
  assert.ok(rows.every((r) => r.mode === "fixers" && r.state && /^\d+[smh]/.test(r.took)));
  assert.equal(new Set(rows.map((r) => r.t.address)).size, 3);
});
