import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const src = fs.readFileSync(new URL("./tab.js", import.meta.url), "utf8"), from = src.indexOf("let slack = 1"), to = src.indexOf("const measured = new Map");
const text = src.slice(from), placed = new Function(text.slice(0, text.indexOf("\n}") + 2).replace("export ", "") + "return placed;")();
const view = { width: 1440, height: 900 }, e = { left: 260, right: 9, top: 51, bottom: 37 };
test("a pane is found with the panel shut, and open when it is drawn narrower than its size", () => {
  assert.deepEqual(placed(view, { width: 1170, height: 732 }, { ...e, bottom: 87 }, true), [261, 81]);
  const open = { ...e, right: 9 + 446, bottom: 87 };
  assert.deepEqual(placed(view, { width: 803, height: 732 }, open, true), [261, 81]);
  assert.equal(placed(view, { width: 803, height: 732 }, open, false), null);
  assert.equal(placed(view, { width: 1300, height: 732 }, open, true), null);
});
test("a panel dragged past its limits counts as wide as it is drawn", () => {
  const at = src.indexOf("const px = "), end = src.indexOf("const measured = new Map");
  const edges = new Function(src.slice(at, end).replace("export ", "") + "return edges;")();
  const root = (left, right, more) => ({ type: "row", children: [{ id: "sidebar", size: { px: left }, min: 300, max: 480 }, { id: "main", content: { tab: "active" } }, { id: "panel", size: { px: right }, min: 260, max: 700, ...more }] });
  const sides = (...a) => { const e = edges(root(...a)); return [e.left, e.right]; };
  assert.deepEqual(sides(200, 400), [300, 400]);
  assert.deepEqual(sides(700, 900), [480, 700]);
  assert.deepEqual(sides(350, 100), [350, 260]);
  assert.deepEqual(sides(350, 400, { hidden: true }), [350, 0]);
  assert.equal(edges({ type: "row", children: [{ content: { mod: "x" } }, { content: { tab: "active" } }] }).left, 0); // no size, no limits
});
test("a second change of size soon after the first is a drag", () => {
  const line = src.split("\n").find((l) => l.startsWith("export const dragging")), dragging = new Function(line.replace("export const dragging =", "return"))();
  const was = { width: 800, height: 700, at: 1000 };
  assert.equal(dragging(undefined, was, 1000), false); // a tab that comes in front
  assert.equal(dragging(was, { width: 790, height: 700 }, 1040), true);
  assert.equal(dragging(was, { width: 400, height: 700 }, 3000), false); // the sidebar opened: a jump
  assert.equal(dragging(was, { width: 800, height: 700 }, 1040), false);
});
