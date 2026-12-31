// The outputs a run keeps (output.mjs), what was sent to an agent (sent.mjs), a run that left no result (ended.mjs)
// and the command that explains (why.mjs): on folders made here, without k6 and without a Keychain.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as O from "./output.mjs";
import { OUTPUT_LIMIT } from "./output-model.js";
import { addSent, changedSince, listSent, readSent, snapshot } from "./sent.mjs";
import { keepEnded, readEnded } from "./ended.mjs";
import { passedBefore, whyCommand } from "./why.mjs";
import { createSecrets } from "./secrets.mjs";
import { runDetail, removeRuns } from "./runs.mjs";
import { appendLog, noteTime, timesName } from "./startup-keeper.mjs";
import { during, linesOf, timesOf } from "./output-model.js";
import { attention, featureRows } from "./overview-model.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "tests-output-"));
process.on("exit", () => fs.rmSync(TMP, { recursive: true, force: true }));
const SECRET = "pw-Very-Secret-77";
const git = (root, ...args) => execFileSync("git", ["-C", root, "-c", "user.name=Demo", "-c", "user.email=demo@example.com", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const write = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };

/** A project with one feature and two cases, in Git. */
function project(name) {
  const root = path.join(TMP, name);
  write(root, "tests/config.yaml", "environments:\n  local:\n    api: http://127.0.0.1:1\n");
  write(root, "tests/cases/orders.yaml", "feature: Orders\ncases:\n  - id: ORD-001\n    title: List the orders\n    type: api\n    script: tests/api/orders.js\n  - id: ORD-002\n    title: Make an order\n    type: api\n    script: tests/api/orders.js\n");
  write(root, "tests/api/orders.js", "export default {};\n");
  write(root, "src/orders.js", "module.exports = 1;\n");
  git(root, "init", "-qb", "main"); git(root, "add", "-A"); git(root, "commit", "-qm", "Start");
  return root;
}
/** Saves a made-up run with the outputs of its cases, as the runner does. Returns its file name. */
function saveRun(dataDir, stamp, cases, more = {}) {
  const name = `${stamp}_local_ab12.json`;
  const list = cases.filter((c) => c.text).map((c) => ({ obj: (c.output = {}), place: c.id, text: c.text }));
  const whole = cases.map((c) => c.text ?? "").join("\n");
  const run = { project: "shop", environment: "local", addresses: { ui: null, api: "http://127.0.0.1:1", apis: {} }, started: `${stamp.slice(0, 10)}T${stamp.slice(11, 19).replace(/-/g, ":")}.000Z`, duration_ms: 900,
    selection: { ids: [], feature: null, failed: false }, counts: {}, ...more, cases: cases.map(({ text, ...c }) => c) };
  run.output = O.keepOutputs(dataDir, name, list, whole);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, name), JSON.stringify(run));
  return name;
}

test("what k6 said about a case, in order: what the script printed, k6's warnings, the checks, the error with its place", () => {
  const root = "/home/demo/shop";
  const text = O.k6Output({
    id: "ORD-004", script: "tests/api/orders.js", root, code: 99,
    consoleText: 'time="2026-01-01T10:00:01Z" level=info msg="total with TEA10: 100000"\ntime="2026-01-01T10:00:01Z" level=error msg="order 9 answered 500"\ntime="2026-01-01T10:00:01Z" level=info msg="@@TESTS-CASE@@{\\"x\\":1}"\n',
    printed: 'time="2026-01-01T10:00:02Z" level=warning msg="Request Failed" error="Get \\"http://localhost:8080/slow\\": request timeout"\n\n  █ THRESHOLDS\n\n    checks\n    ✗ \'rate==1\' rate=0.00%\n',
    checks: [{ step: 1, name: "status", ok: true, expected: 200, actual: 200 }, { step: 2, name: "total", ok: false, expected: 90000, actual: 100000 }],
    error: "Cannot read property 'id' of undefined", stack: `Error: x\n    at ORD-004 (file://${root}/tests/api/orders.js:24:60(16))\n    at run (file://${root}/tests/lib/case.js:58:20(63))`,
  });
  const lines = text.split("\n");
  assert.equal(lines[0], "k6 run tests/api/orders.js   case ORD-004");
  assert.match(lines[1], /^\d\d:\d\d:\d\d printed: total with TEA10: 100000$/);
  assert.match(lines[2], /^\d\d:\d\d:\d\d printed error: order 9 answered 500$/);
  assert.match(lines[3], /^\d\d:\d\d:\d\d warning: Request Failed: Get "http:\/\/localhost:8080\/slow": request timeout$/);
  const at = (s) => lines.findIndex((l) => l.includes(s));
  assert.ok(at("✓ step 1: status") > 3 && at("✕ step 2: total: expected 90000, got 100000") > at("✓ step 1: status"));
  assert.ok(at("Error: Cannot read property 'id' of undefined") > at("✕ step 2"));
  assert.ok(lines.includes("  at ORD-004 (tests/api/orders.js:24:60(16))"), "a file of the project is named from its folder");
  assert.ok(at("█ THRESHOLDS") > at("Error: Cannot read"), "k6's summary comes after what happened");
  assert.equal(lines.at(-1), "k6 ended with code 99");
  assert.ok(!text.includes("@@TESTS-CASE@@") && !text.includes(root), "no record of the helper and no full path");
});

test("where it happened: the first file of the project in a stack, never the helper, a package or a guess", () => {
  const root = fs.mkdtempSync(path.join(TMP, "where-"));
  const stack = `Error: x\n    at fn (file://${root}/tests/lib/case.js:58:20(63))\n    at x (${root}/node_modules/a/b.js:1:1)\n    at ORD (file://${root}/tests/api/orders.js:31:22(9))`;
  assert.equal(O.whereOf(stack, root), "tests/api/orders.js:31");
  assert.equal(O.whereOf(`    at tests (${root}/tests/ui/orders.spec.ts:42:5)`, root), "tests/ui/orders.spec.ts:42");
  assert.equal(O.whereOf(`SyntaxError: file://${root}/tests/api/coupons.js: Line 18:4 Unexpected token`, root), "tests/api/coupons.js:18");
  assert.equal(O.whereOf("at x (/somewhere/else/a.js:3:1)", root), null);
  assert.equal(O.whereOf("no place here", root), null);
  assert.equal(O.whereOf(null, root), null);
});

test("what Playwright said about a case, from its report: steps, errors with their place, requests and console", () => {
  const root = "/home/demo/shop";
  const text = O.playwrightOutput({
    id: "ORD-006", root, code: 1,
    runs: [{ title: "ORD-006 New order in the list", t: { status: "unexpected", results: [{ status: "failed", duration: 6100.4,
      steps: [{ title: "Open the Orders page", duration: 812 }, { title: "expect.toBeVisible", duration: 5000, error: { message: "Timeout 5000ms exceeded" } }],
      stdout: [{ text: "creating order\n" }], stderr: [],
      errors: [{ message: "\u001b[31mError: expect(locator).toBeVisible()\u001b[39m\nTimeout 5000ms exceeded", stack: "Error: expect(locator).toBeVisible()\nTimeout 5000ms exceeded\n    at /home/demo/shop/tests/ui/orders.spec.ts:42:5", location: { file: "/home/demo/shop/tests/ui/orders.spec.ts", line: 42, column: 5 } }] }] } }],
    checks: [{ step: 3, name: "Order created", ok: false, expected: "visible", actual: "not visible" }],
    evidence: { page: "http://localhost:3000/orders", failed_requests: [{ method: "POST", url: "http://localhost:8080/orders", status: 500 }, { method: "GET", url: "http://localhost:8080/x", error: "net::ERR_FAILED" }], console_errors: ["Order failed: stock is null\n  at pay (app.js:3)"] },
    err: "browser closed\n",
  });
  const lines = text.split("\n");
  assert.equal(lines[0], "playwright test --grep ORD-006   case ORD-006");
  assert.equal(lines[1], "✕ ORD-006 New order in the list  failed  (6100 ms)");
  for (const l of ["creating order", "Error: expect(locator).toBeVisible()", '✕ step 3: Order created: expected "visible", got "not visible"', "page http://localhost:3000/orders", "→ POST http://localhost:8080/orders",
    "← 500 POST http://localhost:8080/orders", "← GET failed: net::ERR_FAILED", "console error: Order failed: stock is null", "What Playwright printed beside the report:", "browser closed", "Playwright ended with code 1"]) assert.ok(lines.includes(l), `${l}\n---\n${text}`);
  assert.ok(lines.some((l) => l.includes("Open the Orders page")) && lines.some((l) => l.includes("expect.toBeVisible")), "the steps");
  assert.ok(!text.includes("\u001b["), "no colour codes");
  const facts = O.factsOf(text);
  assert.equal(facts.lines, lines.length);
  assert.ok(facts.first >= 2 && facts.errors.length >= 4 && facts.errors.length <= 12);
});

test("the outputs of a run are kept beside its results, cut when too long, and read only from there", () => {
  const dataDir = path.join(TMP, "keep", "shop");
  const a = {}, b = {};
  const long = `${Array.from({ length: 200_000 }, (_, i) => `line ${i + 1}`).join("\n")}\nError: the end`;
  const whole = O.keepOutputs(dataDir, "2026-01-01T10-00-00-000Z_local_ab12.json", [{ obj: a, place: "ORD-001", text: "k6 run x\n✕ step 1: status: expected 200, got 500" }, { obj: b, place: "ORD 002/row:1", text: long }], "all of it");
  assert.deepEqual(a, { file: "2026-01-01T10-00-00-000Z_local_ab12/ORD-001.log", lines: 2, cut: false, first: 2, errors: [{ n: 2, text: "✕ step 1: status: expected 200, got 500", kind: "check" }] });
  assert.equal(b.file, "2026-01-01T10-00-00-000Z_local_ab12/ORD_002_row_1.log");
  assert.equal(b.cut, true);
  assert.equal(whole.file, "2026-01-01T10-00-00-000Z_local_ab12/run.log");
  const folder = path.join(O.outputsDirOf(dataDir), "2026-01-01T10-00-00-000Z_local_ab12");
  assert.deepEqual(fs.readdirSync(folder).sort(), ["ORD-001.log", "ORD_002_row_1.log", "run.log"]);
  assert.ok(fs.statSync(path.join(folder, "ORD_002_row_1.log")).size <= OUTPUT_LIMIT + 200, "under what the tab can read");
  const kept = O.readOutput(dataDir, b.file).text;
  assert.ok(kept.startsWith("line 1\n") && kept.endsWith("Error: the end\n") && /lines were left out here/.test(kept));
  assert.equal(fs.statSync(path.join(folder, "run.log")).mode & 0o777, 0o600);
  assert.ok(!fs.existsSync(path.join(dataDir, "2026-01-01T10-00-00-000Z_local_ab12")), "nothing in the results folder itself");
  for (const bad of ["../../etc/passwd", "/etc/passwd", "2026-01-01T10-00-00-000Z_local_ab12/../../x.log", "", null, "2026-01-01T10-00-00-000Z_local_ab12/run.txt"]) assert.throws(() => O.readOutput(dataDir, bad), /no output was kept|not there any more/);
  assert.throws(() => O.readOutput(dataDir, "gone/run.log"), /not there any more/);
  assert.equal(O.keepOutputs(dataDir, "x.json", [], null), null);
});

test("the detail of a run names each output file, and removing a run removes its outputs", () => {
  const root = project("detail"), dataDir = path.join(TMP, "detail-data", "shop");
  const file = saveRun(dataDir, "2026-01-01T10-00-00-000Z", [{ id: "ORD-001", status: "failed", checks: [{ name: "status", ok: false, expected: 200, actual: 500 }], text: "k6 run x\n✕ status: expected 200, got 500" }, { id: "ORD-002", status: "passed", text: "k6 run x\n✓ status" }]);
  const d = runDetail(dataDir, file);
  const folder = path.join(O.outputsDirOf(dataDir), file.replace(/\.json$/, ""));
  assert.equal(d.cases[0].output.path, path.join(folder, "ORD-001.log"));
  assert.equal(d.output.path, path.join(folder, "run.log"));
  assert.ok(fs.existsSync(folder));
  removeRuns(dataDir, [file]);
  assert.ok(!fs.existsSync(folder) && !fs.existsSync(path.join(dataDir, file)));
});

test("tests why: the not-passed cases of the last run, one case in words, its whole output, and as JSON", () => {
  const root = project("why"), dataDir = path.join(TMP, "why-data", "shop");
  const text = `k6 run tests/api/orders.js   case ORD-001\n10:00:01 printed: asking\n✕ step 1: status: expected 200, got 500\nk6 ended with code 99`;
  saveRun(dataDir, "2026-01-01T09-00-00-000Z", [{ id: "ORD-001", status: "passed" }, { id: "ORD-002", status: "passed" }]);
  const file = saveRun(dataDir, "2026-01-01T10-00-00-000Z", [
    { id: "ORD-001", title: "List the orders", type: "api", status: "failed", duration_ms: 439, where: "tests/api/orders.js:7", checks: [{ step: 1, name: "status", ok: false, expected: 200, actual: 500 }], text },
    { id: "ORD-002", title: "Make an order", type: "api", status: "error", message: "the script failed: boom", text: "k6 run x\nError: boom" },
  ]);
  const name = file.replace(/\.json$/, ""), o = { data: dataDir }, cmd = 'sh "/x/tests.sh"';
  const list = whyCommand(root, o, HERE, cmd);
  assert.equal(list.code, 0);
  assert.match(list.lines[0], new RegExp(`^Run ${name} \\(.+\\): 2 of 2 did not pass\\.$`));
  assert.ok(list.lines.includes("ORD-001  failed   Step 1 did not pass: status was 500, not 200."));
  assert.ok(list.lines.includes("ORD-002  error    ORD-002: the test itself broke."));
  assert.equal(list.lines.at(-1), `Each one:  ${cmd} why <ID> --run ${name}`);

  const one = whyCommand(root, { ...o, id: "ORD-001" }, HERE, cmd).lines.join("\n");
  for (const part of ["ORD-001  List the orders   failed in the run of", "(api, 439 ms)", "Step 1 did not pass: status was 500, not 200.", "Kind         A check failed", "First error  line 3: ✕ step 1: status: expected 200, got 500",
    "Where        tests/api/orders.js:7", "Before       passed in the run 2026-01-01T09-00-00-000Z_local_ab12", `All 4 lines:  ${cmd} why ORD-001 --run ${name} --output`]) assert.ok(one.includes(part), `${part}\n---\n${one}`);
  assert.deepEqual(whyCommand(root, { ...o, id: "ORD-001", output: true }, HERE, cmd), { code: 0, lines: [text] }, "every line, as it was kept");
  assert.equal(whyCommand(root, { ...o, output: true }, HERE, cmd).lines[0], `${text}\nk6 run x\nError: boom`, "the whole run");

  const j = JSON.parse(whyCommand(root, { ...o, id: "ORD-001", json: true }, HERE, cmd).lines[0]);
  assert.equal(j.kind, "check");
  assert.equal(j.headline, "Step 1 did not pass: status was 500, not 200.");
  assert.deepEqual(j.failed_checks, [{ step: 1, name: "status", expected: 200, actual: 500 }]);
  assert.equal(j.before.file, "2026-01-01T09-00-00-000Z_local_ab12.json");
  assert.equal(j.output.first, 3);
  assert.equal(JSON.parse(whyCommand(root, { ...o, json: true }, HERE, cmd).lines[0]).cases.length, 2);

  const older = whyCommand(root, { ...o, run: "2026-01-01T09" }, HERE, cmd);
  assert.match(older.lines[0], /every case passed\.$/);
  assert.equal(whyCommand(root, { ...o, id: "NOPE-1" }, HERE, cmd).code, 2);
  assert.match(whyCommand(root, { ...o, id: "NOPE-1" }, HERE, cmd).lines[0], /^No case NOPE-1 in the run .* It has: ORD-001, ORD-002\.$/);
  assert.equal(whyCommand(root, { ...o, run: "1999" }, HERE, cmd).code, 2);
  assert.deepEqual(whyCommand(root, { data: path.join(TMP, "none") }, HERE, cmd), { code: 2, lines: ["No run yet: there is nothing to explain."] });
  assert.deepEqual([...passedBefore(dataDir, file, ["ORD-001", "ORD-009"])].map(([id, v]) => [id, v.file]), [["ORD-001", "2026-01-01T09-00-00-000Z_local_ab12.json"]]);

  // The command itself, as an agent calls it.
  const cli = spawnSync(process.execPath, [path.join(HERE, "tests.mjs"), "why", "ORD-002", "--data", dataDir], { cwd: root, encoding: "utf8", env: { ...process.env, TESTS_KEYCHAIN: "/usr/bin/false", TESTS_COMMAND: cmd } });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /ORD-002: the test itself broke\.\nIt said: boom\./);
  assert.ok(cli.stdout.includes(`${cmd} why ORD-002 --run ${name} --output`));
});

test("tests why explains a run that did not begin and one that ended early", () => {
  const root = project("why-run"), dataDir = path.join(TMP, "why-run-data", "shop");
  const begun = saveRun(dataDir, "2026-01-01T10-00-00-000Z", [], { not_begun: { step: "Backend", cases: 8, message: "Backend did not start" }, startup: { steps: [{ name: "Backend", kind: "service", state: "failed", why: "ended", seconds: 1.2, code: 1, lines: ["Error: Cannot find module 'express'"] }] } });
  const a = whyCommand(root, { data: dataDir, run: begun }, HERE, "tests").lines.join("\n");
  assert.match(a, /Backend ended too early/);
  assert.match(a, /The run did not begin: 8 cases were not run, and none counts as failed\./);
  assert.match(a, /Kind {9}A startup step failed/);
  assert.match(a, /Its output: {2}tests startup output "Backend" --env local --lines 200/);
  const ended = saveRun(dataDir, "2026-01-01T11-00-00-000Z", [{ id: "ORD-001", status: "passed", text: "k6 run x" }], { stopped: { message: "k6 is not installed", done: 1, total: 8 } });
  const b = whyCommand(root, { data: dataDir, run: ended }, HERE, "tests").lines.join("\n");
  assert.match(b, /The run ended early\.\nThe runner stopped after 1 of 8 cases\. The other 7 were not run and do not count as failed\. It said: k6 is not installed\./);
  assert.equal(JSON.parse(whyCommand(root, { data: dataDir, run: ended, json: true }, HERE, "tests").lines[0]).kind, "ended");
});

test("a run that went away without a result is kept as one that ended early, with what it printed", () => {
  const root = project("ended"), dataDir = path.join(TMP, "ended-data", "shop"), runsDir = path.join(TMP, "ended-runs");
  const dir = path.join(runsDir, "r1");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "events"), ['{"event":"start","total":3,"order":["A-1","A-2","A-3"]}', '{"event":"case","id":"A-1","state":"running"}', '{"event":"case","id":"A-1","state":"passed"}', '{"event":"case","id":"A-2","state":"running"}', "not json"].join("\n"));
  fs.writeFileSync(path.join(dir, "errors"), "node:internal/x:1\nError: Cannot find module './gone.mjs'\n    at y\n");
  assert.deepEqual(readEnded(fs.readFileSync(path.join(dir, "events"), "utf8")), { total: 3, order: ["A-1", "A-2", "A-3"], states: { "A-1": "passed", "A-2": "running" }, done: 1 });
  const r = keepEnded({ root, dataDir, runsDir, dir, env: "local" });
  assert.equal(r.ok, true);
  const run = JSON.parse(fs.readFileSync(path.join(dataDir, r.file), "utf8"));
  assert.deepEqual(run.cases, []);
  assert.deepEqual(run.ended_early, { message: "Error: Cannot find module './gone.mjs'", done: 1, total: 3, said: { "A-1": "passed", "A-2": "running" } });
  assert.equal(O.readOutput(dataDir, run.output.file).text, "node:internal/x:1\nError: Cannot find module './gone.mjs'\n    at y\n");
  const why = whyCommand(root, { data: dataDir }, HERE, "tests").lines.join("\n");
  assert.match(why, /The runner stopped after 1 of 3 cases\. The other 2 were not run and do not count as failed\. It said: Error: Cannot find module '\.\/gone\.mjs'\./);
  // Only a folder of a run, and only one that did not end.
  assert.equal(keepEnded({ root, dataDir, runsDir, dir: path.join(TMP, "elsewhere") }).ok, false);
  assert.equal(keepEnded({ root, dataDir, runsDir, dir: path.join(runsDir, "none") }).ok, false);
  fs.appendFileSync(path.join(dir, "events"), '\n{"event":"end","code":0}\n');
  assert.deepEqual(keepEnded({ root, dataDir, runsDir, dir }), { ok: false, message: "the run did end" });
});

test("a secret is dots in every output that is kept, in what the command prints, and in a run that ended early", () => {
  const root = project("secret"), dataDir = path.join(TMP, "secret-data", "shop"), runsDir = path.join(TMP, "secret-runs");
  write(root, "tests/config.yaml", "environments:\n  local:\n    api: http://127.0.0.1:1\nsign_ins:\n  customer:\n    request: POST /login\n    body:\n      password: $TEST_OUT_PASSWORD\n    take:\n      token: body.token\n    send:\n      Authorization: Bearer {token}\n");
  // As the runner does: every output passes through the secrets of the run before it is written.
  const secrets = createSecrets({ root, keychain: "/usr/bin/false" });
  secrets.remember(SECRET);
  const said = `k6 run x\n10:00:01 printed: password=${SECRET}\n✕ step 1: token: expected "x", got "${SECRET}"\nError: login with ${SECRET} failed`;
  const obj = {};
  const whole = O.keepOutputs(dataDir, "2026-01-01T10-00-00-000Z_local_ab12.json", [{ obj, place: "ORD-001", text: secrets.hide(said) }], secrets.hide(said));
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, "2026-01-01T10-00-00-000Z_local_ab12.json"), JSON.stringify(secrets.hideData({ environment: "local", started: "2026-01-01T10:00:00.000Z", output: whole, cases: [{ id: "ORD-001", title: "Sign in", type: "api", status: "failed", message: `login with ${SECRET} failed`, checks: [{ step: 1, name: "token", ok: false, expected: "x", actual: SECRET }], output: obj }] })));
  const everything = [];
  const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); if (f.isDirectory()) walk(p); else everything.push(fs.readFileSync(p, "utf8")); } };
  walk(path.dirname(dataDir));
  assert.ok(everything.length >= 3);
  assert.ok(everything.every((t) => !t.includes(SECRET)), "no file that was kept has the value");
  assert.ok(everything.some((t) => t.includes("password=........")), "it is dots there");
  for (const o of [{ id: "ORD-001" }, { id: "ORD-001", output: true }, { id: "ORD-001", json: true }, {}, { output: true }, { json: true }]) {
    const printed = whyCommand(root, { ...o, data: dataDir }, HERE, "tests").lines.join("\n");
    assert.ok(printed.length > 20 && !printed.includes(SECRET), JSON.stringify(o));
  }
  // A run that ended early: the runner is gone, so what it printed is hidden by the secrets the environment holds.
  const dir = path.join(runsDir, "r1");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "events"), '{"event":"start","total":1,"order":["ORD-001"]}\n');
  fs.writeFileSync(path.join(dir, "errors"), `Error: could not sign in with ${SECRET}\n`);
  process.env.TEST_OUT_PASSWORD = SECRET;
  let kept;
  try { kept = keepEnded({ root, dataDir, runsDir, dir }); } finally { delete process.env.TEST_OUT_PASSWORD; }
  const run = fs.readFileSync(path.join(dataDir, kept.file), "utf8");
  assert.ok(!run.includes(SECRET) && /could not sign in with \.{8}/.test(run));
  assert.ok(!O.readOutput(dataDir, JSON.parse(run).output.file).text.includes(SECRET));
});

test("what was sent is remembered apart from the project, and says when the case passed later and which files changed", () => {
  const root = project("sent"), dataDir = path.join(TMP, "sent-data", "shop"), dir = path.join(TMP, "sent-marks");
  assert.deepEqual(readSent(dir, root), []);
  write(root, "notes.txt", "mine\n"); // changed before the send: not the agent's
  saveRun(dataDir, "2026-01-01T10-00-00-000Z", [{ id: "ORD-001", status: "failed" }, { id: "ORD-002", status: "failed" }]);
  const at = new Date("2026-01-01T10:05:00.000Z");
  const m = addSent(dir, root, { ids: ["ORD-001", "ORD-002"], run: "2026-01-01T10-00-00-000Z_local_ab12.json", mode: "fix", agent: { name: "Add product search", program: "Kilo Code", tab: "tb1", tab_name: "Add\u0007 product search", pane: "p1", address: "t1" } }, at);
  assert.equal(m.agent.tab_name, "Add  product search", "no control characters are kept");
  assert.deepEqual(Object.keys(m.snap.dirty), ["notes.txt"]);
  assert.throws(() => addSent(dir, root, { ids: [], mode: "fix" }), /needs ids/);
  assert.throws(() => addSent(dir, root, { ids: ["A-1"], mode: "delete" }), /needs ids and a mode/);
  assert.deepEqual(git(root, "status", "--porcelain").trim(), "?? notes.txt", "nothing was written into the project");
  assert.equal(fs.readdirSync(dir).length, 1);

  let [mark] = listSent(dir, root, dataDir);
  assert.deepEqual(mark.passed, {});
  assert.equal(mark.changed, null, "nothing passed yet: nothing is said about files");
  assert.equal(mark.snap, undefined, "the snapshot stays in the file");

  // Later: one file is changed and committed, one is new, and a run passes one of the two cases.
  write(root, "src/orders.js", "module.exports = 2;\n"); git(root, "add", "src/orders.js"); git(root, "commit", "-qm", "Fix");
  write(root, "src/orders.test.js", "// new\n");
  saveRun(dataDir, "2026-01-01T10-03-00-000Z", [{ id: "ORD-001", status: "passed" }]); // before the send: does not count
  saveRun(dataDir, "2026-01-01T10-10-00-000Z", [{ id: "ORD-001", status: "passed" }, { id: "ORD-002", status: "failed" }]);
  [mark] = listSent(dir, root, dataDir);
  assert.deepEqual(mark.passed, { "ORD-001": { file: "2026-01-01T10-10-00-000Z_local_ab12.json", started: "2026-01-01T10:10:00.000Z" } });
  assert.deepEqual(mark.changed, ["src/orders.js", "src/orders.test.js"], "committed since or changed since; the file that was already changed is not listed");

  // A newer mark for one of the ids is the one shown for it.
  addSent(dir, root, { ids: ["ORD-002"], run: null, mode: "explain", agent: null }, new Date("2026-01-01T10:20:00.000Z"));
  const marks = listSent(dir, root, dataDir);
  assert.deepEqual(marks.map((x) => [x.ids, x.mode, x.agent?.name ?? null]), [[["ORD-002"], "explain", null], [["ORD-001", "ORD-002"], "fix", "Add product search"]]);

  assert.equal(changedSince(root, null), null);
  assert.equal(changedSince(root, { commit: "x", dirty: null }), null, "too many files then: not known");
  assert.equal(snapshot(path.join(TMP, "none")), null, "no Git: not known");
  const cli = (args, input) => JSON.parse(spawnSync(process.execPath, [path.join(HERE, "tests.mjs"), ...args, "--data", dataDir], { cwd: root, input, encoding: "utf8", env: { ...process.env, TESTS_KEYCHAIN: "/usr/bin/false", TESTS_SENT_DATA: dir } }).stdout);
  assert.equal(cli(["sent-add"], JSON.stringify({ ids: ["step:Backend"], mode: "explain", agent: null })).marks[0].ids[0], "step:Backend");
  assert.equal(cli(["sent"]).marks.length, 3);
  assert.equal(cli(["sent-add"], JSON.stringify({ ids: ["A-1"], mode: "delete" })).ok, false);
});

test("the keeper notes when each line of a step was written, and keeps the times in step when the log loses its start", () => {
  const log = path.join(TMP, "Backend.log");
  [["starting\n", 1000], ["listening\n", 2000], ["POST /orders 500\n", 61_000]].forEach(([line, at]) => noteTime(log, appendLog(log, line), at));
  assert.equal(fs.readFileSync(log, "utf8"), "starting\nlistening\nPOST /orders 500\n", "the log itself is as the step printed it");
  const times = timesOf(fs.readFileSync(timesName(log), "utf8"), 3);
  assert.deepEqual(times, [1000, 2000, 61_000]);
  assert.deepEqual(during(times, 60_500, 61_500), { known: true, from: 3, to: 3 }, "the line from the moment the case ran");
  assert.equal(fs.statSync(timesName(log)).mode & 0o777, 0o600);
  // A log over its limit loses its older half: the first line then says so and has no time, the others keep theirs.
  const small = path.join(TMP, "Small.log");
  for (let i = 1; i <= 40; i++) noteTime(small, appendLog(small, `line ${String(i).padStart(2, "0")} ${"x".repeat(40)}\n`, 1000), i * 1000);
  const lines = linesOf(fs.readFileSync(small, "utf8")), kept = timesOf(fs.readFileSync(timesName(small), "utf8"), lines.length);
  assert.equal(lines[0], "(older output was removed)");
  assert.ok(kept, "one time for every line that is left");
  assert.equal(kept[0], null);
  lines.slice(1).forEach((l, i) => assert.equal(kept[i + 1], Number(/^line (\d+)/.exec(l)[1]) * 1000, l));
});

test("the Overview shows the first line of What happened, and Why where there is a run to open", () => {
  const cases = [
    { id: "ORD-001", title: "List", feature: "Orders", type: "api", last: { status: "failed", run: "r.json", headline: 'Step 3 did not pass: the page never showed "Order created".', failed_checks: [{ name: "x", expected: 1, actual: 2 }] } },
    { id: "ORD-002", title: "Make", feature: "Orders", type: "api", last: { status: "error", run: null, message: "old result\nmore" } },
    { id: "ORD-003", title: "Fine", feature: "Orders", type: "api", last: { status: "passed", run: "r.json" } },
  ];
  const rows = attention(cases);
  assert.deepEqual(rows.filter((r) => r.id).map((r) => [r.id, r.text, r.why]), [["ORD-001", 'Step 3 did not pass: the page never showed "Order created".', true], ["ORD-002", "old result", false]], "a result from before has its message, and no run to open");
  for (const c of cases) c.file = "tests/cases/orders.yaml";
  const f = featureRows([{ feature: "Orders", file: "tests/cases/orders.yaml" }], cases, {});
  assert.equal(f[0].bad, "ORD-001", "the feature's first failure with a headline");
  assert.equal(featureRows([{ feature: "Orders", file: "tests/cases/orders.yaml" }], [cases[2]], {})[0].bad, null);
});
