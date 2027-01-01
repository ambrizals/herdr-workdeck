import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fresh, room, under } from "./under.js";

const win = { width: 1000, height: 700 }, box = { x: 400, y: 10, width: 20, height: 20 };

test("a menu opens under its button, left edges in line", () => {
  assert.deepEqual(under(box, 200, { win }), { at: { x: 400, y: 34 } });
});

test("near the right edge the right edges are in line", () => {
  assert.deepEqual(under({ ...box, x: 960 }, 200, { win }), { at: { x: 780, y: 34 } });
});

test("it stays inside the window", () => {
  assert.deepEqual(under({ x: 2, y: 10, width: 1200, height: 20 }, 300, { win: { width: 310, height: 700 } }), { at: { x: 8, y: 34 } });
});

test("zoom scales the menu and the gap, not the button", () => {
  assert.deepEqual(under({ ...box, x: 700 }, 200, { win, zoom: 1.5 }), { at: { x: 420, y: 36 } });
});

test("above the button only when the exact height has no room below", () => {
  const low = { ...box, y: 660 };
  assert.deepEqual(under(low, 200, { win, height: 100 }), { at: { x: 400, y: 556 } });
  assert.deepEqual(under(low, 200, { win }), { at: { x: 400, y: 684 } });
  assert.deepEqual(under({ ...box, y: 60 }, 200, { win, height: 680 }), { at: { x: 400, y: 84 } });
});

test("without the window's size it still stands under the button", () => {
  assert.equal(room(), null);
  assert.deepEqual(under(box, 200), { at: { x: 400, y: 34 } });
});

test("no box: at the pointer", () => {
  assert.deepEqual(under(null, 200, { win }), {});
  assert.deepEqual(under({ x: 1, y: 2 }, 200, { win }), {});
  assert.deepEqual(under(box, 0.5, { win }), {});
});

test("only a fresh press counts", () => {
  assert.equal(fresh({ box, at: 1000 }, 1500), box);
  assert.equal(fresh({ box, at: 1000 }, 2000), null);
  assert.equal(fresh({ box: null, at: 1000 }, 1000), null);
  assert.equal(fresh(undefined), null);
});

test("every copy is the same", () => {
  const mine = readFileSync(new URL("./under.js", import.meta.url), "utf8");
  for (const mod of ["workdeck-pane-controls", "workdeck-space-page", "git-panel"]) {
    assert.equal(readFileSync(new URL(`../${mod}/under.js`, import.meta.url), "utf8"), mine, mod);
  }
});
