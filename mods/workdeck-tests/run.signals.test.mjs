// Ctrl-C, SIGTERM and SIGHUP during a real run: the running k6 is stopped, the private folder is deleted, and the command exits
// with 130, 143 or 129. Real child processes and a slow case; skipped with a message when k6 is missing.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Every temporary folder of this file goes into one scratch folder, removed when the file is done.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));

const HERE = path.dirname(fileURLToPath(import.meta.url));
const K6 = process.env.TESTS_K6 ?? "k6";
const SKIP = spawnSync(K6, ["version"], { stdio: "ignore" }).status === 0 ? false : `k6 is not installed (tried "${K6}")`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function project() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(SCRATCH, "proj-")));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("tests/config.yaml", "environments:\n  local:\n    ui: http://127.0.0.1:9\n    api: http://127.0.0.1:9\n");
  write("tests/lib/case.js", fs.readFileSync(path.join(HERE, "lib", "case.js"), "utf8"));
  write("tests/api/slow.js", `import { sleep } from "k6";
import { cases, expect, API } from "../lib/case.js";
export { options } from "../lib/case.js";
export default cases({
  "SLOW-1": () => {
    sleep(60);
    expect(1, { ok: [1, 1] });
  },
});
`);
  write("tests/cases/slow.yaml", "feature: Slow\ncases:\n  - id: SLOW-1\n    type: api\n    script: tests/api/slow.js\n");
  return root;
}

async function interrupt(signal, expectCode) {
  const scratch = fs.mkdtempSync(path.join(SCRATCH, "run-"));
  const root = project();
  const cli = path.join(HERE, "tests.mjs");
  const child = spawn(process.execPath, [cli, "run", "--env", "local"], {
    cwd: root, env: { ...process.env, TMPDIR: scratch, TESTS_DATA: path.join(scratch, "data") }, stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const exited = new Promise((resolve) => child.on("close", (code, sig) => resolve({ code, sig })));
  const privateFolders = () => fs.readdirSync(scratch).filter((f) => f.startsWith("tests-run-"));
  for (let i = 0; i < 200 && privateFolders().length === 0; i++) await sleep(100);
  assert.equal(privateFolders().length, 1, "the run made its private folder");
  await sleep(1500); // k6 is running the slow case by now
  child.kill(signal);
  const { code } = await exited;
  assert.equal(code, expectCode, `exit code for ${signal}; output: ${out}`);
  assert.deepEqual(privateFolders(), [], "the private folder is deleted");
  const left = spawnSync("pgrep", ["-f", path.join(root, "tests/api/slow.js")]);
  assert.equal(left.status, 1, "no k6 is left running");
}

test("SIGTERM during a slow case: k6 stopped, folder deleted, exit 143", { skip: SKIP, timeout: 90_000 }, () => interrupt("SIGTERM", 143));
test("SIGINT (Ctrl-C) during a slow case: k6 stopped, folder deleted, exit 130", { skip: SKIP, timeout: 90_000 }, () => interrupt("SIGINT", 130));
test("SIGHUP during a slow case: k6 stopped, folder deleted, exit 129", { skip: SKIP, timeout: 90_000 }, () => interrupt("SIGHUP", 129));

test("the app that started the run is killed: k6 stopped, folder deleted, exit 143", { skip: SKIP, timeout: 90_000 }, async () => {
  const scratch = fs.mkdtempSync(path.join(SCRATCH, "run-"));
  const root = project();
  // Stands for the app: a real process the run is told to watch.
  const app = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
  const child = spawn(process.execPath, [path.join(HERE, "tests.mjs"), "run", "--env", "local"], {
    cwd: root, env: { ...process.env, TMPDIR: scratch, TESTS_DATA: path.join(scratch, "data"), TESTS_OWNER_PID: String(app.pid) }, stdio: "ignore",
  });
  const exited = new Promise((resolve) => child.on("close", (code) => resolve(code)));
  const privateFolders = () => fs.readdirSync(scratch).filter((f) => f.startsWith("tests-run-"));
  for (let i = 0; i < 200 && privateFolders().length === 0; i++) await sleep(100);
  await sleep(1500);
  const running = () => spawnSync("pgrep", ["-f", path.join(root, "tests/api/slow.js")]).status === 0;
  assert.equal(running(), true, "k6 runs while the app is there");
  app.kill("SIGKILL");
  assert.equal(await exited, 143);
  assert.deepEqual(privateFolders(), [], "the private folder is deleted");
  assert.equal(running(), false, "no k6 is left running");
});
