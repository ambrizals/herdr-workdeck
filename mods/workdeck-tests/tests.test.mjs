import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { findProject, main, parseArgs } from "./tests.mjs";

// Every temporary folder of this file goes into one scratch folder, removed when the file is done.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
const HERE = path.dirname(new URL(import.meta.url).pathname);
const proj = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-cli-")));
const write = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };

test("parseArgs reads the command and every option; wrong options are refused", () => {
  const o = parseArgs(["run", "--env", "local", "--feature", "orders", "--case", "ORD-004,ORD-005", "--case", "X-1", "--failed", "--same-values", "last", "--json", "--project", "/p", "--data", "/d"]);
  assert.deepEqual([o.command, o.env, o.feature, o.ids, o.failed, o.sameValues, o.json, o.project, o.data], ["run", "local", "orders", ["ORD-004", "ORD-005", "X-1"], true, "last", true, "/p", "/d"]);
  assert.equal(parseArgs([]).command, null);
  assert.throws(() => parseArgs(["run", "--env"]), /--env needs a value/);
  assert.throws(() => parseArgs(["run", "--env", "--json"]), /--env needs a value/);
  assert.throws(() => parseArgs(["run", "--nope"]), /unknown option --nope/);
});

test("findProject: the given folder, else the nearest folder with tests/config.yaml, else the folder itself", () => {
  const root = proj();
  write(root, "tests/config.yaml", "environments: {}\n");
  write(root, "src/deep/x.txt", "");
  assert.equal(findProject(path.join(root, "src", "deep")), root);
  assert.equal(findProject(root, "/given/here"), "/given/here");
  const alone = proj();
  assert.equal(findProject(alone), alone);
});

test("init creates the helper, a sample config and the Git ignore rule, and is safe to run twice", async () => {
  const root = proj();
  const first = await main(["init"], root);
  assert.equal(first.code, 0);
  assert.equal(fs.readFileSync(path.join(root, "tests/lib/case.js"), "utf8"), fs.readFileSync(path.join(HERE, "lib", "case.js"), "utf8"));
  assert.match(fs.readFileSync(path.join(root, "tests/config.yaml"), "utf8"), /environments:\n  local:/);
  assert.equal(fs.readFileSync(path.join(root, ".gitignore"), "utf8"), "tests/config.local.yaml\n");
  assert.ok(fs.statSync(path.join(root, "tests/cases")).isDirectory());
  const second = await main(["init"], root);
  assert.match(second.lines.join("\n"), /is up to date/);
  assert.match(second.lines.join("\n"), /exists; left as it is/);
  assert.equal(fs.readFileSync(path.join(root, ".gitignore"), "utf8"), "tests/config.local.yaml\n", "the rule is not added twice");
});

test("init keeps an existing config and adds the rule after existing ignore lines", async () => {
  const root = proj();
  write(root, "tests/config.yaml", "environments:\n  mine:\n    api: http://localhost:1\n");
  write(root, ".gitignore", "node_modules");
  await main(["init"], root);
  assert.match(fs.readFileSync(path.join(root, "tests/config.yaml"), "utf8"), /mine:/);
  assert.equal(fs.readFileSync(path.join(root, ".gitignore"), "utf8"), "node_modules\ntests/config.local.yaml\n");
});

test("check: exit 0 with a summary; exit 1 with every problem and its file; --json gives the same", async () => {
  const root = proj();
  await main(["init"], root);
  write(root, "tests/cases/a.yaml", "feature: A\ncases:\n  - id: A-1\n    type: ui\n");
  const ok = await main(["check"], root);
  assert.equal(ok.code, 0, ok.lines.join("\n"));
  assert.match(ok.lines[0], /^OK: 1 cases in 1 file\(s\)/);
  write(root, "tests/cases/b.yaml", "feature: B\ncases:\n  - id: B-1\n    type: api\n    needs:\n      - case: NOPE\n");
  const bad = await main(["check"], root);
  assert.equal(bad.code, 1);
  assert.match(bad.lines.join("\n"), /tests\/cases\/b\.yaml: case B-1: an api case needs script/);
  assert.match(bad.lines.join("\n"), /tests\/cases\/b\.yaml: case B-1 needs NOPE/);
  assert.match(bad.lines.at(-1), /problem\(s\)\. Nothing runs/);
  const json = JSON.parse((await main(["check", "--json"], root)).lines.join("\n"));
  assert.equal(json.ok, false);
  assert.ok(json.problems.length >= 2);
});

test("check --env names an unknown environment as a problem", async () => {
  const root = proj();
  await main(["init"], root);
  write(root, "tests/cases/a.yaml", "feature: A\ncases:\n  - id: A-1\n    type: ui\n");
  const r = await main(["check", "--env", "staging"], root);
  assert.equal(r.code, 1);
  assert.match(r.lines.join("\n"), /unknown environment staging/);
});

test("list groups the cases by feature; an empty project says so", async () => {
  const root = proj();
  await main(["init"], root);
  const empty = await main(["list"], root);
  assert.equal(empty.code, 0);
  assert.match(empty.lines.join("\n"), /No cases yet/);
  write(root, "tests/cases/o.yaml", "feature: Orders\ncases:\n  - id: ORD-001\n    title: Create an order\n    type: api\n    script: tests/api/o.js\n    needs:\n      - case: PRD-001\n");
  write(root, "tests/api/o.js", "");
  const r = await main(["list"], root);
  assert.match(r.lines.join("\n"), /Orders\n  ORD-001 {4}api  Create an order  \(needs PRD-001\)/);
  const json = JSON.parse((await main(["list", "--json"], root)).lines.join("\n"));
  assert.equal(json[0].id, "ORD-001");
});

test("run: wrong use is exit 2 with a usage line; a project without files is exit 2", async () => {
  const root = proj();
  const bad = await main(["bogus"], root);
  assert.equal(bad.code, 2);
  assert.match(bad.lines.join("\n"), /Usage: node tests\.mjs/);
  const none = await main(["run", "--env", "local"], root);
  assert.equal(none.code, 2);
  assert.match(none.lines.join("\n"), /problem/);
  const flag = await main(["run", "--case"], root);
  assert.equal(flag.code, 2);
  assert.match(flag.lines.join("\n"), /--case needs a value/);
});

test("the command runs as a program: node tests.mjs check prints and exits with the code", () => {
  const root = proj();
  let out = "", code = 0;
  try { out = execFileSync(process.execPath, [path.join(HERE, "tests.mjs"), "check"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { out = e.stdout; code = e.status; }
  assert.equal(code, 1);
  assert.match(out, /tests\/config\.yaml: file not found/);
});

test("a case can be given as an argument, and confirm takes just the id", () => {
  assert.equal(parseArgs(["add", '{"file":"a.yaml"}', "--project", "/p"]).input, '{"file":"a.yaml"}');
  assert.equal(parseArgs(["add", "--project", "/p"]).input, undefined);
  assert.throws(() => parseArgs(["run", "ORD-001"]), /unknown option ORD-001/);
  const root = proj();
  write(root, "tests/config.yaml", "environments:\n  local:\n    ui: http://localhost:1\n    api: http://localhost:2\n");
  const go = (...args) => JSON.parse(execFileSync(process.execPath, [path.join(HERE, "tests.mjs"), ...args, "--project", root, "--data", path.join(root, "data")], { encoding: "utf8", input: "" }));
  const next = { id: "ORD-001", title: "It\u0027s listed", type: "ui", steps: [{ do: "open the list", expect: ["one row"] }] };
  assert.equal(go("new-feature", JSON.stringify({ file: "orders.yaml", feature: "Orders", next })).ok, true);
  assert.equal(go("confirm", "ORD-001").ok, true);
  assert.equal(go("state").cases[0].title, "It's listed");
});
