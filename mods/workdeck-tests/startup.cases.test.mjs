// Startup as part of a run, with the real k6 and one small case: optional (a project without steps is as it always
// was, and --no-start leaves the steps out), permission, keep and stop, a step that fails, and a signal.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { freePort, gone, project, until } from "./startup-fixtures.mjs";
import { answers } from "./startup.mjs";

const K6 = process.env.TESTS_K6 ?? "k6";
const SKIP = spawnSync(K6, ["version"], { stdio: "ignore" }).status === 0 ? false : `k6 is not installed (tried "${K6}")`;
const T = { timeout: 60_000, skip: SKIP };
const backend = (port, more = "") => `      - name: Backend\n        service: node serve.mjs ${port}\n        in: backend\n        ready: http://127.0.0.1:${port}/health\n${more}`;
const saved = (p) => { const dir = path.join(p.env.TESTS_DATA); return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))) : []; };
const state = async (p, ...more) => JSON.parse((await p.cli(["state", "--json", ...more])).out);
const lastOf = (s) => s.cases.find((c) => c.id === "SHOP-1").last?.status ?? null;

test("a project without start: is as it always was: no line, no count, nothing saved about startup", T, async () => {
  const p = project(null, { cases: true });
  const r = await p.cli(["run"]);
  assert.equal(r.code, 0, r.out);
  assert.ok(!/startup/i.test(r.out), r.out);
  const [result] = saved(p);
  assert.ok(!("startup" in result) && !("not_begun" in result));
  assert.equal(result.counts.passed, 1);
  for (const more of [[], ["--brief"]]) {
    const s = await state(p, ...more);
    assert.ok(!("startup" in s));
    assert.ok(!/startup/i.test(JSON.stringify(s)), "no word about it anywhere in the state");
  }
  assert.equal((await p.cli(["check"])).code, 0);
  assert.ok(!/startup/i.test((await p.cli(["check"])).out + (await p.cli(["list"])).out));
  assert.equal(fs.existsSync(p.dir), false, "no folder for startup is made");
  // --no-start changes nothing here either.
  const again = await p.cli(["run", "--no-start"]);
  const plain = (t) => t.replace(/ +[\d.]+ (ms|s)\b/g, " N").replace(/Results: .*/g, "Results");
  assert.equal(plain(again.out), plain(r.out));
  assert.equal(again.code, 0);
});

test("with steps: a run asks first, then starts them, runs the cases and keeps the service", T, async () => {
  const port = await freePort();
  const p = project(backend(port), { cases: true });
  let r = await p.cli(["run"]);
  assert.equal(r.code, 2);
  assert.match(r.out, /^Startup needs your permission: Backend\. They are new or have changed\. Allow them in Tests, Startup\. Nothing was started\.$/m);
  assert.deepEqual(saved(p), [], "no case ran and nothing was saved");
  const brief = await state(p, "--brief");
  assert.equal(brief.startup.line, "1 startup step on local; 1 needs your permission in Herdr: Tests, Startup.");
  assert.deepEqual(brief.startup.steps, [{ name: "Backend", kind: "service", state: "not_allowed", seconds: null, message: null, allowed: false }]);

  p.allow();
  assert.equal((await state(p, "--brief")).startup.line, "1 startup step on local.");
  r = await p.cli(["run"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^Startup {2}Backend {2}ready in [\d.]+ s$/m);
  assert.ok(r.out.indexOf("Startup  Backend") < r.out.indexOf("SHOP-1"), "startup comes before the cases");
  const [result] = saved(p);
  assert.equal(result.counts.passed, 1);
  assert.deepEqual(result.startup.steps.map((s) => [s.name, s.kind, s.state, typeof s.seconds, s.message]), [["Backend", "service", "running", "number", null]]);
  const rec = p.held().get("Backend");
  assert.ok(!gone(rec), "kept for the next run");
  assert.equal((await state(p)).startup.steps[0].state, "running");
  assert.equal((await p.cli(["run"])).code, 0);
  assert.equal(p.held().get("Backend").pid, rec.pid, "the next run uses it; it is not started twice");
  await p.cli(["startup", "stop"]);
  assert.ok(gone(rec));
});

test("run --no-start starts nothing and runs the cases against whatever is there", T, async () => {
  const port = await freePort();
  const p = project(backend(port), { cases: true });
  const r = await p.cli(["run", "--no-start"]); // not allowed, and not asked: nothing of it is used
  assert.equal(r.code, 0, r.out);
  assert.ok(!/startup/i.test(r.out), r.out);
  assert.equal(await answers(`http://127.0.0.1:${port}/health`), false);
  assert.equal(p.keeper(), null);
  const [result] = saved(p);
  assert.equal(result.counts.passed, 1);
  assert.ok(!("startup" in result));
  p.allow();
  assert.equal((await p.cli(["run", "--no-start", "--json"])).code, 0);
  assert.equal(p.keeper(), null);
});

test("after_run: stop stops what this run started, and only that", T, async () => {
  const [a, b] = [await freePort(), await freePort()];
  const p = project(backend(a) + `      - name: Mail\n        service: node serve.mjs ${b}\n        in: backend\n        ready: port ${b}\n`, { cases: true, more: "    after_run: stop\n" });
  p.allow();
  assert.equal((await p.cli(["startup", "start", "--step", "Mail"])).code, 0); // the person started this one by hand
  const mail = p.held().get("Mail");
  const r = await p.cli(["run"]);
  assert.equal(r.code, 0, r.out);
  assert.equal(await answers(`http://127.0.0.1:${a}/health`), false, "the backend of this run is stopped");
  assert.ok(!gone(mail), "what was started before the run stays");
  await p.cli(["startup", "stop"]);
  assert.ok(gone(mail));
});

test("a step that fails: no case runs, none counts as failed, earlier results stay, exit 2", T, async () => {
  const port = await freePort();
  const p = project(backend(port) + "      - name: Test data\n        task: node fail.mjs\n        in: backend\n", { cases: true });
  assert.equal((await p.cli(["run", "--no-start"])).code, 0);
  assert.equal(lastOf(await state(p)), "passed");
  p.allow();
  const r = await p.cli(["run"]);
  assert.equal(r.code, 2);
  assert.match(r.out, /Startup {2}Backend {4}stopped, because a later step did not start\nStartup {2}Test data {2}did not start: ended after [\d.]+ s with code 1\n {4}Error: Cannot find module/);
  assert.match(r.out, /^Test data did not start, so 1 case was not run\. None of them counts as failed\.$/m);
  assert.ok(!/SHOP-1/.test(r.out));
  const results = saved(p);
  assert.equal(results.length, 2);
  const blocked = results.find((x) => x.not_begun);
  assert.deepEqual([blocked.cases, blocked.counts, blocked.not_begun.step, blocked.not_begun.cases], [[], { passed: 0, failed: 0, blocked: 0, error: 0 }, "Test data", 1]);
  assert.deepEqual(blocked.startup.steps.map((s) => s.state), ["off", "failed"]);
  assert.equal(lastOf(await state(p)), "passed", "the earlier result stays");
  assert.equal(await answers(`http://127.0.0.1:${port}/health`), false, "what this run had started is stopped");
  const runs = JSON.parse((await p.cli(["runs", "--json"])).out);
  assert.equal(runs.runs.length, 2, "the run that did not begin is in the list");
});

test("SIGTERM to a run while a step starts: exit 143 and nothing half-started", T, async () => {
  const port = await freePort();
  const p = project(`      - name: Database\n        service: node serve.mjs ${port} 60000\n        in: backend\n        ready: port ${port}\n`, { cases: true });
  p.allow();
  const run = p.cli(["run"]);
  assert.ok(await until(() => { const s = p.held().get("Database"); return Boolean(s?.live && s.pid); }));
  const rec = p.held().get("Database");
  run.child.kill("SIGTERM");
  assert.equal((await run).code, 143);
  assert.ok(gone(rec));
  assert.deepEqual(saved(p), []);
  assert.deepEqual(fs.readdirSync(path.dirname(p.root)).filter((f) => f.startsWith("tests-run-")), []);
});

test("removing the last step brings everything back", T, async () => {
  const p = project("      - name: Seed\n        task: echo hi\n", { cases: true });
  assert.ok((await state(p)).startup);
  const file = path.join(p.root, "tests/config.yaml");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/    start:\n[^]*$/, ""));
  const s = await state(p);
  assert.ok(!("startup" in s));
  const r = await p.cli(["run"]);
  assert.equal(r.code, 0, r.out);
  assert.ok(!/startup/i.test(r.out));
});
