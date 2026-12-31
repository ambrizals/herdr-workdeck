import { test } from "node:test";
import assert from "node:assert/strict";
import { AWAY, FEW, GAP, H, MENU, REST, UP, barWidth, closed, fit, folds, inside, legend, menuHeight, menuRows, modelName, percent, place, popupData, popupHeight, popupWidth, reading, sign, step, tone, tooltip, took } from "./usage-logic.js";

const agent = (more = {}) => ({ agent: "claude", used: 128_000, max: 200_000, cost: 2.41, model: "claude-opus-5-6", kinds: { read: 61_000, write: 24_000, run: 30_000 }, ...more });
const sub = (i, more = {}) => ({ id: `a${i}`, title: `Task ${i}`, state: "completed", running: false, used: 20_000, max: 200_000, cost: 0.1, ms: 31_000, model: "claude-haiku-4-5", ...more });
const subs = (list, more = {}) => ({ total: list.length, running: list.filter((x) => x.running).length, used: 40_000, cost: 0.2, session: "s", list, ...more });

test("one color: accent, amber from 70, red from 90", () => {
  assert.deepEqual([0, 69, 70, 89, 90, 100].map(tone), ["accent", "accent", "working", "working", "blocked", "blocked"]);
  assert.equal(percent(300, 200), 100);
  assert.equal(percent(10, 0), null);
});
test("at rest: percent and left only with a known limit, cost only with a known price", () => {
  const r = reading(agent());
  assert.deepEqual([r.kind, r.pct, r.left, r.cost, r.model], ["bar", 64, "72k left", "≈$2.41", "Opus 5.6"]);
  const unknown = reading(agent({ max: null, cost: 0, agent: "opencode" }));
  assert.deepEqual([unknown.kind, unknown.pct, unknown.left, unknown.cost, unknown.tokens], ["tokens", null, null, null, "128k"]);
  assert.equal(reading(agent({ used: 0, cost: 0 })).kind, "new");
  assert.equal(reading(agent({ agent: "kilo" })).cost, "$2.41");
});
test("the sign counts those running, else those done, and is not there without subagents", () => {
  assert.equal(sign({ total: 5, running: 2 }).text, "2 running");
  assert.equal(sign({ total: 5, running: 0 }).text, "5 done");
  assert.equal(sign({ total: 0, running: 0 }), null);
  assert.equal(sign(undefined), null);
});
test("narrow: the model goes first, then left, then the cost, then the bar gets short", () => {
  const r = reading(agent()), s = sign({ total: 2, running: 2 });
  const seen = [];
  for (let room = 600; room >= 100; room -= 2) {
    const f = fit({ r, s, room });
    const key = `${f.model ? "m" : ""}${f.left ? "l" : ""}${f.cost ? "c" : ""}${f.signShort ? "s" : ""}`;
    if (seen.at(-1) !== key) seen.push(key);
    if (!f.signShort) assert.ok(barWidth(r, s, f) <= room, `room ${room}`);
  }
  assert.deepEqual(seen, ["mlc", "lc", "c", "", "s"]);
  assert.equal(fit({ r, s, room: 2000, pane: true }).bar, 90);
  assert.equal(fit({ r, s, room: 2000, bar: 500 }).signShort, true);
});
test("the tooltip keeps what is in the context, the price and the click", () => {
  const text = tooltip(agent());
  for (const part of ["Context: 128k of the 200k Opus 5.6 allows", "Reading files and searches: 61k", "≈$2.41", "subscription", "Click for agent usage"]) assert.ok(text.includes(part), part);
  assert.ok(!tooltip(agent(), { click: false }).includes("Click for"));
  assert.ok(tooltip(agent({ cost: 0 })).includes("No price known"));
  assert.ok(tooltip(agent({ used: 190_000 })).includes("Nearly full"));
  assert.deepEqual(legend(agent()).map((x) => x.text), ["Reads 61k", "Edits 24k", "Commands 30k", "Chat 13k"]);
  assert.deepEqual(legend({ used: 1 }), []);
});
test("model and time words", () => {
  assert.deepEqual(["claude-sonnet-5-6", "claude-haiku-4-5-20251001", "claude-3-5-sonnet-latest", "openai/local-coder", ""].map(modelName), ["Sonnet 5.6", "Haiku 4.5", "Sonnet 3.5", "local-coder", ""]);
  assert.deepEqual([31_000, 102_000, 3_900_000].map(took), ["31s", "1m 42s", "1h 05m"]);
});
test("popup: running first, five rows, then see all; an unknown price is a dash and the total gets a plus", () => {
  const list = [sub(1), sub(2, { running: true, state: "running" }), sub(3, { cost: 0 }), sub(4, { state: "failed" }), sub(5), sub(6, { max: null }), sub(7)];
  const d = popupData(agent({ subs: subs(list) }));
  assert.equal(d.rows.length, FEW);
  assert.equal(d.rows[0].title, "Task 2");
  assert.equal(d.rows[2].cost, "—");
  assert.equal(d.cost, "$0.20+");
  assert.equal(d.more, "2 more: see all 7…");
  assert.equal(d.status, "1 running");
  const all = popupData(agent({ subs: subs(list) }), { all: true });
  assert.equal(all.rows.length, 7);
  assert.equal(all.more, "");
  assert.equal(all.rows.find((x) => x.title === "Task 6").context, "—");
  assert.equal(popupData(agent({ subs: subs(list, { total: 12 }) }), { all: true }).more, "Reading 5 more…");
});
test("popup: none without subagents", () => {
  assert.equal(popupData(agent()), null);
  assert.equal(popupData(agent({ subs: subs([]) })), null);
});
test("the popup is under the bar, inside the window, and its list scrolls when the window is low", () => {
  const box = { x: 700, y: 7, width: 400, height: 28 };
  assert.deepEqual(place(box, 578, 1440), { x: 700, y: 35 });
  assert.deepEqual(place(box, 578, 1000), { x: 414, y: 35 });
  assert.deepEqual(place({ ...box, x: 2 }, 578, 1000), { x: 8, y: 35 });
  assert.equal(popupWidth(400), 384);
  assert.equal(GAP, 4);
  assert.ok(inside(box, { x: 700, y: 35 }) && !inside(box, { x: 700, y: 36 }) && !inside(null, { x: 0, y: 0 }));
  const d = { rows: Array(12).fill({}), more: "" };
  assert.equal(popupHeight(d).list, 12 * H.row);
  assert.ok(popupHeight(d, 300).card <= 300);
});

// The opening and closing: run the events and fire a timer by hand.
function run(...events) {
  let s = closed(), out = [];
  for (const e of events) [s, out] = step(s, typeof e === "function" ? e(s) : e);
  return { s, out };
}
const fire = (type) => (s) => ({ type, n: s.n });
const enter = (where = "bar") => ({ type: "enter", where }), leave = (where = "bar") => ({ type: "leave", where });
test("opens after the pointer rests, not when it only passes over", () => {
  assert.deepEqual(run(enter()).out, [{ timer: "rest", ms: REST, n: 1 }]);
  assert.equal(run(enter(), fire("rest")).s.phase, "open");
  const passed = run(enter(), leave());
  assert.equal(passed.s.phase, "closed");
  assert.equal(step(passed.s, { type: "rest", n: 1 })[0].phase, "closed");
});
test("stays over the bar or the popup, closes a little after leaving, then goes", () => {
  const across = run(enter(), fire("rest"), enter("popup"), leave("bar"));
  assert.equal(across.s.phase, "open");
  assert.deepEqual(across.out, []);
  const left = run(enter(), fire("rest"), leave());
  assert.deepEqual(left.out, [{ timer: "away", ms: AWAY, n: left.s.n }]);
  const closing = run(enter(), fire("rest"), leave(), fire("away"));
  assert.equal(closing.s.phase, "closing");
  assert.deepEqual(closing.out, [{ do: "hide" }, { timer: "rolled", ms: UP, n: closing.s.n }]);
  assert.deepEqual(run(enter(), fire("rest"), leave(), fire("away"), fire("rolled")).out, [{ do: "remove" }]);
});
test("coming back while it rolls up opens it again", () => {
  const back = run(enter(), fire("rest"), leave(), fire("away"), enter("popup"));
  assert.equal(back.s.phase, "open");
  assert.deepEqual(back.out, [{ do: "show" }]);
  assert.equal(step(back.s, { type: "rolled", n: back.s.n - 1 })[0].phase, "open");
});
test("a click pins it: leaving does not close it, dismiss and a second click do", () => {
  const pinned = run({ type: "pin" }, enter(), leave());
  assert.equal(pinned.s.phase, "open");
  assert.ok(pinned.s.pinned);
  assert.deepEqual(pinned.out, []);
  assert.equal(run({ type: "pin" }, { type: "dismiss" }).s.phase, "closing");
  assert.equal(run({ type: "pin" }, { type: "pin" }).s.phase, "closing");
});
test("another tab, or the terminal gone, closes it at once", () => {
  const gone = run(enter(), fire("rest"), { type: "drop" });
  assert.equal(gone.s.phase, "closed");
  assert.deepEqual(gone.out, [{ do: "remove" }]);
});

test("only a split of plain terminals folds the top bar", () => {
  const terminal = { terminal: "t1" }, at = { header: true, panes: [terminal, terminal] };
  assert.equal(folds(at), true);
  assert.equal(folds({ ...at, panes: [terminal] }), false);
  assert.equal(folds({ ...at, panes: [terminal, { mod: "file-explorer" }] }), false);
  assert.equal(folds({ ...at, panes: [terminal, { terminal: "t2", zoomed: true }] }), false);
  for (const off of [{ header: false }, { spacePage: true }, { buttons: true }, { sidebar: false }]) assert.equal(folds({ ...at, ...off }), false);
});
test("the split window's menu has the window's tools", () => {
  assert.deepEqual(menuRows().map((x) => x.id), ["right", "down", "zoom", "close"]);
  assert.deepEqual(menuRows({ canMove: true, zoomed: true }).map((x) => x.label), ["Move to another workspace", "Split right", "Split down", "Restore window", "Close window"]);
  assert.equal(menuHeight(menuRows()), 2 + 2 * MENU.pad + 4 * MENU.row);
});
