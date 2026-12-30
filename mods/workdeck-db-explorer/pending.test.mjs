import test from "node:test";
import assert from "node:assert/strict";
import * as P from "./pending.js";
import { parseCsv } from "./logic.js";

const key = { id: "7" };

test("an edit keeps the first saved value, and going back to it drops the change", () => {
  let p = P.setCell(P.none(), key, "status", "paid", "open");
  p = P.setCell(p, key, "status", "ignored", "gone");
  assert.deepEqual(P.toChanges(p), [{ type: "update", key, before: { status: "paid" }, after: { status: "gone" }, id: '["7"]' }]);
  assert.ok(P.isEmpty(P.setCell(p, key, "status", "x", "paid")));
});

test("NULL, empty text and the default stay apart", () => {
  const p = P.setCell(P.none(), key, "note", null, "");
  assert.equal(p.updates['["7"]'].after.note, "");
  assert.equal(P.counts(P.setCell(P.none(), key, "note", "", null)).edited, 1);
  let q = P.insert(P.none(), [{ a: null, b: "" }]);
  q = P.setNew(q, q.inserts[0].id, "a", undefined);
  assert.deepEqual(q.inserts[0].values, { b: "" });
});

test("a deleted row loses its edits, deletes run first, and a state is never changed in place", () => {
  const a = P.insert(P.setCell(P.none(), key, "n", "1", "2"), [{ n: "5" }]);
  const b = P.remove(a, [{ key, before: { n: "1" } }]);
  assert.deepEqual(P.toChanges(b).map((c) => c.type), ["delete", "insert"]);
  assert.equal(P.counts(a).edited, 1);
  assert.ok(P.isEmpty(P.removeNew(P.revert(b, '["7"]'), [b.inserts[0].id])));
});

test("someone else changed the row: mine and theirs", () => {
  const id = '["7"]';
  const p = P.setCell(P.setCell(P.none(), key, "total", "6400", "6480"), key, "note", "a", "b");
  const now = { id: "7", total: "6300", note: "a" };
  assert.deepEqual(P.differences(p, id, now), [{ column: "total", was: "6400", now: "6300", mine: "6480" }]);
  assert.equal(P.keepMine(p, id, now).updates[id].before.total, "6300");
  assert.equal(P.keepMine(p, id, now).updates[id].after.total, "6480");
  assert.deepEqual(P.useTheirs(p, id, now).updates[id].after, { note: "b" });
  assert.ok(P.isEmpty(P.useTheirs(p, id, null)));
});

test("pasted rows: tabs, CSV, a line of names, NULL", () => {
  assert.deepEqual(P.pastedRows("1\ta\n2\tNULL\n", ["id", "n"], parseCsv), [{ id: "1", n: "a" }, { id: "2", n: null }]);
  assert.deepEqual(P.pastedRows('n,id\n"x, y",3', ["id", "n"], parseCsv), [{ n: "x, y", id: "3" }]);
  assert.deepEqual(P.pastedRows("  ", ["id"], parseCsv), []);
});

test("a draft goes to disk and back", () => {
  const p = P.setCell(P.none(), key, "n", "1", null);
  assert.deepEqual(P.parseDraft(JSON.parse(JSON.stringify(p))), p);
  assert.equal(P.parseDraft({}), null);
  assert.equal(P.parseDraft(P.none()), null);
});
