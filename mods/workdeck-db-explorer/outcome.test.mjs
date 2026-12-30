import test from "node:test";
import assert from "node:assert/strict";
import { UNSURE, isUnsure, outcomeOf, reviewNote, toRun } from "./outcome.js";

test("an answer from the server is sure, silence is not", () => {
  for (const s of [UNSURE, "server closed the connection unexpectedly", "ERROR 2013 (HY000): Lost connection to MySQL server during query", "The command timed out", "The command stopped with code 137.", "terminating connection due to administrator command"]) assert.ok(isUnsure(s), s);
  for (const s of ["duplicate key value violates unique constraint", "canceling statement due to lock timeout", "Lock wait timeout exceeded; try restarting transaction", "UNIQUE constraint failed: pages.path", "DBX_CONFLICT:0:0"]) assert.ok(!isUnsure(s), s);
});

test("one script that fails changed nothing, and only then it says so", () => {
  assert.equal(outcomeOf({ text: "no" }).title, "Nothing was changed");
  for (const o of [{ text: UNSURE }, { text: "no", done: 2, total: 5 }, { text: "no", atomic: false }, { text: UNSURE, done: 2, total: 5 }]) {
    const r = outcomeOf(o);
    assert.doesNotMatch(`${r.title} ${r.text}`, /nothing/i);
  }
  assert.equal(outcomeOf({ text: UNSURE }).title, "Not sure it was saved");
  assert.match(outcomeOf({ text: "no", done: 2, total: 5 }).text, /Steps 1 to 2 are in the database\. Step 3 and what follows are not\./);
});

test("a new try never repeats what is saved, or what may be", () => {
  const s = ["a", "b", "c"];
  assert.deepEqual(toRun(s, null), s);
  assert.deepEqual(toRun(s, outcomeOf({ text: "no", total: 3 })), s);
  assert.deepEqual(toRun(s, outcomeOf({ text: "no", done: 1, total: 3 })), ["b", "c"]);
  assert.deepEqual(toRun(s, outcomeOf({ text: UNSURE, done: 1, total: 3 })), []);
});

test("only a job of one all-or-nothing script promises that nothing changes", () => {
  assert.match(reviewNote(1, true), /nothing changes/);
  assert.match(reviewNote(1, undefined), /nothing changes/);
  for (const [n, a] of [[2, true], [2, undefined], [1, false]]) assert.match(reviewNote(n, a), /the ones before it stay/);
});
