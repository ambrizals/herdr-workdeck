import { test } from "node:test";
import assert from "node:assert/strict";
import { remember, recentOf, tilde, loudest } from "./recent.js";
test("closed workspaces are offered, open ones and home aren't", () => {
  let s = remember({}, [{ id: "a", name: "A", folder: "/h/a/" }, { id: "b", name: "", folder: "/h/b" }, { id: "h", name: "~", folder: "/h" }], "/h", 1);
  assert.deepEqual(Object.values(s).map((x) => [x.folder, x.name]), [["/h/a", "A"], ["/h/b", "b"]]);
  assert.equal(remember(s, [{ id: "a", name: "A", folder: "/h/a" }], "/h", 2), s); // nothing new, nothing written
  s = remember(s, [{ id: "c", name: "A again", folder: "/h/a" }], "/h", 9);
  assert.deepEqual(recentOf(s, ["/h/b"]).map((x) => x.name), ["A again"]); // one row a folder
  assert.deepEqual(recentOf(s, ["/h/a", "/h/b/"]), []);
});
test("paths and the status that matters most", () => {
  assert.equal(tilde("/h/a", "/h"), "~/a"); assert.equal(tilde("/hx/a", "/h"), "/hx/a");
  assert.equal(loudest(["idle", "working", "blocked"]), "blocked"); assert.equal(loudest(["idle", null]), null);
});

test("temporary folders are not kept, and old ones go", () => {
  const saved = { a: { folder: "/private/tmp/x/one", name: "one", at: 1 }, b: { folder: "/work/two", name: "two", at: 2 } };
  assert.deepEqual(Object.keys(remember(saved, [{ id: "c", folder: "/tmp/three", name: "three" }], "/home", 5)), ["b"]);
});
