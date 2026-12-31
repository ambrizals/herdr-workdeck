// The earlier runs (runs.mjs): the summaries and their speed, one run, and that removing can delete nothing but runs.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { listRuns, oldRuns, removeRuns, runDetail, whatRan } from "./runs.mjs";
import { lastResults } from "./state.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const temp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "runs-")));
const nameAt = (n) => `${new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString().replace(/[:.]/g, "-")}_local_${(n % 65536).toString(16).padStart(4, "0")}.json`;
const run = (n, cases, more = {}) => ({ environment: "local", started: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(), duration_ms: 10, commit: "abcdef0123456789", uncommitted: 2, counts: { passed: cases.length }, cases, ...more });
const one = (id, status = "passed", more = {}) => ({ id, title: `T ${id}`, feature: "Orders", type: "api", status, checks: [], ...more });
function put(dir, n, cases, more) { fs.writeFileSync(path.join(dir, nameAt(n)), JSON.stringify(run(n, cases, more))); return nameAt(n); }

test("300 runs are listed newest first, quickly, and from the cache the second time", () => {
  const dir = temp();
  const cases = Array.from({ length: 24 }, (_, i) => one(`A-${i}`, "passed", { checks: [{ name: "status", expected: 200, actual: 200, ok: true }] }));
  for (let n = 1; n <= 300; n++) put(dir, n, cases);
  fs.writeFileSync(path.join(dir, "confirmed.json"), "{}");
  fs.writeFileSync(path.join(dir, nameAt(301)), "not json");
  let t = performance.now();
  const list = listRuns(dir);
  const first = performance.now() - t;
  t = performance.now();
  assert.equal(listRuns(dir).length, 300);
  const second = performance.now() - t;
  console.log(`300 runs: ${first.toFixed(0)} ms first, ${second.toFixed(0)} ms from the cache`);
  assert.ok(first < 2000 && second < 500);
  assert.equal(list.length, 300);
  assert.equal(list[0].file, nameAt(300));
  assert.equal(list[0].commit, "abcdef0");
  assert.equal(list[0].uncommitted, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("what was run is said from the selection, else from the cases", () => {
  const cases = [one("A-1"), one("A-2")];
  assert.equal(whatRan({ cases, selection: { ids: [], feature: null, failed: false } }), "All cases");
  assert.equal(whatRan({ cases, selection: { ids: ["A-1"] } }), "A-1 T A-1");
  assert.equal(whatRan({ cases, selection: { ids: [], feature: "orders" } }), "Orders");
  assert.equal(whatRan({ cases }), "Orders");
});

test("the last result of a case is found however many runs are newer", () => {
  const dir = temp();
  put(dir, 1, [one("OLD-1", "failed")]);
  for (let n = 2; n <= 80; n++) put(dir, n, [one("NEW-1")]);
  const last = lastResults(dir, new Set(["OLD-1", "NEW-1", "NEVER-1"]));
  assert.equal(last.get("OLD-1").status, "failed");
  assert.equal(last.get("NEW-1").run, nameAt(80));
  assert.equal(last.has("NEVER-1"), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("one run gives its screenshot's whole path and size, and refuses other names", () => {
  const dir = temp();
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAC0lEQVR4nGNgwAkAABoAAXnL3uAAAAAASUVORK5CYII=", "base64");
  const name = put(dir, 1, [one("A-1", "failed", { evidence: { screenshot: `${nameAt(1).slice(0, -5)}/A-1.png` } }), one("A-2", "failed", { evidence: { screenshot: "../outside.png" } })]);
  fs.mkdirSync(path.join(dir, name.slice(0, -5)));
  fs.writeFileSync(path.join(dir, name.slice(0, -5), "A-1.png"), png);
  const r = runDetail(dir, name);
  assert.deepEqual(r.cases[0].evidence.screenshot, { path: path.join(dir, name.slice(0, -5), "A-1.png"), width: 2, height: 3 });
  assert.equal(r.cases[1].evidence.screenshot, null);
  for (const bad of ["confirmed.json", "../x.json", `${dir}/${name}`]) assert.throws(() => runDetail(dir, bad), /not the name/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("removing old runs deletes runs and their picture folders, and nothing else", () => {
  const top = temp(), dir = path.join(top, "results"), outside = path.join(top, "outside");
  fs.mkdirSync(dir);
  fs.mkdirSync(outside);
  const keepMe = (p) => { fs.writeFileSync(p, "keep"); return p; };
  const kept = [keepMe(path.join(outside, "secret.txt")), keepMe(path.join(outside, nameAt(9))), keepMe(path.join(dir, "confirmed.json")), keepMe(path.join(dir, "notes.json"))];
  const names = [1, 2, 3].map((n) => put(dir, n, [one("A-1")]));
  // A picture folder of the oldest run, with a link in it that points outside.
  const pictures = path.join(dir, names[0].slice(0, -5));
  fs.mkdirSync(pictures);
  fs.writeFileSync(path.join(pictures, "A-1.png"), "x");
  fs.symlinkSync(outside, path.join(pictures, "away"));
  // A run name that is a link to a file outside, a run whose picture folder is a link, and a folder with no run.
  const linked = nameAt(4);
  fs.symlinkSync(kept[1], path.join(dir, linked));
  fs.symlinkSync(outside, path.join(dir, names[1].slice(0, -5)));
  const lone = path.join(dir, nameAt(5).slice(0, -5));
  fs.mkdirSync(lone);

  // The link is the newest name, so it takes the one kept place; it would never be listed anyway.
  assert.deepEqual(oldRuns(dir, 1).sort(), [...names].sort());
  assert.equal(oldRuns(dir, 0).includes(linked), false);
  const removed = removeRuns(dir, [names[0], names[1], linked, "confirmed.json", "notes.json", "../outside/secret.txt", `../outside/${nameAt(9)}`, path.join(outside, nameAt(9)), nameAt(5), ".", "", null]);
  assert.deepEqual(removed, [names[0], names[1]]);
  for (const p of kept) assert.equal(fs.readFileSync(p, "utf8"), "keep", p);
  assert.equal(fs.existsSync(pictures), false);
  assert.equal(fs.existsSync(path.join(dir, names[2])), true);
  assert.equal(fs.lstatSync(path.join(dir, linked)).isSymbolicLink(), true);
  assert.equal(fs.lstatSync(path.join(dir, names[1].slice(0, -5))).isSymbolicLink(), true);
  assert.equal(fs.existsSync(lone), true);
  fs.rmSync(top, { recursive: true, force: true });
});

test("the commands: runs, run-detail and remove-runs with a dry count first", () => {
  const dir = temp(), root = temp();
  const names = [1, 2, 3].map((n) => put(dir, n, [one("A-1")]));
  const cli = (args, input = "") => JSON.parse(spawnSync(process.execPath, [path.join(HERE, "tests.mjs"), ...args, "--data", dir], { cwd: root, input, encoding: "utf8" }).stdout);
  assert.deepEqual(cli(["runs"]).runs.map((r) => r.file), [...names].reverse());
  assert.equal(cli(["run-detail", names[0]]).run.cases[0].id, "A-1");
  assert.equal(cli(["run-detail", "nothing"]).ok, false);
  const dry = cli(["remove-runs"], JSON.stringify({ keep: 1, dry: true }));
  assert.deepEqual(dry.files.sort(), [names[0], names[1]].sort());
  assert.equal(fs.existsSync(path.join(dir, names[0])), true);
  assert.equal(cli(["remove-runs"], JSON.stringify({ files: dry.files })).removed.length, 2);
  assert.equal(cli(["runs"]).runs.length, 1);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});
