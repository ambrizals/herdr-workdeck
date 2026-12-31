// playwright.mjs with made-up projects and made-up global folders: no package is installed, no browser is started.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addCommands, browser, globalRoots, inspect, npmRoot, packageManager } from "./playwright.mjs";
import { playwrightOf } from "./tests.mjs";

const SCRATCH = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-pw-find-")));
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
let made = 0;
/** A folder with these files; an object is written as JSON. */
function tree(files, name = "shop") {
  const root = path.join(SCRATCH, String(++made), name);
  fs.mkdirSync(root, { recursive: true });
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), typeof body === "string" ? body : JSON.stringify(body));
  }
  return root;
}
/** A node_modules folder with Playwright in it, wanting Chromium build `revision`. */
const modules = (version = "1.65.2", revision = "1255") => ({
  "@playwright/test/package.json": { version }, "@playwright/test/cli.js": "",
  "playwright/package.json": { version }, "playwright-core/package.json": { version },
  "playwright-core/browsers.json": { browsers: [{ name: "chromium", revision }, { name: "chromium-headless-shell", revision }, { name: "firefox", revision: "1" }] },
});
const inModules = (files) => Object.fromEntries(Object.entries(files).map(([k, v]) => [`node_modules/${k}`, v]));
/** A browsers folder that holds these builds. */
const browsers = (...names) => tree(Object.fromEntries(names.map((n) => [`${n}/INSTALLATION_COMPLETE`, ""])), "browsers");
const HAVE = browsers("chromium_headless_shell-1255");
const ask = (root, more = {}) => inspect(root, { env: { PLAYWRIGHT_BROWSERS_PATH: more.browsers ?? HAVE }, home: path.join(SCRATCH, "home"), platform: "darwin", roots: more.roots ?? [] });

test("the project's own comes first, also hoisted to the top of a workspace", () => {
  const global = tree(modules("1.0.0"), "global");
  const own = tree({ "package.json": {}, ...inModules(modules()) });
  const got = ask(own, { roots: [global] });
  assert.deepEqual([got.state, got.ready, got.fix, got.why, got.version, got.run.nodePath], ["project", true, null, null, "1.65.2", null]);
  const top = tree({ "package.json": { workspaces: ["apps/*"] }, "apps/web/package.json": {}, ...inModules(modules()) });
  assert.equal(ask(path.join(top, "apps/web")).state, "project");
});

test("the one for the computer: used with NODE_PATH, unless the tests are ES modules", () => {
  const global = tree(modules(), "global");
  const plain = ask(tree({ "package.json": {}, "tests/ui/a.spec.ts": "" }), { roots: [global] });
  assert.deepEqual([plain.state, plain.ready, plain.run.nodePath], ["global", true, global]);
  for (const [files, reason] of [
    [{ "package.json": { type: "module" }, "tests/ui/a.spec.ts": "" }, /"type": "module"/],
    [{ "package.json": {}, "tests/ui/a.spec.mjs": "" }, /test files are \.mjs/],
    [{ "package.json": {}, "playwright.config.mts": "" }, /config is \.mjs/],
  ]) {
    const got = ask(tree(files), { roots: [global] });
    assert.deepEqual([got.state, got.ready, got.fix, got.run, got.version], ["unusable", false, "add", null, null]);
    assert.match(got.why, reason);
  }
  // The nearest package.json decides.
  assert.equal(ask(tree({ "package.json": { type: "module" }, "tests/package.json": {}, "tests/ui/a.spec.ts": "" }), { roots: [global] }).state, "global");
});

test("nothing anywhere, a damaged package.json and a folder with spaces in its name", () => {
  const got = ask(tree({ "package.json": "{ not json" }, "my shop"));
  assert.deepEqual([got.state, got.ready, got.fix, got.manager.name, got.add.npm.command], ["missing", false, "add", "npm", "npm install -D @playwright/test"]);
  assert.match(got.why, /not installed in this project or for this Mac/);
  const spaced = tree({ "package.json": {} }, "my shop"), global = path.join(tree(inModules(modules()), "global folder"), "node_modules");
  const g = ask(spaced, { roots: [global], browsers: browsers() });
  assert.equal(g.download.command, `node '${path.join(global, "@playwright/test/cli.js")}' install chromium`);
});

test("the package manager is read from the nearest lock file", () => {
  for (const [lock, name, add, remove] of [["pnpm-lock.yaml", "pnpm", "pnpm add -D", "pnpm remove"], ["yarn.lock", "yarn", "yarn add -D", "yarn remove"],
    ["bun.lock", "bun", "bun add -d", "bun remove"], ["bun.lockb", "bun", "bun add -d", "bun remove"], ["package-lock.json", "npm", "npm install -D", "npm uninstall"]]) {
    const root = tree({ "package.json": {}, [lock]: "" }), found = packageManager(root), c = addCommands(root, found)[name];
    assert.deepEqual([found.name, found.lock, c.command, c.undo], [name, lock, `${add} @playwright/test`, `${remove} @playwright/test`]);
    assert.equal(c.changes, `package.json, ${lock}, node_modules`);
  }
  assert.equal(packageManager(tree({ "package.json": {} })).name, "npm");
  assert.equal(packageManager(tree({ "package.json": { packageManager: "yarn@4.1.0" }, "yarn.lock": "", "package-lock.json": "" })).name, "yarn");
});

test("workspaces: the lock file of the folder above, and -w or -W at the top", () => {
  const top = tree({ "package.json": {}, "pnpm-workspace.yaml": "", "pnpm-lock.yaml": "", "apps/web/package.json": {} });
  const inside = ask(path.join(top, "apps/web"));
  assert.deepEqual([inside.manager.name, inside.manager.inProject, inside.manager.where], ["pnpm", false, top]);
  assert.equal(inside.add.pnpm.command, "pnpm add -D @playwright/test");
  assert.equal(inside.add.pnpm.changes, `package.json here; pnpm-lock.yaml and node_modules in ${top}`);
  assert.equal(ask(top).add.pnpm.command, "pnpm add -D -w @playwright/test");
  const yarn = tree({ "package.json": { workspaces: ["apps/*"] }, "yarn.lock": "" });
  assert.equal(ask(yarn).add.yarn.command, "yarn add -D -W @playwright/test");
});

test("the browser: the headless shell of the wanted build, or full Chromium when the config asks", () => {
  const root = tree({ "package.json": {}, ...inModules(modules()) });
  const found = { pkg: path.join(root, "node_modules/@playwright/test") };
  const at = (dir, at = root) => browser(found, at, { env: { PLAYWRIGHT_BROWSERS_PATH: dir } });
  assert.equal(at(HAVE).ok, true);
  assert.deepEqual([at(browsers("chromium-1255")).ok, at(browsers()).folder], [false, "chromium_headless_shell-1255"]);
  const headed = tree({ "playwright.config.ts": "export default { use: { headless: false } }" });
  assert.equal(at(HAVE, headed).folder, "chromium-1255");
  assert.equal(at(browsers(), tree({ "playwright.config.ts": "export default { use: { channel: 'chrome' } }" })).ok, true);
  const got = ask(root, { browsers: browsers() });
  assert.deepEqual([got.state, got.ready, got.fix, got.download.command], ["project", false, "download", "npx playwright install chromium"]);
  assert.match(got.why, /Chromium for Playwright 1\.65\.2 is not downloaded/);
});

test("global folders: TESTS_GLOBAL_ROOTS replaces them; npm's answer is kept, and *** is not believed", () => {
  assert.deepEqual(globalRoots({ env: { TESTS_GLOBAL_ROOTS: ["/a", "/b"].join(path.delimiter) } }), ["/a", "/b"]);
  assert.deepEqual(globalRoots({ env: { TESTS_GLOBAL_ROOTS: "" } }), []);
  const bin = tree({}, "bin"), cache = path.join(SCRATCH, "npm-root.json"), node = path.join(bin, "node");
  const npm = (print) => fs.writeFileSync(path.join(bin, "npm"), `#!/bin/sh\necho '${print}'\n`, { mode: 0o755 });
  npm("/first"); assert.equal(npmRoot({ cache, env: {}, node, now: 0 }), "/first");
  npm("/second"); assert.equal(npmRoot({ cache, env: {}, node, now: 60_000 }), "/first");
  assert.equal(npmRoot({ cache, env: {}, node, now: 20 * 60_000 }), "/second");
  npm("/x/***/lib"); assert.equal(npmRoot({ env: {}, node }), path.join(bin, "..", "lib", "node_modules"));
});

test("the space page is told to draw nothing without tests or without a UI case", () => {
  assert.deepEqual(playwrightOf(tree({ "package.json": {} })), { show: false });
  const config = "environments:\n  local:\n    ui: http://localhost:3000\n    api: http://localhost:8080\n";
  const cases = (type) => `feature: Shop\ncases:\n  - id: A-1\n    title: One\n    type: ${type}\n`;
  assert.deepEqual(playwrightOf(tree({ "tests/config.yaml": config, "tests/cases/a.yaml": cases("api") })), { show: false });
  const ui = tree({ "tests/config.yaml": config, "tests/cases/a.yaml": cases("ui") }, "payments-api");
  const got = playwrightOf(ui, { roots: [] });
  assert.deepEqual([got.show, got.uiCases, got.project, got.state], [true, 1, "payments-api", "missing"]);
});
