// The state command: no request, no secret read, 200 cases quickly; and the JSON commands (save, add, remove, new-feature,
// confirm) through the real command with JSON on standard input.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { projectState } from "./state.mjs";
import { sha } from "./save.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TESTS = path.join(HERE, "tests.mjs");

function project(files, { api = "http://127.0.0.1:9" } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "state-")));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("tests/config.yaml", `environments:\n  local:\n    ui: http://127.0.0.1:9\n    api: ${api}\n  production:\n    ui: https://shop.example.com\n    api: https://api.example.com\n    run: never\nsign_ins:\n  customer:\n    request: POST /auth/login\n    body:\n      password: $CUSTOMER_PASSWORD\n    take:\n      token: body.token\n    send:\n      Authorization: Bearer {token}\n    ui_case: LOG-1\n`);
  write("tests/api/o.js", "export default () => {};\n");
  write("tests/lib/case.js", "export {};\n");
  write("tests/ui/shop.spec.js", "test('LOG-1 signs in', () => {});\n");
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  return root;
}
const cleanup = (...dirs) => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); };

function cli(root, command, input = null, extraEnv = {}) {
  const r = spawnSync(process.execPath, [TESTS, command], {
    cwd: root, input: input === null ? "" : JSON.stringify(input), encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: process.env.HOME, TESTS_DATA: path.join(root, "..", `${path.basename(root)}-results`), ...extraEnv },
  });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* not JSON */ }
  return { code: r.status, stdout: r.stdout, json, stderr: r.stderr };
}

test("each case says which programs its run uses, needs and the signing ui case included", () => {
  const root = project({
    "tests/cases/o.yaml": "feature: O\ncases:\n  - id: A-1\n    type: api\n    script: tests/api/o.js\n  - id: LOG-1\n    type: ui\n  - id: A-2\n    type: api\n    script: tests/api/o.js\n    needs:\n      - case: LOG-1\n  - id: U-1\n    type: ui\n    signed_in_as: customer\n",
  });
  const s = projectState(root, { dataDir: null, k6: false });
  assert.deepEqual(Object.fromEntries(s.cases.map((c) => [c.id, c.tools])), { "A-1": ["k6"], "LOG-1": ["playwright"], "A-2": ["k6", "playwright"], "U-1": ["playwright"] });
  cleanup(root);
});

test("state of a folder with no tests/config.yaml is { empty: true }", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "state-empty-")));
  const r = cli(root, "state");
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(r.json, { empty: true });
  cleanup(root);
});

test("state sends no request and reads no secret (a counting server, and a Keychain program that records its calls)", async () => {
  let requests = 0;
  const server = http.createServer((req, res) => { requests++; res.end("{}"); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  const root = project({ "tests/cases/a.yaml": "feature: A\ncases:\n  - id: A-1\n    type: api\n    script: tests/api/o.js\n    signed_in_as: customer\n    data:\n      password: $CUSTOMER_PASSWORD\n" }, { api: `http://127.0.0.1:${port}` });
  const log = path.join(root, "..", `${path.basename(root)}-keychain.log`);
  const keychain = path.join(root, "..", `${path.basename(root)}-keychain.sh`);
  fs.writeFileSync(keychain, `#!/bin/sh\necho "$@" >> "${log}"\nexit 44\n`, { mode: 0o755 });
  const prev = process.env.CUSTOMER_PASSWORD;
  delete process.env.CUSTOMER_PASSWORD;
  try {
    const dataDir = path.join(root, "..", `${path.basename(root)}-results`);
    const s = projectState(root, { dataDir, k6: true });
    assert.equal(s.empty, false);
    assert.equal(requests, 0, "no request was sent");
    assert.equal(fs.existsSync(log), false, "the Keychain program was not called");
    const r = cli(root, "state", null, { TESTS_KEYCHAIN: keychain });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(requests, 0, "the command sent no request either");
    assert.equal(fs.existsSync(log), false, "the command did not call the Keychain");
    assert.equal(r.json.empty, false, "the command answers with the project");
  } finally {
    if (prev !== undefined) process.env.CUSTOMER_PASSWORD = prev;
    server.close();
    cleanup(root, keychain, log);
  }
});

test("state has every field the screen needs, with the last result and the confirmation of each case", () => {
  const root = project({
    "tests/cases/a.yaml": "feature: A\ncases:\n  - id: A-1\n    title: One\n    description: Text about one.\n    type: api\n    script: tests/api/o.js\n    steps:\n      - do: GET /x\n        expect:\n          - status equals 200\n",
    "tests/cases/b.yaml": "feature: B\ncases:\n  - id: LOG-1\n    title: Sign in\n    type: ui\n",
  });
  const dataDir = path.join(root, "..", `${path.basename(root)}-results`);
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, "2026-01-01T00-00-00-000Z_local_aaaa.json"), JSON.stringify({
    started: "2026-01-01T00:00:00.000Z", cases: [{ id: "A-1", status: "failed", duration_ms: 12, cause: null, message: null, checks: [{ name: "status", expected: 201, actual: 500, ok: false }, { name: "ok", expected: 1, actual: 1, ok: true }] }],
  }));
  const s = projectState(root, { dataDir, k6: false });
  assert.equal(s.project, path.basename(root));
  assert.deepEqual(s.problems, []);
  assert.deepEqual(s.environments.map((e) => [e.name, e.allowed, e.why]), [["local", true, null], ["production", false, "production is marked run: never"]]);
  assert.deepEqual(s.sign_ins, ["customer"]);
  assert.equal(s.tools.k6, false);
  assert.equal(s.tools.playwright, false);
  const a = s.cases.find((c) => c.id === "A-1");
  assert.equal(a.description, "Text about one.");
  assert.equal(a.script.path, "tests/api/o.js");
  assert.match(a.script.text, /export default/);
  assert.equal(a.confirmation, "unconfirmed");
  assert.equal(a.last.status, "failed");
  assert.deepEqual(a.last.failed_checks, [{ name: "status", expected: 201, actual: 500 }]);
  assert.equal(a.last.when, "2026-01-01T00:00:00.000Z");
  const l = s.cases.find((c) => c.id === "LOG-1");
  assert.equal(l.script.path, "tests/ui/shop.spec.js");
  assert.equal(l.last, null);
  const fa = s.features.find((f) => f.feature === "A");
  assert.equal(fa.sha, sha(fs.readFileSync(path.join(root, "tests/cases/a.yaml"), "utf8")));
  cleanup(root, dataDir);
});

test("a script over 200 KB is cut and says so", () => {
  const root = project({ "tests/cases/a.yaml": "feature: A\ncases:\n  - id: A-1\n    type: api\n    script: tests/api/big.js\n" });
  fs.writeFileSync(path.join(root, "tests/api/big.js"), "x".repeat(250 * 1024));
  const s = projectState(root, { dataDir: null, k6: false });
  assert.equal(s.cases[0].script.truncated, true);
  assert.equal(Buffer.byteLength(s.cases[0].script.text), 200 * 1024);
  cleanup(root);
});

test("state of 200 cases in 4 features takes well under half a second", () => {
  const files = {};
  for (let f = 0; f < 4; f++) {
    let text = `feature: Feature ${f}\ncases:\n`;
    for (let i = 0; i < 50; i++) {
      text += `  - id: F${f}-${String(i).padStart(3, "0")}\n    title: Case ${i} of feature ${f}\n    type: api\n    script: tests/api/o.js\n    data:\n      name: random full_name\n      qty: random int 1 5\n    steps:\n      - do: POST /orders with {name}\n        expect:\n          - status equals 201\n          - body.name equals {name}\n`;
    }
    files[`tests/cases/f${f}.yaml`] = text;
  }
  const root = project(files);
  const dataDir = path.join(root, "..", `${path.basename(root)}-results`);
  projectState(root, { dataDir, k6: true });
  const t0 = performance.now();
  const s = projectState(root, { dataDir, k6: true });
  const ms = performance.now() - t0;
  console.log(`state of 200 cases: ${ms.toFixed(1)} ms`);
  assert.equal(s.cases.length, 200);
  assert.ok(ms < 500, `took ${ms} ms`);
  cleanup(root);
});

test("the JSON commands: save, add, remove, new-feature and confirm answer one JSON object each, from standard input", () => {
  const text = "feature: A\ncases:\n  - id: A-1\n    title: One\n    type: api\n    script: tests/api/o.js\n";
  const root = project({ "tests/cases/a.yaml": text });
  const dataDir = path.join(root, "..", `${path.basename(root)}-results`);
  const seen = sha(text);

  let r = cli(root, "save", { file: "a.yaml", id: "A-1", seen, next: { id: "A-1", title: "Renamed", type: "api", script: "tests/api/o.js" } });
  assert.equal(r.code, 0, r.stdout + r.stderr);
  assert.equal(r.json.ok, true);
  assert.match(fs.readFileSync(path.join(root, "tests/cases/a.yaml"), "utf8"), /title: Renamed/);

  r = cli(root, "save", { file: "a.yaml", id: "A-1", seen, next: { id: "A-1", title: "Again", type: "api", script: "tests/api/o.js" } });
  assert.equal(r.json.reason, "changed", "a stale seen is refused");

  const now = fs.readFileSync(path.join(root, "tests/cases/a.yaml"), "utf8");
  r = cli(root, "add", { file: "a.yaml", seen: sha(now), after: "A-1", next: { id: "A-2", title: "Two", type: "api", script: "tests/api/o.js" } });
  assert.equal(r.json.ok, true, r.stdout);
  r = cli(root, "remove", { file: "a.yaml", id: "A-1", seen: sha(fs.readFileSync(path.join(root, "tests/cases/a.yaml"), "utf8")) });
  assert.equal(r.json.ok, true, r.stdout);

  r = cli(root, "new-feature", { file: "b.yaml", feature: "Shop: new", next: { id: "B-1", title: "First", type: "api", script: "tests/api/o.js" } });
  assert.equal(r.json.ok, true, r.stdout);

  r = cli(root, "confirm", { id: "A-2" }, { TESTS_DATA: dataDir });
  assert.equal(r.json.ok, true, r.stdout);
  assert.match(r.json.fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, "confirmed.json"), "utf8"))["A-2"], r.json.fingerprint);

  r = cli(root, "confirm", { id: "NOPE" });
  assert.equal(r.json.reason, "missing");
  assert.equal(r.code, 1);

  r = cli(root, "save", null);
  assert.equal(r.code, 2);
  assert.equal(r.json.reason, "invalid", "empty input is refused as JSON");
  cleanup(root, dataDir);
});

test("the JSON commands refuse a folder with no config, with one JSON object", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "state-noconf-")));
  const r = cli(root, "save", { file: "a.yaml", id: "A-1", seen: "x", next: {} });
  assert.equal(r.code, 2);
  assert.equal(r.json.ok, false);
  cleanup(root);
});

test("each case in state has edit: exactly what the file holds, with nothing added", () => {
  const root = project({ "tests/cases/a.yaml": "feature: A\ncases:\n  - id: A-1\n    type: api\n    script: tests/api/o.js\n    needs:\n      - case: A-0\n  - id: A-0\n    title: Zero\n    type: api\n    script: tests/api/o.js\n" });
  const s = projectState(root, { dataDir: null, k6: false });
  assert.deepEqual(s.cases[0].edit, { id: "A-1", type: "api", script: "tests/api/o.js", needs: [{ case: "A-0" }] });
  assert.equal(s.cases[0].title, "A-1", "the other fields stay as before");
  assert.equal(s.cases[0].login, "saved");
  const brief = projectState(root, { dataDir: null, k6: false, brief: true });
  assert.equal(brief.cases[0].script.text, null, "--brief leaves the script texts out");
  assert.equal(brief.cases[0].script.path, "tests/api/o.js");
  cleanup(root);
});

test("saving each case's edit unchanged leaves every file byte for byte, with both forms of the file name", () => {
  const files = {
    "tests/cases/a.yaml": "# head\nfeature: A\ncases:\n  - id: A-1\n    title: 'Quoted'   # kept\n    type: api\n    script: tests/api/o.js\n    login:\n    data:\n      n: 01\n      t: random int 1 5\n\n  # between\n  - id: A-2\n    type: api\n    script: tests/api/o.js\n    needs:\n      - case: A-1\n    steps:\n      - do: GET /x\n",
    "tests/cases/b.yaml": "feature: B\r\ncases:\r\n  - id: LOG-1\r\n    type: ui\r\n    steps:\r\n      - do: open\r\n        expect:\r\n          - the page is there",
  };
  const demo = process.env.TESTS_SAVE_DEMO;
  const roots = [project(files)];
  if (demo) {
    const copy = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "state-demo-")));
    fs.cpSync(path.join(demo, "tests"), path.join(copy, "tests"), { recursive: true });
    roots.push(copy);
  }
  for (const root of roots) {
    const dir = path.join(root, "tests/cases");
    const before = new Map(fs.readdirSync(dir).map((f) => [f, fs.readFileSync(path.join(dir, f))]));
    const s = projectState(root, { dataDir: null, k6: false });
    assert.ok(s.cases.length >= 3);
    for (const c of s.cases) {
      for (const file of [c.file, path.basename(c.file)]) {
        const r = cli(root, "save", { file, id: c.id, seen: s.features.find((f) => f.file === c.file).sha, next: c.edit });
        assert.equal(r.json.ok, true, `${c.id} ${file}: ${r.stdout}`);
      }
    }
    for (const [f, bytes] of before) assert.ok(fs.readFileSync(path.join(dir, f)).equals(bytes), `${f} changed`);
    cleanup(root);
  }
});

test("a file name outside tests/cases is still refused in both forms", () => {
  const text = "feature: A\ncases:\n  - id: A-1\n    type: api\n    script: tests/api/o.js\n";
  const root = project({ "tests/cases/a.yaml": text });
  for (const file of ["tests/cases/../config.yaml", "tests/config.yaml", "tests/cases/tests/cases/a.yaml", "/tmp/a.yaml", "../a.yaml", "tests/cases/sub/a.yaml"]) {
    const r = cli(root, "save", { file, id: "A-1", seen: sha(text), next: { id: "A-1", type: "api", script: "tests/api/o.js", title: "x" } });
    assert.equal(r.json.ok, false, file);
    assert.equal(r.json.reason, "invalid", file);
  }
  assert.equal(fs.readFileSync(path.join(root, "tests/cases/a.yaml"), "utf8"), text);
  cleanup(root);
});

test("run --events: when nothing could run, the end event says why", () => {
  const root = project({ "tests/cases/a.yaml": "feature: A\ncases:\n  - id: A-1\n    type: api\n    script: tests/api/o.js\n", "tests/cases/b.yaml": "feature: B\ncases:\n  - id: LOG-1\n    type: ui\n" });
  const r = spawnSync(process.execPath, [TESTS, "run", "--events", "--env", "production"], { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, TESTS_DATA: path.join(root, "r") } });
  const end = JSON.parse(r.stdout.trim().split("\n").pop());
  assert.equal(end.code, 2);
  assert.match(end.message, /run: never/);
  cleanup(root);
});
