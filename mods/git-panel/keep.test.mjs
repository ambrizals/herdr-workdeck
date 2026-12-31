import test from "node:test";
import assert from "node:assert/strict";
import { keep, bringBack } from "./keep.js";

const panel = (context, more) => ({ context, root: `/${context}`, commits: [context], remoteKey: context, details: new Map([["a", { loading: false }], ["b", { loading: true }]]), ...more });

test("a repository comes back as it was, without what was still being read", () => {
  const kept = new Map(), p = panel("one");
  keep(kept, p);
  Object.assign(p, { root: null, commits: [], remoteKey: "two", details: new Map() });
  assert.equal(bringBack(kept, p, "two"), false);
  assert.equal(p.root, null);
  assert.equal(bringBack(kept, p, "one"), true);
  assert.deepEqual([p.root, p.commits, p.remoteKey, [...p.details.keys()]], ["/one", ["one"], "one", ["a"]]);
});
test("nothing is kept of a folder without a repository or with an error, and only the last eight", () => {
  const kept = new Map();
  keep(kept, panel("none", { root: null }));
  keep(kept, panel("bad", { error: "x" }));
  assert.equal(kept.size, 0);
  for (let i = 0; i < 10; i++) keep(kept, panel(`r${i}`));
  assert.deepEqual([kept.size, kept.has("r1"), kept.has("r2")], [8, false, true]);
});
