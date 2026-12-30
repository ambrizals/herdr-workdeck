import test from "node:test";
import assert from "node:assert/strict";
import { card, follow, waiting, ago } from "./page.js";
const tab = { id: "t", name: "1" };
test("a card shows the tab's most urgent pane", () => {
  const c = card(tab, [{ pane: "a", tab: "t", terminal: "1", status: "idle", title: "x", program: { name: "Claude" }, cwd: "/w/app" }, { pane: "b", tab: "t", terminal: "2", status: "working", title: "Fix it", program: { name: "OpenCode" }, cwd: "/w/app" }], { since: { 2: { at: 5 } } });
  assert.deepEqual([c.pane, c.kind, c.title, c.line, c.status, c.more, c.at], ["b", "OpenCode", "Fix it", "Working in app", "working", 1, 5]);
});
test("a question asked in plain text counts as needing you", () => {
  const panes = [{ pane: "a", tab: "t", terminal: "1", status: "idle", program: { name: "Kilo" } }], asks = [{ id: "q", pane: "a" }, { id: "z", pane: "other" }];
  assert.deepEqual(waiting(asks, [], panes).map((a) => a.id), ["q"]);
  assert.deepEqual(waiting(asks, ["q"], panes), []);
  assert.equal(card(tab, panes, { asks }).status, "blocked");
});
test("a page of the browser and an empty tab", () => {
  const c = card(tab, [{ pane: "a", tab: "t", terminal: null, mod: "cockpit-browser" }], { pages: { a: { url: "https://app.notion.com/p/1", title: "Task" } } });
  assert.deepEqual([c.kind, c.title, c.line], ["Browser", "Task", "app.notion.com"]);
  const d = card(tab, [{ pane: "a", tab: "t", terminal: null, mod: "cockpit-browser" }], { pages: { a: { url: `http://127.0.0.1:5000/${"a".repeat(32)}/draw?file=drawings/flow.excalidraw`, title: "● flow.excalidraw" } } });
  assert.deepEqual([d.kind, d.title, d.line], ["Drawing", "flow", "Excalidraw"]);
  assert.equal(card(tab, []).pane, null);
});
test("the page stays with its space, and goes when another tab is chosen", () => {
  const at = { spaces: ["s", "r"], space: "s", tab: "t", tabs: ["t", "u"] };
  const page = follow({ space: "s", at: 0 }, at, 10);
  assert.equal(page.tab, "t");
  assert.equal(follow(page, at, 9999), page);
  assert.equal(follow(page, { ...at, tab: "u" }, 10), null);
  assert.equal(follow(page, { ...at, tab: "u", tabs: ["u"] }, 10).tab, "u");
  assert.equal(follow(page, { ...at, space: "r" }, 10), null);
  assert.equal(follow({ space: "s", at: 0 }, { ...at, space: "r" }, 100).tab, undefined);
  assert.equal(follow({ space: "s", at: 0 }, { ...at, space: "r" }, 4000), null);
  assert.equal(follow(page, { ...at, spaces: ["r"] }, 10), null);
});
test("times", () => assert.deepEqual([0, 120000, 7200000, 172800000].map(ago), ["now", "2m", "2h", "2d"]));
test("a title without the program's own name before it", () => {
  assert.equal(card(tab, [{ pane: "a", tab: "t", terminal: "1", title: "Kilo CLI | Add a query", program: { name: "Kilo Code" } }]).title, "Add a query");
  assert.equal(card(tab, [{ pane: "a", tab: "t", terminal: "t3", title: "t3", program: { name: "zsh" } }]).title, "zsh");
});
