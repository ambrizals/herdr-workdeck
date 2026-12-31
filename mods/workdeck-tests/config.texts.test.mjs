// The optional description of a case, and loadProject with a map of file to text (texts) in place of the disk.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadProject } from "./config.mjs";

const CONFIG = "environments:\n  local:\n    api: http://127.0.0.1:9\n";
const CASES_A = "feature: Orders\ncases:\n  - id: A-1\n    title: One\n    description: Says what it checks.\n    type: api\n    script: tests/api/a.js\n";

function project(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cfg-")));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("tests/config.yaml", CONFIG);
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  write("tests/api/a.js", "export default () => {};\n");
  write("tests/lib/case.js", "export {};\n");
  return root;
}

test("a case has an optional description, returned with the case", () => {
  const root = project({ "tests/cases/a.yaml": CASES_A });
  const r = loadProject(root);
  assert.deepEqual(r.problems, []);
  assert.equal(r.cases[0].description, "Says what it checks.");
  fs.rmSync(root, { recursive: true, force: true });
});

test("a case without a description has null", () => {
  const root = project({ "tests/cases/a.yaml": CASES_A.replace("    description: Says what it checks.\n", "") });
  const r = loadProject(root);
  assert.deepEqual(r.problems, []);
  assert.equal(r.cases[0].description, null);
  fs.rmSync(root, { recursive: true, force: true });
});

test("a description that is not text is a problem", () => {
  const root = project({ "tests/cases/a.yaml": CASES_A.replace("description: Says what it checks.", "description: 42") });
  const r = loadProject(root);
  assert.match(r.problems.map((p) => p.message).join("\n"), /description must be text/);
  fs.rmSync(root, { recursive: true, force: true });
});

test("loadProject with texts reads the given text in place of the file on disk", () => {
  const root = project({ "tests/cases/a.yaml": CASES_A });
  const changed = CASES_A.replace("title: One", "title: Changed");
  const r = loadProject(root, { texts: { "tests/cases/a.yaml": changed } });
  assert.deepEqual(r.problems, []);
  assert.equal(r.cases[0].title, "Changed");
  assert.equal(loadProject(root).cases[0].title, "One", "the disk is not changed");
  fs.rmSync(root, { recursive: true, force: true });
});

test("loadProject with texts can check a file that is not on disk yet, and a broken text is a problem", () => {
  const root = project({});
  const fresh = loadProject(root, { texts: { "tests/cases/new.yaml": CASES_A.replace("A-1", "N-1") } });
  assert.deepEqual(fresh.problems, []);
  assert.deepEqual(fresh.cases.map((c) => c.id), ["N-1"]);
  const broken = loadProject(root, { texts: { "tests/cases/new.yaml": "feature: X\ncases:\n  - id: [oops\n" } });
  assert.ok(broken.problems.length > 0, "a text that does not read is a problem");
  fs.rmSync(root, { recursive: true, force: true });
});
