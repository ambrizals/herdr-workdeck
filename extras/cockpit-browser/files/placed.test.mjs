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
