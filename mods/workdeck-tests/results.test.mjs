import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { defaultDataDir, fileNameFor, gitFacts, latest, readRun, writeResult } from "./results.mjs";

// Every temporary folder of this file goes into one scratch folder, removed when the file is done.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
const dir = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-results-")));

test("the default folder is data/workdeck-tests/<project> in the folder above mods; TESTS_DATA overrides it", () => {
  assert.equal(defaultDataDir("/h/herdr-app/mods/workdeck-tests", "/work/shop", {}), "/h/herdr-app/data/workdeck-tests/shop");
  assert.equal(defaultDataDir("/h/herdr-app/mods/workdeck-tests", "/work/shop/", {}), "/h/herdr-app/data/workdeck-tests/shop");
  assert.equal(defaultDataDir("/h/x", "/work/shop", { TESTS_DATA: "/elsewhere" }), "/elsewhere");
});

test("file names sort by time and carry the environment", () => {
  const a = fileNameFor(new Date("2026-12-31T10:00:00.000Z"), "local");
  const b = fileNameFor(new Date("2026-12-31T10:00:01.000Z"), "local");
  assert.match(a, /^2026-12-31T10-00-00-000Z_local_[0-9a-f]{4}\.json$/);
  assert.ok(a < b);
});

test("writeResult writes a private file; latest and readRun find it by name, part of the name or path", () => {
  const d = path.join(dir(), "deep", "folder");
  const f1 = writeResult(d, { cases: [{ id: "A" }] }, new Date("2026-01-01T00:00:00Z"), "local");
  const f2 = writeResult(d, { cases: [{ id: "B" }] }, new Date("2026-01-02T00:00:00Z"), "local");
  assert.equal(fs.statSync(f1).mode & 0o777, 0o600);
  assert.equal(latest(d), f2);
  assert.equal(latest(path.join(d, "none")), null);
  assert.deepEqual(readRun(d, f1).result, { cases: [{ id: "A" }] });
  assert.deepEqual(readRun(d, path.basename(f2)).result, { cases: [{ id: "B" }] });
  assert.deepEqual(readRun(d, "2026-01-01").result, { cases: [{ id: "A" }] });
  assert.match(String(readRun(d, "2026-01-01").file), /2026-01-01/);
});

test("readRun refuses a missing run, an ambiguous part and a file that is not a result", () => {
  const d = dir();
  writeResult(d, {}, new Date("2026-01-01T00:00:00Z"), "local");
  writeResult(d, {}, new Date("2026-01-01T00:00:01Z"), "local");
  assert.throws(() => readRun(d, "2026-01-01"), /matches 2 runs/);
  assert.throws(() => readRun(d, "nothing-like-this"), /no earlier run "nothing-like-this"/);
  fs.writeFileSync(path.join(d, "broken.json"), "{ not json");
  assert.throws(() => readRun(d, "broken"), /broken\.json is not a readable result/);
});

test("gitFacts: a folder that is not a repository gives nulls, a repository gives its commit and the count of changes", () => {
  const plain = dir();
  assert.deepEqual(gitFacts(plain), { commit: null, branch: null, uncommitted: null });
  const repo = dir();
  const git = (...a) => execFileSync("git", a, { cwd: repo, stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git("-c", "user.email=t@example.test", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "first");
  fs.writeFileSync(path.join(repo, "a.txt"), "x");
  fs.writeFileSync(path.join(repo, "b.txt"), "y");
  const facts = gitFacts(repo);
  assert.match(facts.commit, /^[0-9a-f]{40}$/);
  assert.equal(facts.branch, "main");
  assert.equal(facts.uncommitted, 2);
});
