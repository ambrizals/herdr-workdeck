import { test } from "node:test";
import assert from "node:assert/strict";
import { attention, bars, featureRows, numbers } from "./overview-model.js";

const c = (id, status, extra = {}) => ({ id, title: `T ${id}`, type: "api", file: "a", feature: "A", confirmation: "matches", last: status ? { status, when: "2026-01-02T10:00:00Z", cause: null, message: null, failed_checks: [] } : null, ...extra });

test("the numbers count only what is known", () => {
  const cases = [c("1", "passed"), c("2", "failed"), c("3", "blocked"), c("4", "error"), c("5", null, { type: "ui", confirmation: "unconfirmed" }), c("6", "passed", { confirmation: "changed" })];
  assert.deepEqual(numbers(cases), { total: 6, api: 5, ui: 1, passed: 2, failed: 1, blocked: 1, error: 1, update: 1, unconfirmed: 1 });
  assert.equal(numbers(cases, { 2: "running" }).failed, 0);
});

test("a feature says the worst thing in it", () => {
  const rows = featureRows([{ feature: "A", file: "a" }, { feature: "B", file: "b" }, { feature: "C", file: "c" }],
    [c("1", "failed"), c("2", "blocked"), c("3", "passed", { file: "b" }), c("4", null, { file: "c" })]);
  assert.deepEqual(rows.map((r) => [r.words, r.tone, r.last !== null]), [["1 failed, 1 blocked", "failed", true], ["All passed", "passed", true], ["1 not run", "none", false]]);
});

test("attention: failed first, blocked under its cause, then changed and never run", () => {
  const failed = c("1", "failed");
  failed.last.failed_checks = [{ name: "status", expected: "201", actual: "500" }];
  const under = (id) => { const x = c(id, "blocked"); x.last.cause = "1"; return x; };
  const items = attention([c("9", null), under("2"), under("3"), failed, c("4", "passed", { confirmation: "changed" }), c("5", "passed", { confirmation: "unconfirmed" }), c("8", null)]);
  assert.deepEqual(items.map((i) => [i.mark, i.id]), [["failed", "1"], ["blocked", "1"], ["update", "4"], ["none", "9"]]);
  assert.equal(items[0].text, "status: expected 201, got 500");
  assert.equal(items[1].text, "Blocks 2 cases: 2, 3");
  assert.equal(items[3].text, "2 cases in A have never been run");
});

test("bars: oldest first, at most 12, sized by the biggest run", () => {
  const run = (i, passed, failed = 0) => ({ file: `f${i}`, counts: { passed, failed, blocked: 0, error: 0 } });
  const out = bars([run(0, 8, 2), ...Array.from({ length: 20 }, (_, i) => run(i + 1, 5))]);
  assert.equal(out.length, 12);
  assert.equal(out.at(-1).file, "f0");
  assert.deepEqual([out.at(-1).passed, out.at(-1).bad, out[0].passed], [0.8, 0.2, 0.5]);
  assert.deepEqual(bars(null), []);
});
