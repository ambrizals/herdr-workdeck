import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hostsOf, resultOf, run, safety } from "./run.mjs";

// Every temporary folder of this file goes into one scratch folder, removed when the file is done.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const envs = {
  local: { ui: "http://localhost:3000", api: "http://localhost:8080", apis: { payments: "http://localhost:8090/v2" } },
  production: { ui: "https://shop.example.com", api: "https://api.example.com", run: "never" },
};

test("hostsOf: the host of every address, lower case, without the port", () => {
  assert.deepEqual(hostsOf({ ui: "http://LocalHost:3000", api: "http://127.0.0.1:8080", apis: { p: "http://x.test:9/v2" } }), ["localhost", "127.0.0.1", "x.test"]);
  assert.deepEqual(hostsOf({}), []);
});

test("safety: the environment marked run: never is refused; a host shared with one is refused", () => {
  assert.equal(safety(envs, "local"), null);
  assert.match(safety(envs, "production"), /run: never/);
  const shared = { ...envs, mirror: { ui: "http://api.example.com:9999", api: "http://127.0.0.1:1" } };
  assert.match(safety(shared, "mirror"), /host api\.example\.com, which is also used by production \(marked run: never\)/);
  assert.match(safety({ a: { ui: "http://a.test", api: "http://b.test" }, b: { ui: "http://b.test", api: "http://c.test", run: "never" } }, "a"), /b\.test/);
  assert.equal(safety({ a: { ui: "http://a.test" }, b: { ui: "http://b.test", run: "never" } }, "a"), null);
  assert.match(safety(envs, "nope"), /unknown environment nope/);
});

test("resultOf: reads the marked line from k6's logfmt console output, unescaping it", () => {
  const line = 'time="2026" level=info msg="@@TESTS-CASE@@{\\"id\\":\\"P-1\\",\\"checks\\":[{\\"name\\":\\"n\\"}]}"';
  assert.deepEqual(resultOf(`${line}\n`), { id: "P-1", checks: [{ name: "n" }] });
  assert.deepEqual(resultOf('time="x" level=info msg="@@TESTS-CASE@@{\\"id\\":\\"é\\"}"'), { id: "é" });
  assert.deepEqual(resultOf('@@TESTS-CASE@@{"id":"raw"}'), { id: "raw" }, "a plain line also works");
  assert.equal(resultOf("no marker here"), null);
  assert.equal(resultOf(""), null);
  assert.equal(resultOf('time="x" msg="@@TESTS-CASE@@{bad json"'), undefined, "a broken line is undefined, not a crash");
  assert.equal(resultOf(undefined), null);
});

test("run refuses wrong input before any request, with a plain message", async () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-run-unit-")));
  const none = await run({ root, here: HERE, env: "local", keychain: "/nonexistent" });
  assert.equal(none.code, 2);
  assert.match(none.lines.join("\n"), /tests\/config\.yaml: file not found|problem/);
  fs.mkdirSync(path.join(root, "tests", "cases"), { recursive: true });
  fs.mkdirSync(path.join(root, "tests", "lib"), { recursive: true });
  fs.writeFileSync(path.join(root, "tests", "lib", "case.js"), "");
  fs.writeFileSync(path.join(root, "tests", "config.yaml"), `environments:
  local:
    api: http://127.0.0.1:9
  production:
    api: https://api.example.com
    run: never
`);
  fs.writeFileSync(path.join(root, "tests", "cases", "a.yaml"), "feature: A\ncases:\n  - id: A-1\n    type: ui\n");
  const dataDir = path.join(root, "..", `${path.basename(root)}-data`);
  const noEnv = await run({ root, here: HERE, dataDir, keychain: "/nonexistent" });
  assert.equal(noEnv.code, 2);
  assert.match(noEnv.lines.join("\n"), /environment local has no ui address/, "without --env, local is the default");
  fs.writeFileSync(path.join(root, "tests", "config.yaml"), "environments:\n  production:\n    api: https://api.example.com\n    run: never\n");
  const noDefault = await run({ root, here: HERE, dataDir, keychain: "/nonexistent" });
  assert.match(noDefault.lines.join("\n"), /Choose an environment with --env\. Known: production/);
  fs.writeFileSync(path.join(root, "tests", "config.yaml"), "environments:\n  local:\n    api: http://127.0.0.1:9\n  production:\n    api: https://api.example.com\n    run: never\n");
  const unknown = await run({ root, here: HERE, dataDir, env: "staging", keychain: "/nonexistent" });
  assert.match(unknown.lines.join("\n"), /Unknown environment staging/);
  const never = await run({ root, here: HERE, dataDir, env: "production", keychain: "/nonexistent" });
  assert.equal(never.code, 2);
  assert.match(never.lines.join("\n"), /marked run: never, so no request was made/);
  const nothing = await run({ root, here: HERE, dataDir, env: "local", ids: ["NOPE-1"], keychain: "/nonexistent" });
  assert.match(nothing.lines.join("\n"), /no case NOPE-1/);
  const failed = await run({ root, here: HERE, dataDir: path.join(root, "..", `${path.basename(root)}-empty`), env: "local", failed: true, keychain: "/nonexistent" });
  assert.match(failed.lines.join("\n"), /No earlier run to take the failed cases from/);
  const same = await run({ root, here: HERE, dataDir, env: "local", sameValues: "missing-run", keychain: "/nonexistent" });
  assert.equal(same.code, 2);
  assert.match(same.lines.join("\n"), /no earlier run "missing-run"/);
  fs.rmSync(root, { recursive: true, force: true });
});

// ---- Review round 2: hosts with a trailing dot are the same host.
test("hosts are compared without a trailing dot", () => {
  assert.deepEqual(hostsOf({ api: "https://api.example.com./x" }), ["api.example.com"]);
  const envs2 = { a: { api: "https://api.example.com" }, p: { api: "https://API.example.com.", run: "never" } };
  assert.match(safety(envs2, "a"), /host api\.example\.com/);
});
