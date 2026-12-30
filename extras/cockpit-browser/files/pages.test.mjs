import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("./pages.js", import.meta.url), "utf8");
const at = src.indexOf("export function plan("), code = src.slice(at, src.indexOf("\n}\n", at) + 2);
const { plan } = await import("data:text/javascript," + encodeURIComponent(code));
const base = { pages: {}, mapped: {}, panes: ["A"], front: { pane: "A", owner: "app:t1" }, had: new Set(), known: new Set(), want: null, making: 0, missing: new Map(), now: 5000 };
const pg = (...ids) => ids.map((id) => ({ id }));
test("a new tab takes a page nobody shows, else asks for one", () => {
  assert.equal(plan({ ...base, pages: { "app:t1": pg("p1") }, known: new Set(["p1"]) }).map.A, "p1");
  assert.equal(plan(base).open, true);
  assert.equal(plan({ ...base, making: 1 }).open, false);
});
test("while a page is made only the new one is taken", () => {
  const p = plan({ ...base, making: 1, pages: { "app:t1": pg("old", "new") }, known: new Set(["old"]) });
  assert.equal(p.map.A, "new"); assert.deepEqual(p.tabs, []);
});
test("a link's new page gets a tab of its own, once", () => {
  const s = { ...base, mapped: { A: "p1" }, pages: { "app:t1": pg("p1", "p2") }, known: new Set(["p1"]) };
  assert.deepEqual(plan(s).tabs, [{ owner: "app:t1", page: "p2" }]);
  assert.deepEqual(plan({ ...s, known: new Set(["p1", "p2"]) }).tabs, []);
});
test("closing a tab closes its page, after a moment", () => {
  const s = { ...base, panes: ["B"], front: null, mapped: { A: "p1" }, pages: { "app:t1": pg("p1") }, known: new Set(["p1"]) };
  assert.deepEqual(plan({ ...s, missing: new Map([["A", 4500]]) }).closePages, []);
  assert.deepEqual(plan({ ...s, missing: new Map([["A", 1000]]) }).closePages, [{ owner: "app:t1", tab: "p1" }]);
});
test("a page closed from inside closes its tab, and no page is made for it", () => {
  const p = plan({ ...base, mapped: { A: "p1" }, had: new Set(["p1"]), pages: { "app:t1": [] } });
  assert.deepEqual(p.closePanes, ["A"]); assert.equal(p.open, false);
});
test("pages not read from disk yet are waited for", () => assert.equal(plan({ ...base, mapped: { A: "p1" } }).map.A, "p1"));
test("a new tab isn't given a blank page before it told its address", () => {
  const from = src.indexOf("export const mayOpenBlank");
  const may = new Function(`return ${src.slice(src.indexOf("({ seen", from), src.indexOf(";\n", from))}`)();
  assert.equal(may({ seen: 10_000, told: 2000, now: 10_200 }), false); // seen by another tab first
  assert.equal(may({ seen: 10_000, told: 10_150, now: 10_200 }), true); // it told
  assert.equal(may({ seen: 10_000, told: 9800, now: 10_000 }), true); // it told before it was seen
  assert.equal(may({ seen: 10_000, told: 2000, now: 11_000 }), true); // it never tells: a tab from before
});
