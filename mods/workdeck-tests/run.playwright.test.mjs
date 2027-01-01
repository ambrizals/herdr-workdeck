// The ui side of run.mjs with a FAKE playwright program (node_modules/.bin/playwright in the test project). Real Playwright is
// not used here: no package is downloaded and no browser is started. The fake reads its answers from fake-pw.json.
import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "./run.mjs";

// Every temporary folder of this file goes into one scratch folder, removed when the file is done.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
// Whatever Playwright this computer has installed for all projects stays out of these tests.
process.env.TESTS_GLOBAL_ROOTS = "";
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PASSWORD = "pw-Fake-Secret-42", COOKIE = "cookie-Fake-Secret-99", SECRET_ENV = "TEST_CUSTOMER_PASSWORD";
const FAKE = `#!/usr/bin/env node
// Fake of the playwright command: answers from fake-pw.json and logs what it was asked. CommonJS, like the real bin.
const fs = require("node:fs");
const args = process.argv.slice(2), dir = process.cwd();
const grep = args[args.indexOf("--grep") + 1];
const fixture = JSON.parse(fs.readFileSync(dir + "/fake-pw.json", "utf8"));
const env = process.env;
const storage = env.TEST_STORAGE_STATE;
fs.appendFileSync(dir + "/fake-pw.log", JSON.stringify({
  args, grep, ui: env.TEST_UI, api: env.TEST_API, id: env.TEST_CASE_ID, data: env.TEST_DATA,
  storageIn: storage ?? null, storageInOk: storage ? fs.existsSync(storage) : null,
  storageOut: env.TEST_STORAGE_STATE_OUT ?? null,
  secretInEnv: Object.entries(env).some(([k, v]) => v === ${JSON.stringify(PASSWORD)} || k === ${JSON.stringify(SECRET_ENV)}),
}) + "\\n");
if (fixture.mode === "not-json") { process.stdout.write("this is not a report"); process.exit(1); }
if (env.TEST_STORAGE_STATE_OUT) fs.writeFileSync(env.TEST_STORAGE_STATE_OUT, JSON.stringify({ cookies: [{ name: "sid", value: ${JSON.stringify(COOKIE)} }], origins: [] }));
const pattern = new RegExp(grep);
const data = JSON.parse(env.TEST_DATA || "{}");
const specs = Object.entries(fixture.cases).map(([id, entry]) => {
  const failed = entry.status !== "passed" || (entry.failWhen && data[entry.failWhen.name] === entry.failWhen.value);
  return { title: id + " does its job", tests: [{ status: failed ? "unexpected" : "expected", results: [{ status: failed ? "failed" : "passed", error: failed && entry.message ? { message: entry.message } : undefined }] }] };
}).filter((sp) => pattern.test(sp.title));
const matched = Object.entries(fixture.cases).filter(([id]) => pattern.test(id + " does its job")).map(([, e]) => e);
const ev = env.TEST_EVIDENCE_DIR;
if (ev) {
  fs.mkdirSync(ev, { recursive: true });
  for (const entry of matched) {
    if (entry.checks) fs.writeFileSync(ev + "/checks.json", JSON.stringify(entry.checks));
    if (entry.evidence) { fs.writeFileSync(ev + "/evidence.json", JSON.stringify(entry.evidence)); fs.writeFileSync(ev + "/screenshot.png", "fake picture"); }
  }
}
if (matched.some((e) => e.grandchild)) {
  // A child of the program (like the browser): it must be stopped with the program.
  const g = require("node:child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  fs.writeFileSync(dir + "/grand.pid", String(g.pid));
}
if (matched.some((e) => e.hang)) setInterval(() => {}, 1000);
process.stdout.write(JSON.stringify({ suites: [{ title: "ui.spec.ts", specs, suites: [] }], errors: fixture.errors ?? [] }));
`;

/** A project with a fake playwright, the ui cases and a customer sign-in whose ui_case is LOG-001. */
function project(answers) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-pw-")));
  const write = (rel, text, mode) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text, { mode }); };
  write("tests/config.yaml", `environments:
  local:
    ui: http://127.0.0.1:9
    api: http://127.0.0.1:9
  production:
    ui: https://shop.example.com
    api: https://api.example.com
    run: never
sign_ins:
  customer:
    request: POST /auth/login
    body:
      email: ana@example.com
      password: $${SECRET_ENV}
    take:
      token: body.token
    send:
      Authorization: Bearer {token}
    ui_case: LOG-001
`);
  write("tests/cases/ui.yaml", `feature: Login
cases:
  - id: LOG-001
    title: Log in
    type: ui
  - id: UI-002
    title: Saved sign-in
    type: ui
    signed_in_as: customer
    login: saved
  - id: UI-003
    title: Fresh sign-in
    type: ui
    signed_in_as: customer
    login: fresh
  - id: UI-004
    title: A failing page
    type: ui
  - id: UI-005
    title: Not in the report
    type: ui
`);
  if (answers !== undefined) write("fake-pw.json", JSON.stringify(answers));
  write("node_modules/.bin/playwright", FAKE, 0o755);
  return root;
}
const log = (root) => (fs.existsSync(path.join(root, "fake-pw.log")) ? fs.readFileSync(path.join(root, "fake-pw.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
const base = (root, extra = {}) => ({ root, here: HERE, dataDir: path.join(root, "..", `${path.basename(root)}-data`), keychain: "/nonexistent/keychain", ...extra });
const byId = (r, id) => r.result.cases.find((c) => c.id === id);

beforeEach(() => { process.env[SECRET_ENV] = PASSWORD; });
afterEach(() => { delete process.env[SECRET_ENV]; });

test("the fake is asked for the case by its id, with the addresses in environment variables", async () => {
  const root = project({ cases: { "LOG-001": { status: "passed" } } });
  const r = await run(base(root, { env: "local", ids: ["LOG-001"] }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  const [call] = log(root);
  assert.deepEqual(call.args.slice(0, 2), ["test", "--grep"]);
  assert.equal(call.args[3], "--reporter=json");
  assert.equal(call.args[2], String(call.args[2]));
  assert.equal(call.ui, "http://127.0.0.1:9");
  assert.equal(call.api, "http://127.0.0.1:9");
  assert.equal(call.id, "LOG-001");
  assert.equal(call.secretInEnv, false, "the password is not in the environment of playwright");
  assert.equal(byId(r, "LOG-001").status, "passed");
  assert.equal(byId(r, "LOG-001").checks[0].ok, true);
});

test("a failing test gives a failed case with the message, and a missing title is an error", async () => {
  const root = project({ cases: { "UI-004": { status: "failed", message: "Expected 'Welcome' got 'Error'" } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004", "UI-005"] }));
  assert.equal(r.code, 1);
  assert.equal(byId(r, "UI-004").status, "failed");
  assert.match(byId(r, "UI-004").checks[0].message, /Expected 'Welcome'/);
  assert.equal(byId(r, "UI-005").status, "error");
  assert.match(byId(r, "UI-005").message, /no Playwright test title contains UI-005/);
});

test("a saved sign-in runs its ui_case once and gives the storage state to the cases signed in that way", async () => {
  const root = project({ cases: { "LOG-001": { status: "passed" }, "UI-002": { status: "passed" }, "UI-003": { status: "passed" } } });
  const r = await run(base(root, { env: "local", ids: ["UI-002"] }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  const calls = log(root);
  assert.deepEqual(calls.map((c) => c.id), ["LOG-001", "UI-002"], "the ui_case ran once before the case");
  assert.ok(calls[0].storageOut && !calls[0].storageIn, "the ui_case wrote a storage state");
  assert.equal(calls[1].storageIn, calls[0].storageOut);
  assert.equal(calls[1].storageInOk, true, "the storage state was there for the case");
  assert.equal(byId(r, "UI-002").signed_in.via, "LOG-001");
});

test("a fresh sign-in runs its ui_case for that case", async () => {
  const root = project({ cases: { "LOG-001": { status: "passed" }, "UI-003": { status: "passed" } } });
  const r = await run(base(root, { env: "local", ids: ["UI-003"] }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  const calls = log(root);
  assert.deepEqual(calls.map((c) => c.id), ["LOG-001", "UI-003"]);
  assert.equal(calls[0].storageOut !== null, true);
  assert.equal(byId(r, "UI-003").signed_in.login, "fresh");
});

test("a failed ui_case blocks the cases signed in that way, with the ui_case as the cause", async () => {
  const root = project({ cases: { "LOG-001": { status: "failed", message: "login page broke" }, "UI-002": { status: "passed" } } });
  const r = await run(base(root, { env: "local", ids: ["UI-002"] }));
  assert.equal(r.code, 1);
  assert.equal(byId(r, "LOG-001").status, "failed");
  assert.equal(byId(r, "UI-002").status, "blocked");
  assert.equal(byId(r, "UI-002").cause, "LOG-001");
  assert.deepEqual(log(root).map((c) => c.id), ["LOG-001"], "the blocked case was not started");
});

test("the storage state is hidden in the result and its folder is deleted after the run", async () => {
  const root = project({ cases: { "LOG-001": { status: "passed" }, "UI-002": { status: "passed" } } });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tests-pw-tmp-"));
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = tmp;
  try {
    const r = await run(base(root, { env: "local", ids: ["UI-002"] }));
    assert.equal(r.code, 0);
    const text = JSON.stringify(r.result) + r.lines.join("\n") + fs.readFileSync(r.file, "utf8");
    assert.ok(!text.includes(COOKIE), "the cookie value is not in the result");
    assert.ok(!text.includes(PASSWORD));
    const storage = log(root)[0].storageOut;
    assert.equal(fs.existsSync(storage), false, "the storage state file is gone");
    assert.deepEqual(fs.readdirSync(tmp).filter((f) => f.startsWith("tests-run-")), []);
  } finally {
    process.env.TMPDIR = saved;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("without playwright in the project the ui case is an error that says so, and nothing is installed", async () => {
  const root = project({ cases: {} });
  fs.rmSync(path.join(root, "node_modules"), { recursive: true, force: true });
  const r = await run(base(root, { env: "local", ids: ["UI-004"] }));
  assert.equal(r.code, 2);
  assert.equal(byId(r, "UI-004").status, "error");
  assert.match(byId(r, "UI-004").message, /Playwright is not installed in this project/);
  assert.equal(fs.existsSync(path.join(root, "node_modules")), false, "no node_modules was made");
});

test("a report that is not JSON is an error for that case", async () => {
  const root = project({ mode: "not-json", cases: {} });
  const r = await run(base(root, { env: "local", ids: ["UI-004"] }));
  assert.equal(r.code, 1, "the program ran, so this is an error of a case, not 'nothing ran'");
  assert.match(byId(r, "UI-004").message, /did not print a report/);
});

test("a ui case of the production environment is refused before anything is started", async () => {
  const root = project({ cases: { "UI-004": { status: "passed" } } });
  const r = await run(base(root, { env: "production", ids: ["UI-004"] }));
  assert.equal(r.code, 2);
  assert.match(r.lines.join("\n"), /run: never/);
  assert.deepEqual(log(root), []);
});

// ---- Review round 2: whole ids in --grep and in the results; ui_case storage; seeds by place; rows.
test("an id matches as a whole: ORD-10 does not pick up ORD-1, and --grep is an escaped pattern", async () => {
  const root = project({ cases: { "ORD-1": { status: "failed", message: "one broke" }, "ORD-10": { status: "passed" } } });
  writeFileSync(path.join(root, "tests/cases/ids.yaml"), "feature: Ids\ncases:\n  - id: ORD-1\n    type: ui\n  - id: ORD-10\n    type: ui\n");
  const r = await run(base(root, { env: "local", ids: ["ORD-10"] }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  assert.equal(byId(r, "ORD-10").status, "passed");
  assert.equal(byId(r, "ORD-10").checks.length, 1, "only the ORD-10 test is a check");
  const grep = log(root)[0].args[2];
  assert.equal(new RegExp(grep).test("ORD-10 does its job"), true, grep);
  assert.equal(new RegExp(grep).test("ORD-1 does its job"), false, "the ORD-10 pattern does not match ORD-1");
  assert.equal(new RegExp(grep).test("XORD-1 does its job"), false, "a longer word before the id does not match");
  const dotted = project({ cases: {} });
  writeFileSync(path.join(dotted, "tests/cases/dot.yaml"), "feature: D\ncases:\n  - id: A.1\n    type: ui\n  - id: AX1\n    type: ui\n");
  await run(base(dotted, { env: "local", ids: ["A.1"] }));
  const g2 = log(dotted)[0].args[2];
  assert.equal(new RegExp(g2).test("AX1 does its job"), false, "the dot is a dot, not any character");
  assert.equal(new RegExp(g2).test("A.1 does its job"), true);
});

test("a ui case that ran as an ordinary needed case still gives its storage state to the sign-in that uses it", async () => {
  const root = project({ cases: { "LOG-001": { status: "passed" }, "UI-006": { status: "passed" }, "UI-007": { status: "passed" } } });
  writeFileSync(path.join(root, "tests/cases/flow.yaml"), `feature: Flow
cases:
  - id: UI-006
    type: ui
    needs:
      - case: LOG-001
        run: once
      - case: UI-007
        run: every
  - id: UI-007
    type: ui
    signed_in_as: customer
    login: saved
`);
  const r = await run(base(root, { env: "local", ids: ["UI-006"] }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  const seven = log(root).find((c) => c.id === "UI-007");
  assert.equal(seven.storageInOk, true, "the storage state reached UI-007");
  assert.equal(byId(r, "UI-006").status, "passed");
});

test("with every, each dependent gets its own values, and a repeat with --same-values gives each the same values again", async () => {
  const root = project({ cases: { "UI-A": { status: "passed" }, "UI-B": { status: "passed" }, "UI-N": { status: "passed" } } });
  writeFileSync(path.join(root, "tests/cases/seeds.yaml"), `feature: Seeds
cases:
  - id: UI-A
    type: ui
    needs:
      - case: UI-N
        run: every
  - id: UI-B
    type: ui
    needs:
      - case: UI-N
        run: every
  - id: UI-N
    type: ui
    data:
      email: random email
`);
  const first = await run(base(root, { env: "local", ids: ["UI-A", "UI-B"] }));
  assert.equal(first.code, 0, first.lines.join("\n"));
  const runs1 = log(root).filter((c) => c.id === "UI-N").map((c) => JSON.parse(c.data).email);
  assert.equal(runs1.length, 2);
  assert.notEqual(runs1[0], runs1[1], "two runs of the same case get different values");
  const before = log(root).length;
  const again = await run(base(root, { env: "local", ids: ["UI-A", "UI-B"], sameValues: path.basename(first.file) }));
  assert.equal(again.code, 0, again.lines.join("\n"));
  const runs2 = log(root).slice(before).filter((c) => c.id === "UI-N").map((c) => JSON.parse(c.data).email);
  assert.deepEqual(runs2, runs1, "the same values, dependent by dependent");
});

test("a case with rows runs once per row, with the row's values; it passes only when every row passes", async () => {
  const root = project({ cases: { "UI-R": { status: "passed" } } });
  writeFileSync(path.join(root, "tests/cases/rows.yaml"), `feature: Rows
cases:
  - id: UI-R
    type: ui
    data:
      email: random email
    rows:
      - qty: 1
      - qty: 2
`);
  const r = await run(base(root, { env: "local", ids: ["UI-R"] }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  const c = byId(r, "UI-R");
  assert.equal(c.status, "passed");
  assert.deepEqual(c.rows.map((x) => [x.row, x.status, x.data.qty]), [[1, "passed", 1], [2, "passed", 2]]);
  const calls = log(root).filter((x) => x.id === "UI-R").map((x) => JSON.parse(x.data).qty);
  assert.deepEqual(calls, [1, 2]);
});

test("one failing row makes the case fail, and the failed row is named by its number", async () => {
  const root = project({ cases: { "UI-R": { status: "passed", failWhen: { name: "qty", value: 2 }, message: "row broke" } } });
  writeFileSync(path.join(root, "tests/cases/rows.yaml"), `feature: Rows
cases:
  - id: UI-R
    type: ui
    rows:
      - qty: 1
      - qty: 2
`);
  const r = await run(base(root, { env: "local", ids: ["UI-R"] }));
  assert.equal(r.code, 1);
  const c = byId(r, "UI-R");
  assert.equal(c.status, "failed");
  assert.deepEqual(c.rows.map((x) => [x.row, x.status]), [[1, "passed"], [2, "failed"]]);
  assert.match(r.lines.join("\n"), /row 2/);
});

// ---- Round 3: the real Playwright's behaviour (recorded checks, colour codes, a missing browser, a timeout, evidence).
test("the checks a ui case records (checks.json) are the checks of the result, with expected and actual", async () => {
  const root = project({ cases: { "UI-004": { status: "failed", checks: [
    { name: "page title", expected: "All my orders", actual: "Orders", ok: false },
  ], message: "x" } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004"] }));
  assert.equal(r.code, 1);
  const c = byId(r, "UI-004");
  assert.deepEqual(c.checks.map((x) => [x.name, x.expected, x.actual, x.ok]), [["page title", "All my orders", "Orders", false]]);
  assert.match(r.lines.join("\n"), /page title: expected "All my orders", got "Orders"/);
});

test("a passed ui case with no recorded check is an error, never passed", async () => {
  const root = project({ cases: { "UI-004": { status: "passed", checks: [] } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004"] }));
  assert.equal(r.code, 1);
  assert.equal(byId(r, "UI-004").status, "error");
  assert.match(byId(r, "UI-004").message, /made no checks/);
});

test("terminal colour codes are removed from Playwright's messages", async () => {
  const root = project({ cases: { "UI-004": { status: "failed", message: "\u001b[31mTimeout 30000ms exceeded\u001b[39m" } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004"] }));
  assert.equal(byId(r, "UI-004").message, "Timeout 30000ms exceeded");
  assert.ok(!r.lines.join("\n").includes("\u001b"), "no colour code in the output");
});

test("a missing browser is an error that says how to install it, not a failed check", async () => {
  const root = project({ cases: { "UI-004": { status: "failed", message: "browserType.launch: Executable doesn't exist at /x/chrome" } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004"] }));
  assert.equal(byId(r, "UI-004").status, "error");
  assert.match(byId(r, "UI-004").message, /npx playwright install chromium/);
});

test("a ui case that runs past the time limit is an error that says so", async () => {
  const root = project({ cases: { "UI-004": { status: "passed", hang: true } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004"], timeout: 1500 }));
  assert.equal(byId(r, "UI-004").status, "error");
  assert.match(byId(r, "UI-004").message, /stopped after/);
});

test("a failed ui case keeps its screenshot beside the run's JSON, with the page, failed requests and console errors (secrets hidden)", async () => {
  const root = project({ cases: { "UI-EV": { status: "failed", checks: [{ name: "title", expected: "A", actual: "B", ok: false }], evidence: {
    page: "http://127.0.0.1:9/orders?token=" + PASSWORD,
    failed_requests: [{ method: "GET", url: "http://127.0.0.1:9/orders", status: 500 }],
    console_errors: ["Uncaught " + PASSWORD],
  } } } });
  writeFileSync(path.join(root, "tests/cases/ev.yaml"), `feature: Ev
cases:
  - id: UI-EV
    type: ui
    data:
      password: $${SECRET_ENV}
`);
  const r = await run(base(root, { env: "local", ids: ["UI-EV"] }));
  const c = byId(r, "UI-EV");
  assert.equal(c.evidence.failed_requests[0].status, 500);
  assert.equal(c.evidence.page.includes(PASSWORD), false, "the page address hides its secret");
  assert.match(c.evidence.screenshot, /\.png$/);
  const shot = path.join(path.dirname(r.file), c.evidence.screenshot);
  assert.equal(fs.existsSync(shot), true, "the screenshot is beside the run's JSON");
  const text = fs.readFileSync(r.file, "utf8") + r.lines.join("\n");
  assert.equal(text.includes(PASSWORD) || text.includes(COOKIE), false);
  assert.match(c.evidence.console_errors[0], /^Uncaught \.+$/);
  assert.equal(fs.existsSync(path.join(root, "test-results")), false, "nothing is written in the project for the evidence");
});

test("a passed ui case keeps no evidence", async () => {
  const root = project({ cases: { "UI-004": { status: "passed", checks: [{ name: "title", expected: "A", actual: "A", ok: true }] } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004"] }));
  assert.equal(byId(r, "UI-004").evidence, null);
});

test("Playwright writes its output into the run's private folder, not into the project", async () => {
  const root = project({ cases: { "UI-004": { status: "passed", checks: [{ name: "t", expected: 1, actual: 1, ok: true }] } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004"] }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  const out = log(root)[0].args.find((a) => a.startsWith("--output="));
  assert.ok(out, "an --output argument is given");
  const dir = out.slice("--output=".length);
  assert.equal(dir.startsWith(root + path.sep), false, "not in the project");
  assert.equal(path.basename(path.dirname(dir)).startsWith("tests-run-"), true, "in the run's private folder");
  assert.equal(fs.existsSync(path.join(root, "test-results")), false);
});

test("a timed-out run stops the browser-like child of Playwright too: nothing stays running", async () => {
  const root = project({ cases: { "UI-004": { status: "passed", hang: true, grandchild: true } } });
  const r = await run(base(root, { env: "local", ids: ["UI-004"], timeout: 1500 }));
  assert.equal(byId(r, "UI-004").status, "error");
  const pid = Number(fs.readFileSync(path.join(root, "grand.pid"), "utf8"));
  assert.ok(pid > 0);
  let alive = true;
  for (let i = 0; i < 50 && alive; i++) {
    try { process.kill(pid, 0); await new Promise((res) => setTimeout(res, 100)); } catch { alive = false; }
  }
  assert.equal(alive, false, "the child of Playwright is gone");
});

test("--events: a start with the order, a running and an end state for each case, and the end with the code and file", async () => {
  const root = project({ cases: { "LOG-001": { status: "passed" }, "UI-002": { status: "failed", message: "x" } } });
  const events = [];
  const r = await run(base(root, { env: "local", ids: ["LOG-001", "UI-002"], onEvent: (e) => events.push(e) }));
  assert.equal(r.code, 1);
  assert.deepEqual(events[0], { event: "start", total: 2, order: ["LOG-001", "UI-002"] });
  const states = events.filter((e) => e.event === "case").map((e) => [e.id, e.state]);
  assert.deepEqual(states, [["LOG-001", "running"], ["LOG-001", "passed"], ["UI-002", "running"], ["UI-002", "failed"]]);
  assert.ok(events.every((e) => typeof (e.ms ?? 0) === "number"));
});

/** A project without its own Playwright, and a folder that stands for the one installed for the whole computer. */
function globalOne(root) {
  const global = fs.mkdtempSync(path.join(SCRATCH, "global-")), pkg = path.join(global, "@playwright/test");
  fs.rmSync(path.join(root, "node_modules"), { recursive: true, force: true });
  fs.mkdirSync(pkg, { recursive: true });
  writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ version: "1.65.2" }));
  writeFileSync(path.join(pkg, "cli.js"), FAKE.replace("const args", "fs.writeFileSync('node-path.txt', process.env.NODE_PATH ?? '');\nconst args"));
  return global;
}

test("without its own, the project's UI cases run with the computer's Playwright, found with NODE_PATH", async () => {
  const root = project({ cases: { "LOG-001": { status: "passed" } } }), global = globalOne(root);
  const r = await run(base(root, { env: "local", ids: ["LOG-001"], playwright: { roots: [global] } }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  assert.equal(fs.readFileSync(path.join(root, "node-path.txt"), "utf8"), global);
  assert.equal(process.env.NODE_PATH ?? "", "", "NODE_PATH is for that program only");
  assert.equal(fs.existsSync(path.join(root, "node_modules")), false);
});

test("a project with \"type\": \"module\" can't use it, and the message says what to do", async () => {
  const root = project({ cases: {} }), global = globalOne(root);
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ type: "module" }));
  writeFileSync(path.join(root, "pnpm-lock.yaml"), "");
  const r = await run(base(root, { env: "local", ids: ["UI-004"], playwright: { roots: [global] } }));
  assert.equal(r.code, 2);
  assert.match(byId(r, "UI-004").message, /"type": "module".*Add it with: pnpm add -D @playwright\/test\. Nothing was installed\./s);
});

test("a failed ui case keeps its whole output: what the test did, the failed request and the console, with secrets as dots", async () => {
  const root = project({ cases: { "UI-EV": { status: "failed", checks: [{ name: "title", expected: "A", actual: "B", ok: false }], evidence: {
    page: "http://127.0.0.1:9/orders?token=" + PASSWORD,
    failed_requests: [{ method: "POST", url: "http://127.0.0.1:9/orders", status: 500 }],
    console_errors: ["Uncaught " + PASSWORD],
  } } } });
  writeFileSync(path.join(root, "tests/cases/ev.yaml"), `feature: Ev
cases:
  - id: UI-EV
    type: ui
    data:
      password: $${SECRET_ENV}
`);
  const r = await run(base(root, { env: "local", ids: ["UI-EV"] }));
  const c = byId(r, "UI-EV");
  const outputs = `${path.dirname(r.file)}.outputs`;
  assert.equal(c.output.file, path.join(path.basename(r.file, ".json"), "UI-EV.log"));
  const text = fs.readFileSync(path.join(outputs, c.output.file), "utf8"), lines = text.trimEnd().split("\n");
  assert.equal(lines[0], "playwright test --grep UI-EV   case UI-EV");
  assert.equal(c.output.lines, lines.length);
  for (const l of ['✕ title: expected "A", got "B"', "→ POST http://127.0.0.1:9/orders", "← 500 POST http://127.0.0.1:9/orders"]) assert.ok(lines.includes(l), `${l}\n---\n${text}`);
  assert.ok(lines.some((l) => /^console error: Uncaught \.+$/.test(l)), text);
  assert.match(lines.at(-1), /^Playwright ended with code \d+$/);
  assert.ok(c.output.first >= 2 && c.output.errors.some((e) => e.kind === "answer") && c.output.errors.some((e) => e.kind === "console"));
  const whole = fs.readFileSync(path.join(outputs, r.result.output.file), "utf8");
  assert.ok(whole.includes("case UI-EV"));
  assert.equal((text + whole).includes(PASSWORD) || (text + whole).includes(COOKIE), false, "no secret value in a kept output");
});

// ---------------------------------------------------------------- one sign-in for a run (the real k6, the fake playwright)

const K6 = process.env.TESTS_K6 ?? "k6";
const NO_K6 = spawnSync(K6, ["version"], { stdio: "ignore" }).status === 0 ? false : `k6 is not installed (tried "${K6}")`;

/**
 * A shop that keeps one session per user, as a server: every POST /auth/login ends the session before it. The page
 * login of the fake playwright stands for the session the cookie COOKIE belongs to.
 */
async function sharedProject(answers, { take = "sid: cookie.sid" } = {}) {
  const state = { logins: 0, session: COOKIE };
  const server = http.createServer((req, res) => {
    const send = (code, data, more = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...more }); res.end(JSON.stringify(data)); };
    req.resume();
    req.on("end", () => {
      if (req.method === "POST" && req.url === "/auth/login") {
        state.logins++;
        state.session = `by-request-${state.logins}-abcdef`;
        return send(200, { token: state.session }, { "Set-Cookie": `sid=${state.session}; Path=/` });
      }
      if (req.url === "/me") return String(req.headers.cookie ?? "") === `sid=${state.session}` ? send(200, { user: "ana" }) : send(401, { error: "signed out" });
      return send(404, {});
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const root = project(answers), api = `http://127.0.0.1:${server.address().port}`;
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("tests/config.yaml", `environments:
  local:
    ui: http://127.0.0.1:9
    api: ${api}
sign_ins:
  customer:
    request: POST /auth/login
    body:
      email: ana@example.com
      password: $${SECRET_ENV}
    take:
      ${take}
    send:
      Cookie: sid={sid}
    ui_case: LOG-001
`);
  write("tests/cases/api.yaml", `feature: Account
cases:
  - id: API-1
    title: Who am I
    type: api
    script: tests/api/me.js
    signed_in_as: customer
  - id: API-2
    title: Who am I, again
    type: api
    script: tests/api/me.js
    signed_in_as: customer
  - id: API-3
    title: Who am I, after my own login
    type: api
    script: tests/api/me.js
    signed_in_as: customer
    login: fresh
`);
  write("tests/lib/case.js", fs.readFileSync(path.join(HERE, "lib", "case.js"), "utf8"));
  write("tests/api/me.js", `import http from "k6/http";
import { cases, expect, API } from "../lib/case.js";
export { options } from "../lib/case.js";
const me = ({ me }) => { const r = http.get(\`\${API}/me\`, me); expect(1, { status: [r.status, 200] }); };
export default cases({ "API-1": me, "API-2": me, "API-3": me });
`);
  return { root, state, close: () => new Promise((resolve) => server.close(resolve)) };
}
const PASS = { cases: { "LOG-001": { status: "passed" }, "UI-002": { status: "passed" } } };

test("one sign-in for a run: the page logs in once, and the saved API cases use its cookies with no request", { skip: NO_K6, timeout: 60_000 }, async () => {
  const p = await sharedProject(PASS);
  try {
    const r = await run(base(p.root, { env: "local", ids: ["API-1", "UI-002", "API-2"] }));
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.equal(p.state.logins, 0, "no sign-in request was sent");
    assert.deepEqual(log(p.root).map((c) => c.id), ["LOG-001", "UI-002"], "the page logged in once, before the first case");
    for (const id of ["API-1", "API-2"]) {
      assert.equal(byId(r, id).status, "passed");
      assert.deepEqual(byId(r, id).signed_in, { as: "customer", login: "saved", via: "LOG-001" });
    }
    assert.ok(!JSON.stringify(r.result).includes(COOKIE) && !r.lines.join("\n").includes(COOKIE), "the cookie is dots in the result");
  } finally { await p.close(); }
});

test("one sign-in for a run: the login page case in the run is enough, also after the API cases in the order", { skip: NO_K6, timeout: 60_000 }, async () => {
  const p = await sharedProject(PASS);
  try {
    const r = await run(base(p.root, { env: "local", ids: ["API-1", "LOG-001"] }));
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.equal(p.state.logins, 0);
    assert.deepEqual(log(p.root).map((c) => c.id), ["LOG-001"], "it ran once, as the sign-in and as the case");
  } finally { await p.close(); }
});

test("without the page login in the run, the request signs in once as before; a fresh login signs in by itself", { skip: NO_K6, timeout: 60_000 }, async () => {
  const p = await sharedProject(PASS);
  try {
    let r = await run(base(p.root, { env: "local", ids: ["API-1", "API-2"] }));
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.equal(p.state.logins, 1, "one request for both cases");
    assert.equal(log(p.root).length, 0, "the page was not opened");
    assert.equal(byId(r, "API-1").signed_in.via, "request");
    // A fresh login is as it always was: its own request, also in a run that shares the page login.
    p.state.logins = 0;
    r = await run(base(p.root, { env: "local", ids: ["UI-002", "API-3"] }));
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.equal(p.state.logins, 1);
    assert.deepEqual(byId(r, "API-3").signed_in, { as: "customer", login: "fresh", via: "request" });
  } finally { await p.close(); }
});

test("a sign-in that takes something else than cookies is not shared: request and page each sign in", { skip: NO_K6, timeout: 60_000 }, async () => {
  const p = await sharedProject(PASS, { take: "sid: body.token" });
  try {
    const r = await run(base(p.root, { env: "local", ids: ["UI-002", "API-1"] }));
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.equal(p.state.logins, 1);
    assert.equal(byId(r, "API-1").signed_in.via, "request");
  } finally { await p.close(); }
});

test("when the one login fails, the API cases that share it are blocked by it, not failed", { skip: NO_K6, timeout: 60_000 }, async () => {
  const p = await sharedProject({ cases: { "LOG-001": { status: "failed", message: "no welcome" }, "UI-002": { status: "passed" } } });
  try {
    const r = await run(base(p.root, { env: "local", ids: ["API-1", "UI-002"] }));
    assert.equal(r.code, 1);
    assert.equal(p.state.logins, 0, "nothing was sent in its place");
    for (const id of ["API-1", "UI-002"]) {
      assert.equal(byId(r, id).status, "blocked");
      assert.equal(byId(r, id).cause, "LOG-001");
    }
    assert.match(byId(r, "API-1").message, /sign-in customer needs LOG-001, which did not pass/);
  } finally { await p.close(); }
});

test("a fresh login of a shared sign-in runs after the cases that share the login, so it does not end their session", { skip: NO_K6, timeout: 60_000 }, async () => {
  const p = await sharedProject(PASS);
  try {
    // API-3 signs in by itself: asked for first, it still runs last, and API-1 and API-2 keep the session of the page.
    const r = await run(base(p.root, { env: "local", ids: ["API-3", "API-1", "UI-002", "API-2"] }));
    assert.equal(r.code, 0, r.lines.join("\n"));
    assert.equal(p.state.logins, 1, "only the fresh login sent a request");
    const ran = r.result.cases.map((c) => c.id);
    assert.equal(ran.at(-1), "API-3", ran.join(" "));
    for (const id of ["API-1", "API-2", "API-3"]) assert.equal(byId(r, id).status, "passed");
  } finally { await p.close(); }
});
