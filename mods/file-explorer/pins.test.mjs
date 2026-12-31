import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// pins.js without Herdr: the two helpers of ops.js it uses are taken from its text.
const text = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const helpers = text("./ops.js").split("\n").filter((l) => /^export const (under|within) =/.test(l)).join("\n");
const { shownIn, toggled, followed, reordered } = await import(`data:text/javascript,${encodeURIComponent(helpers + "\n" + text("./pins.js").replace(/^import .*$/m, ""))}`);

const at = { root: "/p/shop", on: null, project: "/p/shop" };
const paths = (value, root = "/p/shop", on = null) => shownIn(value, root, on).map((p) => p.path);

test("pins and unpins, the newest last", () => {
  let v = toggled(null, { ...at, path: "src", dir: true });
  v = toggled(v, { ...at, path: "src/a.js" });
  assert.deepEqual(shownIn(v, "/p/shop", null), [{ path: "src", dir: true }, { path: "src/a.js", dir: false }]);
  assert.deepEqual(paths(toggled(v, { ...at, path: "src" })), ["src/a.js"]);
});
test("a project's pins show in it and in its folders, not in others, above it or on another machine", () => {
  const v = toggled(toggled([], { ...at, path: "src/a.js" }), { ...at, path: "README.md" });
  assert.deepEqual(paths(v, "/p/shop/src"), ["a.js"]);
  assert.deepEqual(paths(v, "/p"), []);
  assert.deepEqual(paths(v, "/p/shop-two"), []);
  assert.deepEqual(paths(v, "/p/shop", "server"), []);
  assert.deepEqual(paths(v, null), []);
});
test("a renamed folder takes the pins in it along", () => {
  const v = [{ path: "/p/shop/src", dir: true }, { path: "/p/shop/src/a.js" }, { path: "/p/shop/src2" }];
  assert.deepEqual(followed(v, null, "/p/shop/src", "/p/shop/lib").map((p) => p.path), ["/p/shop/lib", "/p/shop/lib/a.js", "/p/shop/src2"]);
});
test("dragging one onto another gives it that place", () => {
  const v = ["a", "b", "c"].map((x) => ({ path: `/p/${x}` })), order = (x, y) => reordered(v, null, `/p/${x}`, `/p/${y}`).map((p) => p.path.at(-1)).join("");
  assert.deepEqual([order("a", "c"), order("c", "a"), order("a", "b"), order("a", "x")], ["bca", "cab", "bac", "abc"]);
});
