import test from "node:test"; import assert from "node:assert/strict"; import { fit } from "./side-tabs.js";
const tabs = ["Files", "Git", "PRs", "Issues", "Inbox"].map((title) => ({ id: title, title })), ids = (l) => l.map((x) => x.id).join(" ");
test("all of them when there is room", () => { assert.equal(fit(tabs, 436).hidden.length, 0); });
test("the rest goes into the menu, never the active one", () => {
  const a = fit(tabs, 278); assert.equal(ids(a.shown), "Files Git PRs"); assert.equal(ids(a.hidden), "Issues Inbox");
  const b = fit(tabs, 278, "Inbox"); assert.ok(ids(b.shown).endsWith("Inbox")); assert.ok(!ids(b.hidden).includes("Inbox")); assert.equal(b.shown.length + b.hidden.length, 5);
  assert.equal(ids(fit(tabs, 60, "PRs").shown), "PRs"); assert.equal(fit(tabs, 40).shown.length, 0); });
test("a badge takes room", () => { const w = tabs.map((x) => (x.id === "Inbox" ? { ...x, badge: 3 } : x)); assert.equal(fit(tabs, 375).hidden.length, 0); assert.ok(fit(w, 375).hidden.length > 0); });
