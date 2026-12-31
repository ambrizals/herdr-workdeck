// End to end with the REAL Playwright and Chromium: the demo shop (pages on 13000, API on 18080) in a temporary copy of the demo
// folder. Needs TESTS_PLAYWRIGHT_DEMO: the demo folder after `npm install --save-dev @playwright/test` (its Chromium must be there).
// Skipped with a message when that is not set, when Playwright is not installed there, or when the demo ports are busy.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { run } from "./run.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = process.env.TESTS_PLAYWRIGHT_DEMO ?? "";
const SKIP = !SRC
  ? "TESTS_PLAYWRIGHT_DEMO is not set (the demo folder with @playwright/test installed); skipped"
  : !fs.existsSync(path.join(SRC, "node_modules", ".bin", "playwright"))
    ? `Playwright is not installed in ${SRC} (node_modules/.bin/playwright is missing); skipped`
    : false;
const UI_CASES = ["LOG-001", "ORD-006", "ORD-007", "ORD-008"];
const PASSWORD = "demo-pass-123";

function portBusy(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: "127.0.0.1" });
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
  });
}
async function waitFor(port) {
  for (let i = 0; i < 100; i++) {
    if (await portBusy(port)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

/** A temporary copy of the demo (named tests-demo, so the fake Keychain answers for it), with the Playwright of SRC. */
function copyDemo() {
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-ui-e2e-")));
  const root = path.join(parent, "tests-demo");
  const skipped = /[\\/](node_modules|test-results|results|\.git)([\\/]|$)/;
  fs.cpSync(SRC, root, { recursive: true, filter: (src) => !skipped.test(src) });
  fs.symlinkSync(path.join(SRC, "node_modules"), path.join(root, "node_modules"), "dir");
  const keychain = path.join(parent, "keychain.sh");
  fs.writeFileSync(keychain, `#!/bin/sh\nexec ${process.execPath} ${path.join(root, "fake-keychain.mjs")} "$@"\n`, { mode: 0o755 });
  return { parent, root, keychain };
}

/** Starts the demo's servers (the copy's demo-server.mjs); returns the child, or null when the ports are busy. */
async function startDemo(root, broken) {
  const child = spawn(process.execPath, ["demo-server.mjs"], {
    cwd: root, stdio: "ignore",
    env: { PATH: process.env.PATH, DEMO_PASSWORD: PASSWORD, DEMO_BREAK_LOGIN: broken ? "1" : "0" },
  });
  const ok = (await waitFor(13000)) && (await waitFor(18080));
  if (!ok) { child.kill("SIGKILL"); return null; }
  return child;
}

test("the real Playwright: a passing login, orders created on the page, one failure on purpose with evidence", { skip: SKIP, timeout: 150_000 }, async (t) => {
  if (await portBusy(13000) || await portBusy(18080)) return t.skip("the demo ports 13000 or 18080 are in use: stop the demo server first");
  const demo = copyDemo();
  const server = await startDemo(demo.root, false);
  if (!server) return t.skip("the demo servers did not start on 13000 and 18080");
  const dataDir = path.join(demo.parent, "data");
  try {
    const r = await run({ root: demo.root, here: HERE, env: "local", ids: UI_CASES, keychain: demo.keychain, dataDir });
    const text = r.lines.join("\n");
    assert.equal(r.code, 1, text);
    const by = Object.fromEntries(r.result.cases.map((c) => [c.id, c]));
    assert.equal(by["LOG-001"].status, "passed", text);
    assert.equal(by["ORD-006"].status, "passed", text);
    assert.equal(by["ORD-008"].status, "passed", text);
    assert.equal(by["ORD-007"].status, "failed", text);
    assert.deepEqual(by["ORD-007"].checks.map((c) => [c.name, c.expected, c.actual, c.ok]), [["page title", "All my orders", "Orders", false]]);
    assert.match(text, /page title: expected "All my orders", got "Orders"/);
    assert.ok(by["ORD-007"].evidence, "a failed ui case keeps its evidence");
    assert.match(by["ORD-007"].evidence.page, /localhost:13000\/orders$/);
    const shot = path.join(path.dirname(r.file), by["ORD-007"].evidence.screenshot);
    assert.equal(fs.readFileSync(shot).subarray(0, 4).toString("hex"), "89504e47", "the screenshot is a PNG");
    assert.equal(by["LOG-001"].evidence, null, "a passed case keeps no evidence");
    assert.ok(!/\x1b\[/.test(text), "no colour codes in the output");
    assert.ok(!fs.readFileSync(r.file, "utf8").includes(PASSWORD), "the password is not in the result");
  } finally {
    server.kill("SIGKILL");
    fs.rmSync(demo.parent, { recursive: true, force: true });
  }
});

test("a broken sign-in page: LOG-001 fails with what it saw, and the cases signed in that way are blocked, not failed", { skip: SKIP, timeout: 150_000 }, async (t) => {
  if (await portBusy(13000) || await portBusy(18080)) return t.skip("the demo ports 13000 or 18080 are in use: stop the demo server first");
  const demo = copyDemo();
  const server = await startDemo(demo.root, true);
  if (!server) return t.skip("the demo servers did not start on 13000 and 18080");
  const dataDir = path.join(demo.parent, "data");
  try {
    const r = await run({ root: demo.root, here: HERE, env: "local", ids: UI_CASES, keychain: demo.keychain, dataDir });
    const by = Object.fromEntries(r.result.cases.map((c) => [c.id, c]));
    assert.equal(by["LOG-001"].status, "failed", r.lines.join("\n"));
    assert.deepEqual(by["LOG-001"].checks.filter((c) => !c.ok).map((c) => [c.name, c.expected, c.actual]), [["the sign-in button is on the page", "visible", "not visible"]]);
    for (const id of ["ORD-006", "ORD-007", "ORD-008"]) {
      assert.equal(by[id].status, "blocked", `${id}: ${r.lines.join("\n")}`);
      assert.equal(by[id].cause, "LOG-001");
    }
    assert.equal(r.code, 1);
  } finally {
    server.kill("SIGKILL");
    fs.rmSync(demo.parent, { recursive: true, force: true });
  }
});
