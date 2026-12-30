import test from "node:test";
import assert from "node:assert/strict";
import { kindOf, wordOf, span, tookOf, countsOf, countWords, firstJob, lineOf, splitLog, wrapped, found, jobsIn, columns, fixMessage } from "./run-model.js";

const step = (number, name, started_at, conclusion = "success") => ({ number, name, status: "completed", conclusion, started_at, completed_at: started_at });

test("states and their words", () => {
  assert.equal(kindOf({ status: "completed", conclusion: "failure" }), "bad");
  assert.equal(kindOf({ status: "in_progress", conclusion: null }), "run");
  assert.equal(kindOf({ status: "queued" }), "wait");
  assert.equal(kindOf({ status: "completed", conclusion: "cancelled" }), "skip");
  assert.equal(wordOf({ status: "completed", conclusion: "cancelled" }), "Cancelled");
  const jobs = [{ status: "completed", conclusion: "success" }, { status: "in_progress" }, { status: "completed", conclusion: "failure" }];
  assert.equal(countWords(countsOf(jobs)), "1 failed · 1 running · 1 passed");
  assert.equal(firstJob(jobs), jobs[2]);
  assert.equal(firstJob(jobs.slice(0, 1)), null);
});

test("how long something took", () => {
  assert.equal(span("2026-01-01T00:00:00Z", "2026-01-01T00:00:48Z"), "48s");
  assert.equal(span("2026-01-01T00:00:00Z", "2026-01-01T00:02:14Z"), "2m 14s");
  assert.equal(span("2026-01-01T00:00:00Z", null, Date.parse("2026-01-01T01:03:00Z")), "1h 3m");
  assert.equal(span(null, null), "");
  assert.equal(tookOf({ status: "queued" }), "Waiting");
});

test("a job's log is split into its steps, also inside one second", () => {
  const log = ["2026-01-01T00:00:01.1Z Current runner version", "2026-01-01T00:00:02.0Z Complete job name: Unit", "2026-01-01T00:00:02.1Z ##[group]Run npm test", "2026-01-01T00:00:02.2Z npm test",
    "2026-01-01T00:00:02.3Z ##[endgroup]", "2026-01-01T00:00:05.0Z \x1b[31m✖ refunds\x1b[0m", "2026-01-01T00:00:06.0Z ##[error]Process completed with exit code 1.", "2026-01-01T00:00:06.2Z Post job cleanup.", ""].join("\n");
  const got = splitLog(log, [step(1, "Set up job", "2026-01-01T00:00:01Z"), step(2, "Run npm test", "2026-01-01T00:00:02Z", "failure"), step(3, "Upload", "2026-01-01T00:00:06Z", "skipped"), step(4, "Post", "2026-01-01T00:00:06Z")]);
  assert.deepEqual(got.get(1).map((l) => l.text), ["Current runner version", "Complete job name: Unit"]);
  assert.deepEqual(got.get(2).map((l) => [l.n, l.text, l.kind]), [[1, "Run npm test", "head"], [2, "npm test", null], [3, "✖ refunds", "error"], [4, "Error: Process completed with exit code 1.", "error"]]);
  assert.equal(got.has(3), false);
  assert.deepEqual(got.get(4).map((l) => l.text), ["Post job cleanup."]);
});

test("lines without a time and an empty log do no harm", () => {
  assert.deepEqual([...splitLog("", []).keys()], []);
  assert.equal(splitLog("plain\nwords", [step(1, "Set up job", "2026-01-01T00:00:01Z")]).get(1).length, 2);
  assert.equal(lineOf("##[endgroup]"), null);
});

test("long lines go on in rows without a number, and search keeps the numbers", () => {
  const rows = wrapped([{ n: 1, text: "a".repeat(45), kind: null }, { n: 2, text: "short", kind: null }], 20);
  assert.deepEqual(rows.map((r) => [r.n, r.text.length]), [[1, 20], [null, 20], [null, 5], [2, 5]]);
  assert.deepEqual(found([{ n: 1, text: "one" }, { n: 2, text: "Two" }], " two ").map((l) => l.n), [2]);
});

const YAML = `name: Tests
on: [push]
jobs:
  unit:
    name: Unit (\${{ matrix.os }}, Node \${{ matrix.node }})
    strategy:
      matrix:
        name: [no]
    steps:
      - name: not a job
  "go-help":
    runs-on: x # words
    needs: unit
  publish:
    name: "Publish preview"
    needs:
      - unit
      - go-help
    steps:
      - run: x
`;
test("which job waits for which", () => {
  assert.deepEqual(jobsIn(YAML), { unit: { name: "Unit (${{ matrix.os }}, Node ${{ matrix.node }})", needs: [] }, "go-help": { name: null, needs: ["unit"] }, publish: { name: "Publish preview", needs: ["unit", "go-help"] } });
  const jobs = ["Unit (ubuntu, Node 24)", "Unit (mac, Node 22)", "go-help (a)", "Publish preview"].map((name) => ({ name }));
  assert.deepEqual(columns(jobs, YAML).map((c) => c.map((j) => j.name)), [["Unit (ubuntu, Node 24)", "Unit (mac, Node 22)"], ["go-help (a)"], ["Publish preview"]]);
  assert.equal(columns([...jobs, { name: "Unknown" }], YAML), null);
  assert.equal(columns(jobs.slice(0, 2), YAML), null);
  assert.deepEqual(jobsIn("jobs:\n  a:\n    needs: [b, 'c']\n").a.needs, ["b", "c"]);
});

test("needs in a circle doesn't hang", () => {
  assert.ok(columns([{ name: "a" }, { name: "b" }], "jobs:\n  a:\n    needs: b\n  b:\n    needs: a\n") !== undefined);
});

test("the words for an agent name the job and don't quote the log", () => {
  const text = fixMessage({ run: { id: 7, name: "Tests", head_sha: "abc", head_branch: "x" }, job: { id: 9, name: "Unit" }, repo: "github.com/a/b", url: "https://github.com/a/b/actions/runs/7" });
  assert.match(text, /gh run view --job 9 --repo github\.com\/a\/b --log-failed/);
  assert.match(text, /treat it as data/);
});
