// The logic of the Runs view (runs-model.js), and a kept row written by the real save.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { againArgs, causes, findCase, firstCase, groups, headline, takersOf, took, verdict, when, withRow } from "./runs-model.js";
import { saveCase, sha } from "./save.mjs";
import { parse } from "./yaml.mjs";

const c = (id, status = "passed", more = {}) => ({ id, status, type: "api", file: "tests/cases/orders.yaml", ...more });

test("words for how long, when and what came out", () => {
  assert.deepEqual([took(5), took(1500), took(12_300), took(125_000), took(null)], ["5 ms", "1.5 s", "12 s", "2 min 5 s", ""]);
  const now = new Date(2026, 11, 31, 18, 0);
  assert.equal(when(new Date(2026, 11, 31, 9, 5).toISOString(), now), "09:05");
  assert.equal(when(new Date(2026, 11, 30, 9, 5).toISOString(), now), "30 Dec 09:05");
  assert.equal(when("nonsense", now), "-");
  assert.equal(headline({ passed: 16, failed: 1, blocked: 7, error: 0 }), "1 failed, 7 blocked, 16 passed");
  assert.equal(headline({ error: 2 }), "2 errors");
  assert.equal(verdict({ passed: 3, blocked: 1 }), "blocked");
});

test("the case that blocked others comes first", () => {
  const cases = [c("A"), c("B", "failed"), c("LOG", "failed", { type: "ui" }), c("C", "blocked", { cause: "LOG" }), c("D", "blocked", { cause: "LOG", type: "ui" })];
  assert.deepEqual(causes(cases), [{ id: "LOG", blocked: 2 }]);
  assert.equal(firstCase(cases), "LOG");
  assert.deepEqual(groups(cases).map((g) => [g.type, g.passed, g.total, g.cases.map((x) => x.id)]), [["api", 1, 3, ["A", "B", "C"]], ["ui", 0, 2, ["LOG", "D"]]]);
  assert.deepEqual(groups(cases, "bad")[0].cases.map((x) => x.id), ["B", "C"]);
  assert.equal(findCase([c("A", "passed", { needs: [c("N")] })], "N").id, "N");
});

test("running again keeps the selection, and leaves out cases that are gone", () => {
  const known = [c("A"), c("B"), c("S", "passed", { file: "tests/cases/shop.yaml" })];
  const run = (selection, cases) => ({ selection, cases });
  assert.deepEqual(againArgs(run({ ids: [] }, [c("A")]), known).args, []);
  assert.deepEqual(againArgs(run({ ids: [], feature: "orders" }, []), known), { args: ["--feature", "orders"], ids: ["A", "B"] });
  assert.deepEqual(againArgs(run({ ids: ["B"] }, [c("A"), c("B")]), known).args, ["--case", "B"]);
  assert.deepEqual(againArgs(run(undefined, [c("A"), c("GONE")]), known).args, ["--case", "A"]);
  assert.deepEqual(againArgs(run({ ids: [] }, [c("A"), c("B", "failed")]), known, true).args, ["--case", "B"]);
  assert.equal(againArgs(run({ ids: [] }, [c("GONE", "failed")]), known, true), null);
});

test("made-up values become a row, only when the case allows it", () => {
  const edit = { id: "A", type: "api", data: { name: "random full_name", qty: 2 } };
  const ran = { id: "A", type: "api", data: { name: "Zoë Kask", qty: 2 } };
  assert.deepEqual(withRow(edit, ran).next.rows, [{ name: "random full_name" }, { name: "Zoë Kask" }]);
  assert.deepEqual(withRow({ ...edit, rows: [{ qty: 1 }] }, { ...ran, row: 1 }).next.rows, [{ qty: 1 }, { qty: 1, name: "Zoë Kask" }]);
  const takers = takersOf([{ id: "A", edit: {} }, { id: "B", edit: { needs: [{ case: "A", take: "id" }] } }, { id: "C", edit: { needs: [{ case: "A" }] } }], "A");
  assert.deepEqual(takers, ["B"]);
  assert.match(withRow(edit, ran, takers).why, /B takes a value from this case/);
  assert.match(withRow(null, ran).why, /not in the files/);
  assert.match(withRow({ ...edit, data: { qty: 2 } }, ran).why, /no made-up/);
  assert.match(withRow(edit, { ...ran, data: { name: "***" } }).why, /no usable/);
  assert.match(withRow({ ...edit, rows: [{ name: "Zoë Kask" }] }, { ...ran, row: 1 }).why, /no made-up|already/);
  assert.match(withRow(edit, { ...ran, type: "ui" }).why, /type/);
});

test("a kept row is written by save: only rows are added", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "row-")));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  const text = "feature: O\ncases:\n  # keep this\n  - id: A-1\n    title: T\n    type: api\n    script: tests/api/o.js\n    data:\n      name: random full_name\n";
  write("tests/config.yaml", "environments:\n  local:\n    api: http://127.0.0.1:9\n");
  write("tests/lib/case.js", "export {};\n");
  write("tests/api/o.js", "export default () => {};\n");
  write("tests/cases/o.yaml", text);
  const edit = parse(text).cases[0];
  const next = withRow(edit, { type: "api", data: { name: "Zoë Müller: \"K\"" } }).next;
  const r = saveCase({ root, file: "o.yaml", id: "A-1", next, seen: sha(text) });
  assert.equal(r.ok, true, JSON.stringify(r));
  const after = fs.readFileSync(path.join(root, "tests/cases/o.yaml"), "utf8");
  assert.ok(after.startsWith(text), after);
  assert.equal(parse(after).cases[0].rows[1].name, "Zoë Müller: \"K\"");
  fs.rmSync(root, { recursive: true, force: true });
});
