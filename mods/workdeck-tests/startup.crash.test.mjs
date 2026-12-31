// Startup when things go wrong around it: a signal while a step starts, a killed run, a killed keeper, two runs at
// once, and the app going away. Real processes; every one is looked for afterwards by its number and start time.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { freePort, gone, project, sleep, until } from "./startup-fixtures.mjs";
import { answers } from "./startup.mjs";
import { appendLog } from "./startup-keeper.mjs";
import { alive, startOf, stopProcess } from "./startup-proc.mjs";

const T = { timeout: 60_000 };
const slow = (port, wait = 60_000) => `      - name: Database\n        service: node serve.mjs ${port} ${wait}\n        in: backend\n        ready: port ${port}\n        wait: 30\n`;
const quick = (port) => `      - name: Backend\n        service: node serve.mjs ${port}\n        in: backend\n        ready: port ${port}\n`;
const starting = (p, name) => until(() => { const s = p.held().get(name); return Boolean(s?.live && s.pid); });

for (const [signal, code] of [["SIGTERM", 143], ["SIGINT", 130]]) {
  test(`${signal} while a step starts: exit ${code}, and no half-started step is left`, T, async () => {
    const [a, b] = [await freePort(), await freePort()];
    const p = project(quick(a) + slow(b));
    p.allow();
    const run = p.cli(["startup", "start"]);
    assert.ok(await starting(p, "Database"));
    const held = p.held();
    run.child.kill(signal);
    assert.equal((await run).code, code);
    assert.ok(gone(held.get("Database")), "the step that was starting is stopped");
    assert.ok(!gone(held.get("Backend")), "what was ready before stays (after_run is keep)");
    await p.cli(["startup", "stop"]);
    assert.ok(gone(held.get("Backend")));
  });
}

test("a run that is killed while a step starts: the keeper stops that step, and the rest can be found and stopped", T, async () => {
  const [a, b] = [await freePort(), await freePort()];
  const p = project(quick(a) + slow(b));
  p.allow();
  const run = p.cli(["startup", "start"]);
  assert.ok(await starting(p, "Database"));
  const held = p.held();
  run.child.kill("SIGKILL");
  await run;
  assert.ok(await until(() => gone(held.get("Database")), 6000), "nobody waits for it any more");
  assert.deepEqual(JSON.parse((await p.cli(["startup", "--json"])).out).steps.map((s) => s.state), ["running", "off"]);
  assert.equal((await p.cli(["startup", "stop"])).out.trim(), "Stopped Backend.");
  assert.ok(gone(held.get("Backend")));
});

test("a keeper that is killed: its services are found by number and start time, and stopped", T, async () => {
  const port = await freePort();
  const p = project(quick(port));
  p.allow();
  assert.equal((await p.cli(["startup", "start"])).code, 0);
  const rec = p.held().get("Backend"), keeper = p.keeper();
  process.kill(keeper.pid, "SIGKILL");
  assert.ok(await until(() => !alive(keeper.pid, keeper.pstart)));
  assert.ok(!gone(rec), "the service outlives the keeper");
  // A start now: a new keeper stops what the old one left (its output can't be read any more) and starts it again.
  assert.equal((await p.cli(["startup", "start"])).code, 0);
  assert.ok(gone(rec));
  const again = p.held().get("Backend");
  assert.ok(again.live && again.pid !== rec.pid);
  process.kill(p.keeper().pid, "SIGKILL");
  await sleep(200);
  assert.equal((await p.cli(["startup", "stop"])).out.trim(), "Stopped Backend.", "stop works with no keeper at all");
  assert.ok(gone(again));
  assert.equal(await answers(`http://127.0.0.1:${port}`), false);
});

test("a number that now belongs to another process is never signalled", T, async () => {
  const other = spawn("/bin/sleep", ["30"], { stdio: "ignore", detached: true });
  try {
    await sleep(100);
    assert.equal(await stopProcess({ pid: other.pid, pstart: "Thu Jan  1 00:00:00 1970", members: [{ pid: other.pid, pstart: "Thu Jan  1 00:00:00 1970" }] }, { grace: 300 }), false);
    assert.ok(startOf(other.pid), "it is still there");
    assert.equal(await stopProcess({ pid: other.pid, pstart: startOf(other.pid) }, { grace: 1000 }), true);
    assert.equal(startOf(other.pid), null);
  } finally { try { process.kill(other.pid, "SIGKILL"); } catch { /* gone */ } }
});

test("two starts at once start a service once", T, async () => {
  const port = await freePort();
  const p = project(`      - name: Backend\n        service: node serve.mjs ${port} 700\n        in: backend\n        ready: port ${port}\n`);
  p.allow();
  const [x, y] = await Promise.all([p.cli(["startup", "start"]), p.cli(["startup", "start"])]);
  assert.deepEqual([x.code, y.code], [0, 0], x.out + y.out);
  assert.equal(p.log("Backend").split("\n").filter((l) => l.startsWith("Listening")).length, 1);
  const ours = fs.readdirSync(p.edir).filter((f) => f === "keeper.json").length;
  assert.equal(ours, 1);
  const rec = p.held().get("Backend");
  await p.cli(["startup", "stop"]);
  assert.ok(gone(rec));
});

test("kept services stop when the app goes away, and the keeper ends", T, async () => {
  const port = await freePort();
  const p = project(quick(port));
  p.allow();
  const app = spawn("/bin/sleep", ["60"], { stdio: "ignore" });
  assert.equal((await p.cli(["startup", "start"], { TESTS_OWNER_PID: String(app.pid) })).code, 0);
  const rec = p.held().get("Backend"), keeper = p.keeper();
  await sleep(2500);
  assert.ok(!gone(rec), "kept while the app is there, longer than the keeper waits when idle");
  app.kill("SIGKILL");
  assert.ok(await until(() => gone(rec) && !alive(keeper.pid, keeper.pstart), 6000));
  assert.equal(p.keeper(), null);
});

test("a stop reaches everything a command started, and the output file stays under its limit", T, async () => {
  const port = await freePort();
  // sh starts the server as a child and waits: the group has two processes.
  const p = project(`      - name: Backend\n        service: node serve.mjs ${port} & wait\n        in: backend\n        ready: port ${port}\n`);
  p.allow();
  assert.equal((await p.cli(["startup", "start"])).code, 0);
  const rec = p.held().get("Backend");
  await p.cli(["startup", "stop"]);
  assert.ok(gone(rec));
  assert.equal(await answers(`http://127.0.0.1:${port}`), false, "the server behind the shell is gone too");

  const file = path.join(p.data, "big.log");
  for (let i = 0; i < 300; i++) appendLog(file, `${"x".repeat(99)}\n`, 10_000);
  const text = fs.readFileSync(file, "utf8");
  assert.ok(text.length <= 10_000 && text.startsWith("(older output was removed)\n") && text.endsWith("x\n"));
});
