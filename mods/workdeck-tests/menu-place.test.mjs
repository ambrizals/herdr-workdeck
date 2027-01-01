import test from "node:test";
import assert from "node:assert/strict";
import { spot, underBar, underBox } from "./menu-place.js";

const origin = { x: 300, y: 50 }, size = { width: 1000, height: 600 };

test("under a control, in the tab's own px", () => {
  assert.deepEqual(underBox({ x: 400, y: 150, width: 120, height: 28 }, origin), { x: 100, y: 130, right: 220, above: 98 });
  assert.deepEqual(underBox({ x: 450, y: 200, width: 150, height: 30 }, origin, 1.5), { x: 100, y: 122, right: 200, above: 98 });
});

test("no bounds or no origin: not known", () => {
  assert.equal(underBox(null, origin), null);
  assert.equal(underBox({ x: 1, y: 2, width: 3, height: 4 }, undefined), null);
  assert.equal(underBox({ x: 1, y: 2 }, origin), null);
});

test("under a button of the top bar", () => {
  assert.deepEqual(underBar(900, 80, origin), { x: 600, y: 1, right: 680, flush: true });
  assert.deepEqual(spot(underBar(900, 80, origin), 320, 100, size), { left: 600, top: 1 });
  assert.equal(underBar(NaN, 80, origin), null);
  assert.equal(underBar(900, 80, null), null);
});

test("left edges in line when it fits", () => {
  assert.deepEqual(spot({ x: 100, y: 132, right: 220, above: 96 }, 220, 100, size), { left: 100, top: 132 });
});

test("right edges in line near the right edge", () => {
  assert.deepEqual(spot({ x: 900, y: 132, right: 980, above: 96 }, 220, 100, size), { left: 760, top: 132 });
});

test("above the control when there is room only there", () => {
  assert.deepEqual(spot({ x: 100, y: 560, right: 220, above: 524 }, 220, 100, size), { left: 100, top: 424 });
});

test("a point without a control is kept inside the tab, as before", () => {
  assert.deepEqual(spot({ x: 990, y: 590 }, 220, 100, size), { left: 772, top: 494 });
  assert.deepEqual(spot(null, 320, 100, size), { left: 672, top: 6 });
  assert.deepEqual(spot({ x: 6, y: 4 }, 180, 100, size), { left: 6, top: 6 });
});
