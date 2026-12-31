import test from "node:test";
import assert from "node:assert/strict";
import { barAway, hasDesign } from "./design-full.js";

test("the top bar steps aside only for a FigCraft page in the main window", () => {
  const on = { design: { name: "Login" }, pane: "p1", shown: ["p1"] };
  assert.equal(barAway(on), true);
  assert.equal(barAway({ ...on, design: null }), false);
  assert.equal(barAway({ ...on, shown: ["p2"] }), false); // another tab came in front
  assert.equal(barAway({ ...on, shown: ["p1", "p2"] }), false); // split
  assert.equal(barAway({ ...on, shown: [] }), false);
  for (const more of [{ page: { space: "s" } }, { only: "s" }, { buttons: true }, { sidebarHidden: true }]) assert.equal(barAway({ ...on, ...more }), false);
});
test("a design is known before its page has loaded", () => {
  const isDesign = (p) => p.url.includes("/edit?"), of = (x) => hasDesign({ now: 100_000, isDesign, ...x });
  assert.equal(of({ page: { url: "http://x/edit?a" } }), true);
  assert.equal(of({ page: { url: "https://google.com" }, last: "http://x/edit?a", opened: 99_000 }), false); // what it shows now counts
  assert.equal(of({ last: "http://x/edit?a" }), true);
  assert.equal(of({ last: "https://google.com", opened: 99_000 }), false);
  assert.equal(of({ opened: 99_000 }), true);
  assert.equal(of({ opened: 70_000 }), false); // it never came
  assert.equal(of({}), false);
});
