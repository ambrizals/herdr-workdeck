import test from "node:test";
import assert from "node:assert/strict";
import { seed, layoutOf, keysOf } from "./own.mjs";
test("a space's own window starts on that space, quiet, without the main window's pages", () => {
  const s = seed({ layout: "herdbook", "cockpit.web.pages": { a: 1 }, "space.colors": { x: "ansi2" } }, { zoom: 1.2, sounds: { enabled: true, volume: 3 } }, "sp1");
  assert.equal(s.view.active, "sp1");
  assert.deepEqual(s.only, { space: "sp1" });
  assert.deepEqual(s.settings, { zoom: 1.2, sounds: { enabled: false, volume: 3 } });
  assert.deepEqual(s.shared["space.colors"], { x: "ansi2" });
  assert.equal("cockpit.web.pages" in s.shared, false);
});

test("its layout keeps the card, the tabs and the balance; the main one isn't changed", () => {
  const b = (id) => ({ id, type: "block" }), main = { id: "root", children: [
    { id: "sidebar", size: { px: 251 }, children: [b("brand"), { id: "sidebar-lists", children: [b("balance"), b("spaces"), b("agents")] }, b("yt-music"), b("sidebar-footer")] },
    { id: "work", children: [b("tabs"), { id: "work-body", children: [b("main"), { id: "panel", children: [] }] }, b("status")] }] };
  const was = JSON.stringify(main), l = layoutOf(main), ids = (n) => n.children.map((c) => c.id);
  assert.deepEqual(ids(l.children[0]), ["brand", "sidebar-lists"]);
  assert.deepEqual(ids(l.children[0].children[1]), ["spaces", "agents", "balance"]);
  assert.deepEqual(ids(l.children[1]), ["tabs", "work-body"]);
  assert.equal(l.children[1].children[1].children[1].hidden, true);
  assert.equal(JSON.stringify(main), was);
  assert.equal(layoutOf({ id: "root", children: [] }), null);
  assert.deepEqual(keysOf({ "layout:x": { a: "b" } }, "x")["layout:x"], { a: "b", "ctrl-cmd-s": "workdeck-spaces.main" });
});
