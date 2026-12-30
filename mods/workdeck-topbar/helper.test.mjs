import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileOf, folderOf, lanes, namesOf, stamp } from "./helper.mjs";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test("only terminal names pass", () => {
  assert.deepEqual(namesOf(["t1", "t1", "../x", "a b", "--state", 3, null, "t2;rm"]), ["t1"]);
  assert.deepEqual(namesOf("t1"), []);
  assert.equal(fileOf("/etc/passwd"), null);
  assert.deepEqual([folderOf("/w/app"), folderOf("app"), folderOf(3)], ["/w/app", undefined, undefined]);
  assert.equal(fileOf("agents", "/d"), "/d/workdeck-agents/context.json");
});
test("one at a time for a file, and the same question once", async () => {
  const lane = lanes(), seen = []; let runs = 0;
  const work = (name) => async () => { runs++; seen.push(`${name}+`); await wait(15); seen.push(`${name}-`); return name; };
  const a = lane("f", "a", work("a")), b = lane("f", "b", work("b")), again = lane("f", "a", work("a"));
  assert.deepEqual(await Promise.all([a, b, again]), ["a", "b", "a"]);
  assert.deepEqual(seen, ["a+", "a-", "b+", "b-"]); assert.equal(runs, 2);
});
test("a job that fails doesn't stop the next", async () => {
  const lane = lanes();
  await assert.rejects(lane("f", "x", async () => { throw new Error("no"); }));
  assert.equal(await lane("f", "y", async () => 1), 1);
});
test("a changed file is noticed", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "helper-")), "a"); fs.writeFileSync(f, "1"); const was = stamp([f]);
  assert.equal(stamp([f]), was); fs.writeFileSync(f, "22"); assert.notEqual(stamp([f]), was);
});
