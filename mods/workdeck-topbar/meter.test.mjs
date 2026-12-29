import { test } from "node:test";
import assert from "node:assert/strict";
import { pieces, END, MID, GAP } from "./meter.js";
const P = [[30, "b"], [5, "g"], [20, "o"], [45, "x"]];
const total = (l) => l.reduce((s, x) => s + x.width, 0) + GAP * (l.length - 1);
test("fills exactly its width, never with a piece too thin for its place", () => {
  for (let w = 0; w <= 180; w++) {
    const l = pieces(P, w);
    assert.ok(Math.abs(total(l) - Math.max(END, w)) < 0.01, `width ${w}: ${total(l)}`);
    l.forEach((x, i) => assert.ok(x.width >= (i === 0 || i === l.length - 1 ? END : MID) - 0.01, `width ${w}, piece ${i}: ${x.width}`));
  }
});
test("a short bar is one dot in the largest color, a long one has them all", () => {
  assert.deepEqual(pieces(P, 3), [{ color: "x", width: 16 }]);
  assert.deepEqual(pieces(P, 150).map((x) => x.color), ["b", "g", "o", "x"]);
  assert.deepEqual(pieces([[0, "b"]], 50), []);
  assert.deepEqual(pieces([[1, "b"], [99, "x"]], 100).map((x) => x.color), ["x"]);
});
