import test from "node:test";
import assert from "node:assert/strict";
import { newBranch, makeRequest } from "./make-branch.js";

const refs = [{ name: "main" }, { name: "feature/login" }, { name: "origin/report", remote: true }];
const make = (text, sha = "abc1234") => newBranch(text, refs, sha);

test("a new branch is offered for a name that is free and allowed", () => {
  assert.deepEqual(make(" feature/refunds "), { make: true, name: "feature/refunds", ref: "new branch", sha: "abc1234" });
  assert.equal(make("feature").name, "feature"); // part of another name
  for (const text of ["", "  ", "main", "origin/report", "two words", "-x", "a..b"]) assert.equal(make(text), null);
  assert.equal(make("feature/refunds", null), null); // no commit yet
});
test("it is made at the commit that was shown, only while that is still checked out", () => {
  assert.deepEqual(makeRequest(make("x"), { root: "/r", on: null, branch: "main" }),
    { root: "/r", on: null, op: "branch", name: "x", at: "abc1234", go: true, expect: { branch: "main", refs: [["HEAD", "abc1234"]] } });
});
