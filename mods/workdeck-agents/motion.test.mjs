import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// motion.js draws with Herdr's own elements, which Node doesn't have: a stand-in that takes any call.
const el = new Proxy(function () {}, { get: () => () => el, apply: () => el });
globalThis.testEl = () => el;
const code = readFileSync(new URL("./motion.js", import.meta.url), "utf8")
  .replace(/^import .*$/gm, "").replaceAll("export ", "");
const { Motion } = new Function("div", "h_flex", "v_flex", "shifts", `${code}; return { Motion };`)(testEl, testEl, testEl, () => []);
const draw = (m, space, cards) => {
  m.begin(false); m.scene(space); m.column(space, cards);
  cards.forEach((c, i) => m.place(c, el, i));
  const moved = m.fresh.length;
  m.end({ spawn() {} });
  return moved;
};

test("another space's cards are there at once, a new card in the same space moves in", () => {
  const m = new Motion();
  assert.equal(draw(m, "a", ["1", "2"]), 0);
  assert.equal(draw(m, "a", ["1", "2", "3"]), 1);
  assert.equal(draw(m, "b", ["4", "5"]), 0);
  assert.equal(draw(m, "a", ["1", "2", "3"]), 0);
  assert.equal(draw(m, "a", ["1", "2", "3"]), 0);
});
