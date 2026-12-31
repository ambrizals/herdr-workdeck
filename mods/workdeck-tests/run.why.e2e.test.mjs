// End to end, with the real k6 and a local API: a run in which cases fail in different ways keeps the whole output of
// each, `tests why` explains each in words, and a secret is dots in everything kept and printed. Skipped without k6.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { run } from "./run.mjs";
import { outputsDirOf } from "./output.mjs";
import { errorLines, linesOf } from "./output-model.js";
import { groupsOf, sentText } from "./send-model.js";
import { runDetail } from "./runs.mjs";

const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const K6 = process.env.TESTS_K6 ?? "k6";
const SKIP = spawnSync(K6, ["version"], { stdio: "ignore" }).status === 0 ? false : `k6 is not installed (tried "${K6}"); set TESTS_K6 to its path`;
const PASSWORD = "pw-Very-Secret-77", TOKEN = "tok-Very-Secret-88", SECRET_ENV = "TEST_WHY_PASSWORD";
let server, port, deadPort, tmp, root, dataDir, first;

const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const cli = (...args) => spawnSync(process.execPath, [path.join(HERE, "tests.mjs"), ...args, "--data", dataDir], { cwd: root, encoding: "utf8", env: { ...process.env, TESTS_KEYCHAIN: "/usr/bin/false", TESTS_COMMAND: "tests" } });
const everyFile = (dir, out = []) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, f.name); if (f.isDirectory()) everyFile(p, out); else out.push(p); } return out; };

before(async () => {
  if (SKIP) return;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-why-")));
  fs.writeFileSync(path.join(tmp, "no-keychain.sh"), "#!/bin/sh\nexit 44\n", { mode: 0o755 });
  await new Promise((resolve) => {
    server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => {
        const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
        if (req.url === "/login") return JSON.parse(body || "{}").password === PASSWORD ? send(200, { token: TOKEN }) : send(401, { error: "bad login" });
        if (req.url === "/total") return send(200, { total: 100000 });
        if (req.url === "/me") return send(200, { token: req.headers.authorization });
        if (req.url === "/slow") return setTimeout(() => send(200, {}), 3000);
        send(404, { error: "not found" });
      });
    });
    server.listen(0, "127.0.0.1", () => { port = server.address().port; resolve(); });
  });
  // A port nothing listens on: taken and given back.
  await new Promise((resolve) => { const s = http.createServer(); s.listen(0, "127.0.0.1", () => { deadPort = s.address().port; s.close(resolve); }); });
  root = path.join(tmp, "shop");
  dataDir = path.join(tmp, "data", "shop");
  write("tests/config.yaml", `environments:
  local:
    api: http://127.0.0.1:${port}
    apis:
      off: http://127.0.0.1:${deadPort}
sign_ins:
  customer:
    request: POST /login
    body:
      password: $${SECRET_ENV}
    take:
      token: body.token
    send:
      Authorization: Bearer {token}
`);
  write("tests/lib/case.js", fs.readFileSync(path.join(HERE, "lib", "case.js"), "utf8"));
  write("tests/api/why.js", `import http from "k6/http";
import { cases, expect, API, APIS } from "../lib/case.js";
export { options } from "../lib/case.js";
export default cases({
  "WHY-001": () => {
    const r = http.get(\`\${API}/total\`);
    console.log("the total came as " + r.body);
    expect(1, { status: [r.status, 200] });
    expect(2, { total: [r.json("total"), 90000] });
  },
  "WHY-002": () => {
    const order = undefined;
    expect(1, { id: [order.id, 1] });
  },
  "WHY-003": () => {
    const r = http.get(\`\${APIS.off}/orders\`);
    expect(1, { status: [r.status, 200] });
  },
  "WHY-004": () => {
    const r = http.get(\`\${API}/slow\`, { timeout: "1s" });
    expect(1, { status: [r.status, 200] });
  },
  "WHY-005": ({ me }) => {
    const r = http.get(\`\${API}/me\`, me);
    console.log("signed in with " + r.json("token"));
    console.error("the password is not ${PASSWORD}?");
    expect(1, { token: [r.json("token"), "none"] });
  },
  "WHY-006": () => {
    expect(1, { status: [http.get(\`\${API}/total\`).status, 200] });
  },
});
`);
  write("tests/cases/why.yaml", `feature: Why
cases:
  - id: WHY-001
    title: The total with a coupon
    type: api
    script: tests/api/why.js
    steps:
      - do: ask for the total
        expect:
          - the answer is 200
      - do: read the total
        expect:
          - it is 90000
  - id: WHY-002
    title: A test that breaks
    type: api
    script: tests/api/why.js
  - id: WHY-003
    title: An API that is off
    type: api
    script: tests/api/why.js
  - id: WHY-004
    title: An answer that comes too late
    type: api
    script: tests/api/why.js
  - id: WHY-005
    title: Who is signed in
    type: api
    signed_in_as: customer
    script: tests/api/why.js
  - id: WHY-006
    title: One that passes
    type: api
    script: tests/api/why.js
`);
  process.env[SECRET_ENV] = PASSWORD;
  first = await run({ root, here: HERE, dataDir, keychain: path.join(tmp, "no-keychain.sh"), k6: K6, env: "local" });
  if (first.code === 2) console.log(first.lines.join("\n"));
});
after(() => {
  delete process.env[SECRET_ENV];
  server?.close();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const caseOf = (id) => first.result.cases.find((c) => c.id === id);
const kept = (id) => fs.readFileSync(path.join(outputsDirOf(dataDir), caseOf(id).output.file), "utf8");

test("a failing run keeps the whole output of every case and of the run", { skip: SKIP, timeout: 120_000 }, () => {
  assert.equal(first.code, 1);
  assert.deepEqual(first.result.cases.map((c) => [c.id, c.status]), [["WHY-001", "failed"], ["WHY-002", "error"], ["WHY-003", "failed"], ["WHY-004", "failed"], ["WHY-005", "failed"], ["WHY-006", "passed"]]);
  const folder = path.join(outputsDirOf(dataDir), first.file ? path.basename(first.file, ".json") : fs.readdirSync(outputsDirOf(dataDir))[0]);
  assert.deepEqual(fs.readdirSync(folder).sort(), ["WHY-001.log", "WHY-002.log", "WHY-003.log", "WHY-004.log", "WHY-005.log", "WHY-006.log", "run.log"]);
  for (const c of first.result.cases) {
    const text = kept(c.id), lines = linesOf(text);
    assert.equal(lines[0], `k6 run tests/api/why.js   case ${c.id}`);
    assert.equal(c.output.lines, lines.length, "the result says how many lines were kept");
    assert.equal(c.output.cut, false);
    assert.ok(lines.length > 15, "all of it: k6's own summary too, not the last lines");
    assert.match(lines.at(-1), /^k6 ended with code \d+$/);
    assert.equal(c.output.first, errorLines(lines)[0]?.n ?? null);
    assert.match(c.at, /^\d{4}-\d\d-\d\dT/, "when the case began, for the lines of a service from that moment");
  }
  assert.equal(caseOf("WHY-006").output.first, null, "a passed case has no error line");
  assert.ok(kept("WHY-001").includes("printed: the total came as {\"total\":100000}"), "what the script printed");
  assert.ok(kept("WHY-001").includes("✓ step 1: status") && kept("WHY-001").includes("✕ step 2: total: expected 90000, got 100000"));
  assert.ok(kept("WHY-002").includes("  at WHY-002 (tests/api/why.js:13:"), "the stack, with the file named from the project");
  assert.match(kept("WHY-003"), /warning: Request Failed: Get "http:\/\/127\.0\.0\.1:\d+\/orders": .*connection refused/);
  assert.match(kept("WHY-004"), /warning: Request Failed: Get "http:\/\/127\.0\.0\.1:\d+\/slow": request timeout/);
  const whole = fs.readFileSync(path.join(folder, "run.log"), "utf8");
  for (const c of first.result.cases) assert.ok(whole.includes(`case ${c.id}`), `the run's output has ${c.id}`);
  assert.equal(first.result.output.file, path.join(path.basename(folder), "run.log"));
  // The tab reads the files by the paths the detail of the run gives.
  const d = runDetail(dataDir, path.basename(folder) + ".json");
  assert.equal(d.cases[0].output.path, path.join(folder, "WHY-001.log"));
  assert.equal(d.output.path, path.join(folder, "run.log"));
});

test("where it happened is the line of the test file", { skip: SKIP }, () => {
  assert.equal(caseOf("WHY-001").where, "tests/api/why.js:9");
  assert.equal(caseOf("WHY-002").where, "tests/api/why.js:13");
  assert.equal(caseOf("WHY-006").where ?? null, null);
});

test("tests why explains each kind in words, and prints the whole output", { skip: SKIP, timeout: 60_000 }, () => {
  const all = cli("why");
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /: 5 of 6 did not pass\./);
  assert.match(all.stdout, /WHY-001 {2}failed {3}Step 2 did not pass: total was 100000, not 90000\./);
  assert.match(all.stdout, /WHY-002 {2}error {4}WHY-002: the test itself broke\./);
  assert.match(all.stdout, new RegExp(`WHY-003  failed   WHY-003: nothing answers at :${deadPort}\\.`));
  assert.match(all.stdout, /WHY-004 {2}failed {3}WHY-004: GET \/slow did not answer in time\./);

  const one = cli("why", "WHY-001").stdout;
  for (const part of ["WHY-001  The total with a coupon   failed in the run of", "The step: read the total. It was 100000; the case expects 90000.", "Kind         A check failed", "This is about your app", "  expected   90000", "  got        100000",
    "First error  line ", "Where        tests/api/why.js:9", "tests why WHY-001 --run "]) assert.ok(one.includes(part), `${part}\n---\n${one}`);
  const broke = cli("why", "WHY-002").stdout;
  assert.match(broke, /Kind {9}The test itself broke/);
  assert.match(broke, /This says nothing about your app yet\./);
  assert.match(broke, /Try {10}Fix the test file tests\/api\/why\.js, line 13\./);
  const off = cli("why", "WHY-003").stdout;
  assert.match(off, /Kind {9}Nothing answers/);
  assert.match(off, /The connection was refused, so the API is not running there\. Startup has no step on local\./);
  assert.match(cli("why", "WHY-004").stdout, /Kind {9}Too slow/);

  const out = cli("why", "WHY-001", "--output");
  assert.equal(out.stdout, kept("WHY-001"), "every kept line, and nothing else");
  assert.equal(cli("why", "--output").stdout, fs.readFileSync(path.join(outputsDirOf(dataDir), first.result.output.file), "utf8"));
  const j = JSON.parse(cli("why", "WHY-003", "--json").stdout);
  assert.equal(j.kind, "no_answer");
  assert.match(j.try, /Startup/);
  assert.equal(j.output.lines, linesOf(kept("WHY-003")).length);
  const passed = cli("why", "WHY-006");
  assert.equal(passed.status, 0);
  assert.match(passed.stdout, /passed/);
  assert.equal(cli("why", "WHY-999").status, 2);
});

test("no password or token is in an output that was kept, in what tests why prints, or in what is sent", { skip: SKIP, timeout: 60_000 }, () => {
  assert.equal(caseOf("WHY-005").status, "failed", "the case did sign in, and its check saw the token");
  const files = [...everyFile(outputsDirOf(dataDir)), ...everyFile(dataDir)];
  assert.ok(files.length >= 8);
  for (const f of files) { const t = fs.readFileSync(f, "utf8"); assert.ok(!t.includes(PASSWORD) && !t.includes(TOKEN), `no secret value in ${path.basename(f)}`); }
  const text = kept("WHY-005");
  assert.match(text, /printed: signed in with Bearer \.{8}/, "the token the script printed is dots");
  assert.match(text, /printed error: the password is not \.{8}\?/);
  assert.match(text, /✕ step 1: token: expected "none", got "Bearer \.{8}"/);
  for (const args of [["why"], ["why", "WHY-005"], ["why", "WHY-005", "--output"], ["why", "WHY-005", "--json"], ["why", "--output"], ["why", "--json"]]) {
    const r = cli(...args);
    assert.ok(r.stdout.length > 50 && !r.stdout.includes(PASSWORD) && !r.stdout.includes(TOKEN) && !r.stderr.includes(PASSWORD), args.join(" "));
  }
  // What an agent would get about all of them, made from the result: names and what Tests saw, with the dots.
  const bad = first.result.cases.filter((c) => c.status !== "passed");
  const headlines = JSON.parse(cli("why", "--json").stdout).cases;
  const sent = sentText({ mode: "fix", command: "tests", folder: root, run: "x.json", environment: "local", cases: bad.map((c) => ({ id: c.id, title: c.title, headline: headlines.find((h) => h.id === c.id).headline })), groups: groupsOf(bad) });
  assert.ok(!sent.includes(PASSWORD) && !sent.includes(TOKEN));
  const alone = sentText({ mode: "explain", command: "tests", folder: root, run: "x.json", cases: [{ id: "WHY-005", title: "Who is signed in", headline: headlines.find((h) => h.id === "WHY-005").headline }] });
  assert.match(alone, /Tests saw: {2}Step 1 did not pass: token was "Bearer \.{8}", not "none"\./);
});

test("a later run in which the case passes is the Before of the next failure", { skip: SKIP, timeout: 120_000 }, async () => {
  write("tests/api/why.js", fs.readFileSync(path.join(root, "tests/api/why.js"), "utf8").replace('expect(1, { id: [order.id, 1] });', 'expect(1, { id: [1, 1] });'));
  const second = await run({ root, here: HERE, dataDir, keychain: path.join(tmp, "no-keychain.sh"), k6: K6, env: "local", ids: ["WHY-002"] });
  assert.equal(second.code, 0);
  write("tests/api/why.js", fs.readFileSync(path.join(root, "tests/api/why.js"), "utf8").replace('expect(1, { id: [1, 1] });', 'expect(1, { id: [2, 1] });'));
  const third = await run({ root, here: HERE, dataDir, keychain: path.join(tmp, "no-keychain.sh"), k6: K6, env: "local", ids: ["WHY-002"] });
  assert.equal(third.code, 1);
  const why = cli("why", "WHY-002");
  assert.match(why.stdout, /A check did not pass: id was 2, not 1\.|Step 1 did not pass: id was 2, not 1\./);
  assert.match(why.stdout, /Before {7}passed in the run \d{4}-/);
  assert.equal(fs.readdirSync(outputsDirOf(dataDir)).length, 3, "each run has its own folder of outputs");
});
