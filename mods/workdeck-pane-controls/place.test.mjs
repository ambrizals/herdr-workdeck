import { test } from "node:test";
import assert from "node:assert/strict";
import { riseOf, loneRise } from "./place.js";
const strip = (x, width, bottom) => ({ x, width, bottom });
test("panes side by side both reach the top", () => {
  const a = strip(0, 400, 782), b = strip(410, 400, 782);
  assert.equal(riseOf(a, [b], 51), 730);
  assert.equal(riseOf(b, [a], 51), 730);
});
test("a pane under another starts below it", () => {
  const up = strip(0, 800, 400), down = strip(0, 800, 782);
  assert.equal(riseOf(up, [down], 51), 348);
  assert.equal(riseOf(down, [up], 51), 782 - 409 - 1);
});
test("left full height, right stacked", () => {
  const l = strip(0, 400, 782), ru = strip(410, 400, 400), rd = strip(410, 400, 782);
  assert.equal(riseOf(l, [ru, rd], 51), 730);
  assert.equal(riseOf(rd, [l, ru], 51), 372);
});
test("unknown until every strip is measured", () => {
  assert.equal(riseOf(null, [], 51), null);
  assert.equal(riseOf(strip(0, 1, 9), [undefined], 51), null);
  assert.equal(loneRise(820, 51, 37), 730);
});
