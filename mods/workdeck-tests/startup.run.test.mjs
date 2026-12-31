// Startup with real processes: tiny node servers on free ports stand for a project's services. Order, `for`, what was
// already running, a taken port, an early end, not ready in time, a failed task, stop, and secrets in the output.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { freePort, gone, project, sleep, until } from "./startup-fixtures.mjs";
import { answers } from "./startup.mjs";

const T = { timeout: 60_000 };

test("nothing starts before the person allowed it, and a changed command asks again", T, async () => {
  const port = await freePort();
  const p = project(`      - name: Backend\n        service: node serve.mjs ${port}\n        in: backend\n        ready: port ${port}\n`);
  let r = await p.cli(["startup", "start"]);
  assert.equal(r.code, 2);
  assert.equal(r.out.trim(), "Startup needs your permission: Backend. They are new or have changed. Allow them in Tests, Startup. Nothing was started.");
  assert.equal(p.keeper(), null, "no keeper was even started");
  assert.equal(await answers(`http://127.0.0.1:${port}`), false);
  for (const args of [["startup", "allow"], ["startup", "start", "--allow"], ["startup", "--allow"], ["allow"]]) assert.equal((await p.cli(args)).code, 2, `${args.join(" ")} is not a command`);
  p.allow();
  r = await p.cli(["startup", "start"]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^Startup {2}Backend {2}ready in [\d.]+ s$/m);
  const list = JSON.parse((await p.cli(["startup", "--json"])).out);
  assert.deepEqual(list.steps.map((s) => [s.name, s.state, s.allowed]), [["Backend", "running", true]]);
  assert.equal((await p.cli(["startup", "stop"])).out.trim(), "Stopped Backend.");
});

test("in order, each after the one above is ready; a step for UI cases is left out for API cases", T, async () => {
  const [a, b] = [await freePort(), await freePort()];
  const p = project(`      - name: Database\n        service: node serve.mjs ${a} 300\n        in: backend\n        ready: text Listening on\n`
    + `      - name: Test data\n        task: node -e "fetch('http://127.0.0.1:${a}').then(() => console.log('seeded'), () => process.exit(7))"\n`
    + `      - name: Frontend\n        service: node backend/serve.mjs ${b}\n        ready: http://127.0.0.1:${b}/\n        for: ui\n`);
  p.allow();
  let r = await p.cli(["startup", "start", "--for", "api"]);
  assert.equal(r.code, 0, r.out);
  const lines = r.out.trim().split("\n");
  assert.match(lines[0], /^Startup {2}Database {3}ready in/);
  assert.match(lines[1], /^Startup {2}Test data {2}finished in/, "the task found the database up: it waited for it");
  assert.equal(lines[2], "Startup  Frontend   not needed");
  assert.equal(p.log("Test data").trim(), "seeded");
  assert.equal(p.held().has("Frontend"), false);
  r = await p.cli(["startup", "start"]);
  assert.match(r.out, /Startup {2}Database {3}ready in[^\n]*\nStartup {2}Test data {2}finished in[^\n]*\nStartup {2}Frontend {3}ready in/, "a service of Tests stays, the task runs again, the frontend starts");
  const held = p.held();
  assert.match((await p.cli(["startup", "stop"])).out, /^Stopped Database, Frontend\.$/m);
  assert.ok(gone(held.get("Database")) && gone(held.get("Frontend")));
});

test("a service that already answers is used as it is and never stopped", T, async () => {
  const port = await freePort();
  const mine = spawn(process.execPath, ["-e", `require("http").createServer((q, s) => s.end("mine")).listen(${port}, "127.0.0.1")`], { stdio: "ignore" });
  try {
    assert.ok(await until(() => answers(`http://127.0.0.1:${port}/health`)));
    const p = project(`      - name: Backend\n        service: node serve.mjs ${port}\n        in: backend\n        ready: http://127.0.0.1:${port}/health\n`);
    p.allow();
    const r = await p.cli(["startup", "start"]);
    assert.equal(r.out.trim(), "Startup  Backend  was running");
    assert.equal(r.code, 0);
    assert.equal(p.keeper(), null, "nothing had to be started");
    assert.equal((await p.cli(["startup", "stop"])).out.trim(), "Nothing was running that Tests started.");
    assert.equal(mine.exitCode, null, "the person's own server was left alone");
    assert.equal(JSON.parse((await p.cli(["startup", "--json"])).out).steps[0].state, "was_running");
  } finally { mine.kill("SIGKILL"); }
});

test("a port taken by a program that does not pass the check: named, left alone, nothing started", T, async () => {
  const port = await freePort();
  const other = http.createServer((q, s) => { s.writeHead(503); s.end(); }).listen(port, "127.0.0.1");
  try {
    const p = project(`      - name: Backend\n        service: node serve.mjs ${port}\n        in: backend\n        ready: http://127.0.0.1:${port}/health\n      - name: After\n        task: echo no\n`);
    p.allow();
    const r = await p.cli(["startup", "start"]);
    assert.equal(r.code, 2);
    assert.match(r.out, new RegExp(`Startup {2}Backend {2}did not start: port ${port} is used by ${process.platform === "darwin" ? 'a program called "node"' : "(?:a program called \\S+|another program)"}, which does not answer at /health\\. Tests leaves it alone`));
    assert.match(r.out, /Startup {2}After {4}not started/);
    assert.equal(other.listening, true);
    assert.equal(p.log("After"), null);
  } finally { other.close(); }
});

test("a service that ends too early, one that is not ready in time, and a task that fails", T, async () => {
  const port = await freePort();
  let p = project("      - name: Backend\n        service: node fail.mjs\n        in: backend\n        ready: port 1\n      - name: Later\n        task: echo no\n");
  p.allow();
  let r = await p.cli(["startup", "start"]);
  assert.equal(r.code, 2);
  assert.match(r.out, /Startup {2}Backend {2}did not start: ended after [\d.]+ s with code 1\n {4}Error: Cannot find module\n {4} {2}'express'\nStartup {2}Later {4}not started/);
  assert.equal(p.log("Later"), null, "the later step did not start");

  p = project(`      - name: Slow\n        service: node serve.mjs ${port} 60000\n        in: backend\n        ready: http://127.0.0.1:${port}/\n        wait: 1\n`);
  p.allow();
  r = await p.cli(["startup", "start"]);
  assert.equal(r.code, 2);
  assert.match(r.out, new RegExp(`Startup {2}Slow {2}did not start: http://127\\.0\\.0\\.1:${port}/ gave no answer in 1 s`));
  assert.ok(gone(p.held().get("Slow")), "what did not get ready is not left running");

  p = project("      - name: Test data\n        task: node fail.mjs\n        in: backend\n      - name: Backend\n        service: node serve.mjs 1\n        in: backend\n        ready: port 1\n");
  p.allow();
  r = await p.cli(["startup", "start", "--json"]);
  assert.equal(r.code, 2);
  const j = JSON.parse(r.out);
  assert.deepEqual(j.steps.map((s) => [s.name, s.kind, s.state]), [["Test data", "task", "failed"], ["Backend", "service", "off"]]);
  assert.match(j.steps[0].message, /^ended after [\d.]+ s with code 1$/);
  assert.equal(JSON.parse((await p.cli(["startup", "--json"])).out).steps[0].state, "failed");
});

test("secret values are dots in the output on disk, in every form, and never an argument", T, async () => {
  const port = await freePort();
  const p = project(`      - name: Backend\n        service: node serve.mjs ${port}\n        in: backend\n        env: { SHOP_KEY: $SHOP_KEY }\n        ready: port ${port}\n`);
  p.allow();
  assert.match((await p.cli(["startup", "start"])).out, /SHOP_KEY is not set/);
  const value = `made-up-key-${process.pid}-${Date.now()}`; // made here, so that no command line holds it
  const r = await p.cli(["startup", "start"], { SHOP_KEY: value });
  assert.equal(r.code, 0, r.out);
  const log = p.log("Backend");
  assert.match(log, /^key \.{8} and \.{8}$/m);
  assert.ok(!log.includes(value) && !log.includes(Buffer.from(value).toString("base64")));
  const out = (await p.cli(["startup", "output", "Backend"])).out;
  assert.match(out, /Listening on/);
  assert.ok(!out.includes(value));
  const rec = p.held().get("Backend");
  const { spawnSync } = await import("node:child_process");
  const args = spawnSync("/bin/ps", ["-axo", "command="], { encoding: "utf8" }).stdout;
  assert.ok(!args.includes(value), "the value is in no program's arguments");
  await p.cli(["startup", "stop"]);
  assert.ok(gone(rec));
  // The keeper's files hold no value either.
  const fs = await import("node:fs");
  for (const f of fs.readdirSync(p.edir)) if (fs.statSync(`${p.edir}/${f}`).isFile()) assert.ok(!fs.readFileSync(`${p.edir}/${f}`, "utf8").includes(value), f);
});

test("exit codes and plain sentences: no steps, a step that never ran, unknown names", T, async () => {
  const none = project(null);
  for (const args of [["startup"], ["startup", "find"], ["startup", "stop"], ["startup", "start"], ["startup", "--json"], ["startup", "find", "--json"]]) {
    const r = await none.cli(args);
    assert.equal(r.code, 0, `${args.join(" ")}: ${r.out}`);
    assert.ok(r.out.trim().length > 0);
  }
  assert.match((await none.cli(["startup"])).out, /^No startup steps on local\. They are optional[^\n]*\nAddress {2}ui {3}http:\/\/127\.0\.0\.1:9 {2}does not answer\nAddress {2}api {2}/);
  assert.deepEqual(JSON.parse((await none.cli(["startup", "--json"])).out).addresses, [{ name: "ui", url: "http://127.0.0.1:9", answers: false }, { name: "api", url: "http://127.0.0.1:9", answers: false }]);
  const p = project("      - name: Test data\n        task: echo hi\n");
  let r = await p.cli(["startup", "output", "Test data"]);
  assert.deepEqual([r.code, r.out.trim()], [0, "Test data has no output yet: Tests has not started it."]);
  r = await p.cli(["startup", "output", "Nobody"]);
  assert.equal(r.code, 2);
  assert.match(r.out, /No startup step called Nobody on local\. There is: Test data\./);
  assert.equal((await p.cli(["startup", "--env", "moon"])).code, 2);
  assert.equal((await p.cli(["startup", "start", "Backend"])).code, 2);
  assert.equal((await p.cli(["startup", "output"])).code, 2);
});

test("an environment marked run: never starts nothing, and nothing is sent to it", T, async () => {
  let hits = 0;
  const server = http.createServer((q, s) => { hits++; s.end(); }).listen(0, "127.0.0.1");
  await new Promise((r) => server.on("listening", r));
  try {
    const port = server.address().port;
    const p = project("      - name: Seed\n        task: echo no\n", { api: `http://127.0.0.1:${port}`, more: "    run: never\n" });
    p.allow();
    const list = await p.cli(["startup"]);
    assert.equal(list.code, 0);
    assert.match(list.out, /Address {2}ui {3}http:\/\/127\.0\.0\.1:\d+ {2}not asked\n.*Nothing is sent to local: local is marked run: never\./s);
    const r = await p.cli(["startup", "start"]);
    assert.deepEqual([r.code, r.out.trim()], [2, "Not started: local is marked run: never."]);
    assert.equal(p.log("Seed"), null);
    await sleep(100);
    assert.equal(hits, 0);
  } finally { server.close(); }
});
