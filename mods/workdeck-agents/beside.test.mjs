import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
// The module needs Herdr; only its arithmetic is taken from it.
const src = fs.readFileSync(new URL("./beside.js", import.meta.url), "utf8");
const placeIn = new Function(`const EDGE = 4;${src.slice(src.indexOf("export function placeIn"), src.indexOf("const sidebar")).replace("export ", "")}return placeIn;`)();
test("a menu stays inside the sidebar", () => {
  assert.deepEqual(placeIn(251, 228, { x: 200, y: 90.4 }), { x: 19, y: 90 });
  assert.deepEqual(placeIn(251, 228, { x: 0, y: 5 }), { x: 4, y: 5 });
  assert.equal(placeIn(251, 250, { x: 9, y: 9 }), null);
  assert.equal(placeIn(251, 228, undefined), null);
  assert.equal(placeIn(0, 228, { x: 1, y: 1 }), null);
});
