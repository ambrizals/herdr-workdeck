import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as F from "./facts.js";

test("a real repository: branch, changes, tag and branches", (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "facts-"))), env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...a) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...a], { cwd: dir, env, encoding: "utf8" });
  const read = (...dirs) => F.parseGit(execFileSync("sh", ["-c", F.GIT, "facts", ...dirs], { env, encoding: "utf8" }));
  git("init", "-qb", "main");
  assert.deepEqual([read(dir).branch, read(dir).tag, read(dir).oid], ["main", null, null]); // no commit yet
  writeFileSync(join(dir, "a"), "1"); git("add", "a"); git("commit", "-qm", "one"); git("tag", "v1");
  assert.equal(read("", "/", dir).top, dir);
  assert.equal(read(dir).tag.since, 0);
  git("switch", "-qc", "feature/x"); writeFileSync(join(dir, "a"), "2"); git("commit", "-qam", "two"); writeFileSync(join(dir, "b c"), "");
  const g = read(dir);
  assert.deepEqual([g.branch, g.changes, g.tag.name, g.tag.since], ["feature/x", 1, "v1", 1]);
  const refs = F.parseRefs(git(...F.REFS));
  assert.deepEqual(refs.local.map((r) => [r.name, r.current]), [["feature/x", true], ["main", false]]);
  git(...F.switchArgs({ make: "new" })); git(...F.switchArgs(refs.local[1]));
  assert.equal(read(dir).branch, "main");
  assert.throws(() => execFileSync("sh", ["-c", F.GIT, "facts", "/"], { env, stdio: "pipe" }));
});
test("what the branch and the tag say", () => {
  const now = 100 * 86400000;
  assert.equal(F.branchLine({ changes: 2, ahead: 1, behind: 0 }), "2 changes · 1 to push");
  assert.equal(F.branchLine({ changes: 0, ahead: 0, behind: 0 }), "Nothing to commit");
  assert.equal(F.tagLine({ date: now - 86400000, since: 6 }, now), "1 day ago · 6 commits since");
  assert.equal(F.tagLine({ date: now, since: 0 }, now), "just now · This commit");
  assert.equal(F.tagLine({ date: now - 3 * 3600000 }, now), "3h ago");
});
test("only GitHub has a web page here", () => {
  for (const url of ["git@github.com:acme/api.git", "https://github.com/acme/api", "ssh://git@ssh.github.com:443/acme/api.git"]) assert.equal(F.webOf(url), "https://github.com/acme/api");
  for (const url of ["", "https://gitlab.com/acme/api", "https://github.com.evil.org/a/b"]) assert.equal(F.webOf(url), null);
});
test("the run that speaks for the newest commit", () => {
  const ok = { headSha: "b", status: "completed", conclusion: "success", workflowName: "Lint" }, bad = { ...ok, conclusion: "failure", workflowName: "Tests", updatedAt: "2026-01-01T00:00:00Z" };
  assert.equal(F.lastRun([]), null);
  assert.equal(F.lastRun([ok, bad]), bad);
  assert.equal(F.lastRun([ok, { ...bad, headSha: "a" }]), ok);
  const now = Date.parse("2026-01-01T00:04:00Z");
  assert.deepEqual(F.runLines(bad, [bad, ok, ok], now), { kind: "bad", title: "Tests failed", line: "1 of 3 jobs · 4m ago" });
  const run = { status: "in_progress", workflowName: "Tests", startedAt: "2026-01-01T00:02:28Z" };
  assert.equal(F.runLines(run, [{ status: "in_progress", steps: [{ status: "completed" }, { status: "in_progress" }] }], now).line, "Step 2 of 2 · 1m 32s");
});
test("branches of a remote that are here already aren't listed twice, nor is its HEAD", () => {
  const l = (...f) => f.join("\x1f"), r = F.parseRefs([l("*", "refs/heads/main", "refs/remotes/origin/main", "ahead 1, behind 3", 1, "A", ""), l(" ", "refs/remotes/origin/main", "", "", 1, "A", ""), l(" ", "refs/remotes/origin/HEAD", "", "", 1, "A", "refs/remotes/origin/main"), l(" ", "refs/remotes/origin/fix/a", "", "", 1, "B", "")].join("\n"));
  assert.deepEqual(r.remote.map((x) => x.name), ["origin/fix/a"]);
  assert.equal(F.trackLine(r.local[0].track), "1 to push · 3 to pull");
  assert.deepEqual(F.switchArgs(r.remote[0]), ["switch", "--track", "origin/fix/a"]);
});
test("agents at work in the folder", () => {
  const p = (cwd, status, agent = true) => ({ cwd, status, program: { agent } });
  assert.equal(F.busyIn("/a/b", [p("/a/b", "working"), p("/a/b/c", "blocked"), p("/a/bc", "working"), p("/a/b", "idle"), p("/a/b", "working", false)]), 2);
});
test("the menu lines up with its button", () => {
  const edges = { x: 320, y: 114.5, width: 360.4, height: 50 };
  assert.deepEqual(F.under(edges), { width: 360, at: { x: 320, y: 169 } });
  assert.deepEqual(F.under({ ...edges, width: 720 }, 2), { width: 360, at: { x: 320, y: 173 } });
  assert.deepEqual(F.under({ ...edges, width: 210 }).width, 320);
  assert.deepEqual(F.under(undefined), { width: 436 });
});
