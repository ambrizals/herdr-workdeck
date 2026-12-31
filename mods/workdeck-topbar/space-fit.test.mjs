import test from "node:test";
import assert from "node:assert/strict";
import { spaceFit } from "./space-fit.js";

const page = { pad: 10, name: "payments-api", quiet: ["Rename", "Open in separate window"], main: "Open" };
test("a wide bar has the folder and the words", () => {
  const f = spaceFit({ ...page, width: 900 });
  assert.deepEqual([f.icons, f.folder], [false, true]);
});
test("narrower, the folder goes first, then the quiet buttons become icons", () => {
  const steps = [];
  for (let width = 900; width >= 250; width -= 5) { const f = spaceFit({ ...page, width }); const s = `${f.icons}/${f.folder}`; if (steps.at(-1) !== s) steps.push(s); }
  assert.deepEqual(steps.slice(0, 2), ["false/true", "false/false"]);
  assert.equal(steps.at(-1), "true/false");
});
test("the name keeps room, and room for the window's buttons counts", () => {
  assert.ok(spaceFit({ ...page, width: 420 }).name >= page.name.length * 8);
  assert.equal(spaceFit({ ...page, width: 520, pad: 10 }).icons, false);
  assert.equal(spaceFit({ ...page, width: 520, pad: 90 }).icons, true);
});
