import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as X from "./connect.js";

const top = realpathSync(mkdtempSync(join(tmpdir(), "connect-")));
test.after(() => rmSync(top, { recursive: true, force: true }));
const env = { ...process.env, HOME: join(top, "home"), GIT_CONFIG_GLOBAL: join(top, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1", GIT_CEILING_DIRECTORIES: top };
mkdirSync(env.HOME);
writeFileSync(env.GIT_CONFIG_GLOBAL, "[user]\n\tname = Test\n\temail = test@example.com\n");
const runner = (cwd, more = {}) => ([program, ...args]) => new Promise((done) => execFile(program, args, { cwd, env: { ...env, ...more } }, (e, stdout, stderr) => done({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr })));
let n = 0;
const folder = (files = {}) => { const d = join(top, `f${++n}`); mkdirSync(d); for (const [f, text] of Object.entries(files)) writeFileSync(join(d, f), text); return d; };
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const bare = () => { const d = folder(); git(d, "init", "--bare"); return d; };

test("creates a repository, with secrets left out of the first commit", async () => {
  const d = folder({ "a.md": "a", ".env": "SECRET=1" }), run = runner(d);
  assert.deepEqual(await X.survey(run), { ignore: false, few: 1, all: 2, many: false });
  assert.deepEqual(await X.create(run, { branch: "trunk", ignore: true, commit: true }), {});
  assert.equal(git(d, "branch", "--show-current"), "trunk");
  assert.deepEqual(git(d, "ls-files").split("\n"), [".gitignore", "a.md"]);
  assert.match((await X.create(run, { branch: "main" })).error, /already/);
});
test("keeps a .gitignore there is, and commits only when asked", async () => {
  const d = folder({ ".gitignore": "mine\n", "a.md": "a" }), run = runner(d);
  assert.equal((await X.survey(run)).ignore, true);
  assert.deepEqual(await X.create(run, { branch: "main", ignore: true, commit: false }), {});
  assert.equal(readFileSync(join(d, ".gitignore"), "utf8"), "mine\n");
  assert.throws(() => git(d, "rev-parse", "--verify", "HEAD"));
});
test("never in the home folder or above it, nor in a folder of a repository", async () => {
  for (const d of [env.HOME, top]) {
    assert.deepEqual(await X.survey(runner(d)), { home: true });
    assert.match((await X.create(runner(d), { branch: "main" })).error, /home folder/);
    assert.equal(existsSync(join(d, ".git")), false);
  }
  const d = folder(); git(d, "init"); mkdirSync(join(d, "in"));
  assert.match((await X.create(runner(join(d, "in")), { branch: "main" })).error, /already/);
});
test("says so when git doesn't know who commits", async () => {
  const d = folder({ "a.md": "a" });
  const r = await X.create(runner(d, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.useConfigOnly", GIT_CONFIG_VALUE_0: "true" }), { branch: "main", ignore: false, commit: true });
  assert.match(r.warning, /name and email/);
  assert.equal(existsSync(join(d, ".git")), true);
});
test("checks an address, adds it and pushes; then changes and renames it", async () => {
  const d = folder({ "a.md": "a" }), run = runner(d), to = bare();
  await X.create(run, { branch: "main", ignore: false, commit: true });
  assert.equal((await X.check(run, to)).state, "empty");
  assert.equal((await X.check(run, `${to}-gone`)).state, "missing");
  assert.deepEqual(await X.addRemote(run, { name: "origin", url: to, then: "push", branch: "main" }), {});
  assert.equal((await X.check(run, to)).state, "commits");
  assert.equal(git(d, "rev-parse", "--abbrev-ref", "main@{upstream}"), "origin/main");
  assert.match((await X.addRemote(run, { name: "origin", url: to })).error, /already exists/);
  assert.deepEqual(await X.changeRemote(run, { old: "origin", name: "up", url: "/elsewhere", was: to }), {});
  assert.deepEqual(X.remoteList(git(d, "remote", "-v")), [{ name: "up", url: "/elsewhere" }]);
});
test("a remote stays when its push fails, and that is said", async () => {
  const d = folder({ "a.md": "a" }), run = runner(d);
  await X.create(run, { branch: "main", ignore: false, commit: true });
  const r = await X.addRemote(run, { name: "origin", url: join(top, "nowhere"), then: "push", branch: "main" });
  assert.match(r.warning, /was added, but the push/);
});
test("names and addresses", () => {
  for (const good of ["https://github.com/you/notes.git", "git@github.com:you/notes.git", "ssh://git@host/you/notes", "/srv/notes.git", "work:you/notes"]) assert.equal(X.addressError(good), null, good);
  for (const half of ["", "https://", "https://github.com", "https://github.com/", "git@github.com:", "notes"]) assert.equal(X.addressError(half), "", half);
  for (const bad of ["ext::sh -c touch", "ext::sh", "--upload-pack=x", "https://a/b c"]) assert.ok(X.addressError(bad), bad);
  assert.deepEqual(["origin", "", "-x", "a b", "a..b"].map((x) => X.remoteNameError(x) === null), [true, false, false, false, false]);
  assert.deepEqual(["main", "feature/x", "a b", "-x", "a..b", "x.lock"].map((x) => X.branchError(x) === null), [true, true, false, false, false, false]);
  assert.equal(X.plain("https://me:secret@github.com/you/notes"), "https://github.com/you/notes");
  assert.equal(X.brief("git@github.com:you/notes.git"), "github.com/you/notes");
  assert.equal(X.said({ stderr: "fatal: unable to access 'https://me:secret@h/x/'" }), "unable to access 'https://h/x/'");
  assert.equal(X.repoName("/a/My notes (old)/"), "My-notes-old");
});
test("GitHub: private unless asked, and pushes only when there are commits", async () => {
  const calls = [], run = async (a) => { calls.push(a.join(" ")); return { code: 0, stdout: "", stderr: "" }; };
  await X.publish(run, { name: "notes", open: false, remote: "origin", push: false });
  await X.publish(run, { name: "notes", open: true, remote: "origin", push: true });
  assert.deepEqual(calls, ["gh repo create notes --private --source . --remote origin", "gh repo create notes --public --source . --remote origin --push"]);
});
