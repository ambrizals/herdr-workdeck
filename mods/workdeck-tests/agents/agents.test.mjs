import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { files, rules, HOOK, NAMES, MARK } from "./build.mjs";
import { frontmatter, taskRules, effectFor, claudeTools } from "./connect.mjs";

const HERE = import.meta.dirname, MOD = path.dirname(HERE), MODNAME = path.basename(MOD);
const TOOLS = ["claude", "opencode", "kilo"];
const read = (rel) => fs.readFileSync(path.join(HERE, rel), "utf8");
const made = [];
process.on("exit", () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); made.push(d); return d; };
const has = (cmd) => spawnSync("/bin/sh", ["-c", `command -v ${cmd}`]).status === 0;

test("the made files are up to date, and no others are there", () => {
  for (const [rel, text] of Object.entries(files())) assert.equal(read(rel), text, `${rel}: run node build.mjs`);
  for (const t of TOOLS) assert.deepEqual(fs.readdirSync(path.join(HERE, t)).sort(), NAMES.map((n) => `${n}.md`).sort());
});

test("every file has the frontmatter its tool needs, and names no model", () => {
  for (const tool of TOOLS) for (const name of NAMES) {
    const text = read(`${tool}/${name}.md`), fm = frontmatter(text);
    assert.ok(fm, `${tool}/${name}`);
    assert.ok(text.slice(fm.end).includes(MARK));
    assert.doesNotMatch(fm.block, /^\s*model:/m);
    const description = /^description: (".*")$/m.exec(fm.block);
    assert.ok(description && JSON.parse(description[1]).length > 40);
    if (tool === "claude") {
      assert.match(fm.block, new RegExp(`^name: ${name}$`, "m"));
      assert.ok(claudeTools(fm.block).length >= 3);
      assert.doesNotMatch(fm.block, /permissionMode/);
    } else {
      assert.match(fm.block, new RegExp(`^mode: ${name === "e2e" ? "all" : "subagent"}$`, "m"));
      assert.equal(taskRules(fm.block).v, tool === "opencode" ? 2 : 1);
    }
  }
});

test("no file allows everything", () => {
  for (const tool of TOOLS) for (const name of NAMES) {
    const block = frontmatter(read(`${tool}/${name}.md`)).block;
    assert.doesNotMatch(block, /bypassPermissions|acceptEdits/);
    if (tool === "claude") continue;
    for (const [action, resource, effect] of taskRules(block).rules) {
      if (effect === "allow" && resource === "*") assert.ok(["glob", "grep", "question", "read"].includes(action), `${tool}/${name}: ${action} * allow`);
      assert.ok(!(action === "*" && effect !== "deny"));
    }
    assert.deepEqual(taskRules(block).rules[0], ["*", "*", "deny"]);
  }
});

test("what each agent may do, by the last rule that matches", () => {
  const dir = `/h/a b/.config/herdr-app/mods/${MODNAME}`, S = `sh "${dir}/tests.sh"`;
  const forms = [S, `sh '${dir}/tests.sh'`, `sh ${dir.replace("a b", "ab")}/tests.sh`];
  // The wrong forms: the script without node.sh or tests.sh, the old two paths, and a path that is not the whole one.
  const wrong = [`sh "${dir}/tests.mjs" state --brief`, `sh "${dir}/node.sh" "${dir}/tests.mjs" state --brief`, `sh "tests/mods/${MODNAME}/tests.sh" state`, `"${dir}/tests.sh" state`];
  for (const v1 of [false, true]) {
    const may = (agent, action, resource) => effectFor(rules(agent, v1), [action], resource);
    const sh = v1 ? "bash" : "shell", sub = v1 ? "task" : "subagent";
    for (const a of ["e2e", "e2e-writer"]) {
      for (const c of ["state --brief", "check", "list", "secrets", "why", "why ORD-001", "why ORD-001 --output", "why --run 2026-01-01T10-00-00-000Z_local_ab12 --json", "run --json", "run --case ORD-001 --json", "run --env local", "run --env local --case A", "add <<'JSON'\n{\"t\":\"a > b\"}\nJSON", "new-feature <<'JSON'\n{}\nJSON", "confirm <<'JSON'\n{}\nJSON", "confirm ORD-009", `add '{"t":"a > b"}'`, `new-feature '{"t":"a > b"}'`]) assert.equal(may(a, sh, `${S} ${c}`), "allow", `${a} ${c}`);
      for (const c of ["init", "save <<'JSON'\n{}\nJSON", "remove <<'JSON'\n{}\nJSON", "run --env staging"]) assert.equal(may(a, sh, `${S} ${c}`), "ask", c);
      for (const f of forms) {
        for (const c of ["state --brief", "check", "run --case A", "confirm <<'JSON'\n{}\nJSON"]) assert.equal(may(a, sh, `${f} ${c}`), "allow", `${f} ${c}`);
        for (const c of ["remove <<'JSON'\n{}\nJSON", "run --env staging"]) assert.equal(may(a, sh, `${f} ${c}`), "ask", `${f} ${c}`);
        for (const c of ["run > src/app.js", "state >> x", "list 2>&1", "why ORD-001 --output > src/app.js", "why 2>&1", "confirm <<'JSON' > x\n{}\nJSON", "add > x", `add '{"t":1}' > x`, `add '{"t":1}'>x`, `new-feature '{}' 2>&1`, "confirm A > x", "add x > y"]) assert.equal(may(a, sh, `${f} ${c}`), "deny", `${f} ${c}`);
      }
      for (const c of wrong) assert.equal(may(a, sh, c), "deny", c);
      for (const c of ["echo x", "rm -rf tests", "npm install", "npx playwright install chromium", "k6 run x.js", "git commit -m x", "git push", "security find-generic-password", "security -i", "node secrets-cli.mjs list", `sh "${dir}/node.sh" "${dir}/secrets-cli.mjs" list`, `${S} secrets set`, `${S} secrets remove A`, `${S} secrets > x`, `${S} set A`, "printenv", `sh "/h/x.sh"`, "head -5", "cat x"]) assert.equal(may(a, sh, c), "deny", c);
      assert.equal(may(a, sh, `ls -d "\${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/${MODNAME}/tests.sh"`), "allow");
      for (const f of ["tests/cases/a.yaml", "tests/api/a.js", "tests/ui/a.spec.js", "playwright.config.js"]) assert.equal(may(a, "edit", f), "allow", f);
      for (const f of ["src/app.js", "package.json", ".env", "tests/config.local.yaml", "src/tests/a.js"]) assert.equal(may(a, "edit", f), "deny", f);
      assert.equal(may(a, "edit", "tests/config.yaml"), "ask");
      for (const f of [".env", "app/.env.local"]) assert.equal(may(a, "read", f), "deny", f);
      assert.equal(may(a, "webfetch", "https://example.com"), "deny");
    }
    for (const [action, resource] of [["edit", "tests/a.js"], [sh, `${S} state`], [sh, "ls"], [sub, "e2e-writer"], ["question", "*"]]) assert.equal(may("e2e-scope", action, resource), "deny");
    assert.equal(may("e2e-scope", "read", "src/app.js"), "allow");
    for (const x of ["e2e-scope", "e2e-writer"]) assert.equal(may("e2e", sub, x), "allow");
    assert.equal(may("e2e", sub, "general"), "deny");
    assert.equal(may("e2e-writer", sub, "e2e-scope"), "deny");
    assert.equal(may("e2e", sh, "git diff --name-only main...HEAD"), "allow");
    assert.equal(may("e2e", sh, "git diff --name-only --output=x"), "deny");
    assert.equal(may("e2e", sh, "git status --porcelain > x"), "deny");
  }
  assert.equal(claudeTools(frontmatter(read("claude/e2e-scope.md")).block).join(), "Read,Grep,Glob");
});

test("startup: the local commands run without a question, others ask, nothing can be added to them", () => {
  const forms = [`sh "/h/a b/mods/${MODNAME}/tests.sh"`, `sh '/h/a b/mods/${MODNAME}/tests.sh'`, `sh /h/mods/${MODNAME}/tests.sh`];
  const free = ["startup", "startup --json", "startup find", "startup find --json", "startup --env local", "startup --env local --json", "startup --json --env local",
    "startup output Backend", 'startup output "Test data"', 'startup output "Test data" --env local',
    "startup start", "startup start --env local", "startup start --for api", "startup start --for ui", "startup start --env local --for ui", "startup start --for api --env local",
    "startup stop", "startup stop --env local", "run --no-start --json"];
  const ask = ["startup --env staging", "startup start --env staging", "startup stop --env staging", "startup output Backend --env staging", "startup start --for api --env staging", "startup start --env staging --for ui"];
  const tails = ["; rm -rf x", " && rm -rf x", " || rm x", " & rm x", " | sh", " > x", " 2>&1", " < x", " $(rm x)", " `rm x`", " ${X}", "\nrm x"];
  for (const v1 of [false, true]) for (const agent of ["e2e", "e2e-writer"]) {
    const may = (c) => effectFor(rules(agent, v1), [v1 ? "bash" : "shell"], c);
    for (const f of forms) {
      for (const c of free) assert.equal(may(`${f} ${c}`), "allow", c);
      for (const c of ask) assert.equal(may(`${f} ${c}`), "ask", c);
      for (const c of [...free.filter((x) => x.startsWith("startup")), ...ask]) for (const t of tails) assert.equal(may(`${f} ${c}${t}`), "deny", c + t);
      for (const c of ["startup allow", "startup start Backend", "startup stop --all", "startup find --allow", "startup --env=staging", "startup output"]) assert.equal(may(`${f} ${c}`), "deny", c);
    }
    for (const c of ["npm run dev", "docker compose up db", "kill 1", "pkill node", "lsof -ti :8080 | xargs kill"]) assert.equal(may(c), "deny", c);
  }
});

test("startup: the agents that run commands know the rules, and the read-only one stays so", () => {
  for (const tool of TOOLS) {
    for (const name of ["e2e", "e2e-writer"]) {
      const text = read(`${tool}/${name}.md`);
      for (const part of ["startup find", "startup start", "startup output", "Startup needs your permission", "Herdr: Tests, Startup", "Only Tests starts the app", "`why <ID>`", "Something did not pass"]) assert.ok(text.includes(part), `${tool}/${name}: ${part}`);
    }
    assert.match(read(`${tool}/e2e-scope.md`), /services it needs running/);
  }
});

// Needs the Tests mod to have the `startup` commands. Nothing is allowed here, so nothing can start, and the commands are `true` anyway.
const STARTUP = /["'`]startup["'`]/.test(fs.readFileSync(path.join(MOD, "tests.mjs"), "utf8"));
test("startup: Tests takes the commands and the config example of the texts", { skip: !STARTUP && "this Tests mod has no startup commands yet" }, () => {
  const project = tmp("agents startup "), data = tmp("agents-startup-data-");
  const env = { ...process.env, HERDR_APP_HOME: data, TESTS_DATA: data, TESTS_KEYCHAIN: "/usr/bin/false", JWT_KEY: "made-up-key" };
  const run = (...args) => spawnSync("sh", [path.join(MOD, "tests.sh"), ...args], { cwd: project, env, encoding: "utf8", timeout: 50_000 });
  assert.equal(run("init").status, 0);
  fs.mkdirSync(path.join(project, "backend"));
  const example = /```yaml\n([\s\S]*?)```/.exec(read("roles/files.md"))[1].replace(/(service|task): [^#\n]+/g, "$1: true ");
  fs.writeFileSync(path.join(project, "tests/config.yaml"), `environments:\n  local:\n    api: http://localhost:8080\n${example}`);
  const check = run("check");
  assert.equal(check.status, 0, check.stdout);
  for (const args of [["startup"], ["startup", "--json"], ["startup", "--env", "local"]]) {
    const r = run(...args);
    assert.equal(r.status, 0, r.stdout);
    assert.ok(r.stdout.includes("Test data"), r.stdout);
  }
  assert.equal(run("startup", "find", "--json").status, 0);
  const start = run("startup", "start", "--for", "api");
  assert.match(start.stdout, /Startup needs your permission/);
  assert.equal(run("startup", "output", "Test data").status, 0);
  assert.equal(run("startup", "stop").status, 0);
});

test("Claude Code's write limit lets through only the tests of a project", () => {
  const root = tmp("hook "), p = path.join(root, "my shop");
  fs.mkdirSync(path.join(p, "tests/api"), { recursive: true });
  fs.writeFileSync(path.join(p, "tests/config.yaml"), "");
  const run = (file) => spawnSync("/bin/sh", ["-c", HOOK], { input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: file, content: 'a "file_path": "/etc/x" \n é' } }, null, 1), encoding: "utf8" });
  for (const f of ["tests/api/a.js", "tests/cases/a.yaml", "tests/ui/é.spec.js", "playwright.config.js"]) assert.equal(run(path.join(p, f)).status, 0, f);
  for (const f of ["src/app.js", "package.json", "tests/config.local.yaml", "lib/playwright.config.js"]) assert.equal(run(path.join(p, f)).status, 2, f);
  assert.equal(run(`${p}/tests/../src/app.js`).status, 2);
  assert.equal(run(path.join(root, "other/tests/a.js")).status, 2, "a tests folder of a project without Tests");
  assert.equal(run("").status, 2);
  assert.equal(JSON.parse(run(path.join(p, "tests/config.yaml")).stdout).hookSpecificOutput.permissionDecision, "ask");
  assert.ok(read("claude/e2e-writer.md").includes(HOOK.split("\n").map((l) => `            ${l}`).join("\n")));
  assert.ok(read("claude/e2e.md").includes("PreToolUse"));
});

test("every text names the Tests command the same way, and Tests knows the commands", async () => {
  const { parseArgs } = await import("../tests.mjs");
  const table = read("roles/command.md");
  for (const [rel, text] of Object.entries(files())) assert.doesNotMatch(text, /node\.sh|sh "[^"\n]*tests\.mjs/, `${rel} has the old two-path form`);
  for (const c of ["state --brief", "check", "list", "secrets", "why", "why ORD-001", "why ORD-001 --output", "why --run 2026-01-01T10-00-00-000Z_local_ab12 --json", "run --json", "init", "add", "new-feature", "confirm", "save", "remove"]) {
    assert.ok(table.includes(c.split(" ")[0]), c);
    assert.equal(parseArgs(c.split(" ")).command, c.split(" ")[0]);
  }
  for (const flag of ["--case", "--feature", "--failed", "--env", "--skip-missing"]) assert.ok(table.includes(flag) || table.includes("`" + flag + "`"), flag);
  assert.match(read("roles/rules.md"), /is not set\. Set it in Herdr: Tests, Secrets\./);
  parseArgs(["run", "--case", "A,B", "--feature", "x", "--failed", "--env", "local", "--json"]);
  for (const [rel, text] of Object.entries(files())) {
    for (const m of text.matchAll(/mods\/([A-Za-z0-9_-]+)/g)) assert.equal(m[1], MODNAME, rel);
  }
});

test("tests.sh passes arguments, input and the exit code on, through a linked folder with a space in its path", () => {
  const root = tmp("one path "), mods = path.join(root, "linked mods"), project = tmp("one path proj ");
  fs.symlinkSync(path.dirname(MOD), mods);
  const run = (args, input) => spawnSync("sh", [path.join(mods, MODNAME, "tests.sh"), ...args], { cwd: project, input, encoding: "utf8", env: { ...process.env, TESTS_DATA: path.join(root, "data") } });
  assert.deepEqual(JSON.parse(run(["state", "--brief"]).stdout), { empty: true });
  assert.equal(run(["nonsense"]).status, 2);
  assert.equal(run(["init"]).status, 0);
  const added = run(["new-feature"], JSON.stringify({ file: "a b.yaml" }));
  assert.equal(added.status, 1);
  assert.match(added.stdout, /needs a name/);
});

// The tools themselves read the files, in a made-up home. They start no session and call no model.
function madeHome() {
  const home = tmp("agents-home-"), project = tmp("agents-proj-");
  execFileSync(process.execPath, [path.join(HERE, "connect.mjs"), "claude", "opencode", "kilo"], { env: { ...process.env, CONNECT_HOME: home }, stdio: "ignore" });
  const env = { PATH: process.env.PATH, HOME: home, XDG_CONFIG_HOME: `${home}/.config`, XDG_DATA_HOME: `${home}/.local/share`, XDG_CACHE_HOME: `${home}/.cache`, XDG_STATE_HOME: `${home}/.local/state`, CLAUDE_CONFIG_DIR: `${home}/.claude` };
  const run = (cmd, ...args) => execFileSync(cmd, args, { env, cwd: project, encoding: "utf8", timeout: 50_000, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
  return { home, run };
}
test("Claude Code accepts the files", { skip: !has("claude") && "claude is not installed" }, () => {
  const { home, run } = madeHome();
  assert.match(run("claude", "plugin", "validate", `${home}/.claude`), /Validation passed/);
});
test("Kilo lists the three with their modes and tools", { skip: !has("kilo") && "kilo is not installed" }, () => {
  const { run } = madeHome();
  for (const name of NAMES) {
    const a = JSON.parse(run("kilo", "debug", "agent", name));
    assert.equal(a.mode, name === "e2e" ? "all" : "subagent");
    const on = Object.keys(a.tools).filter((k) => a.tools[k]);
    assert.equal(on.includes("task"), name === "e2e");
    assert.equal(on.includes("question"), name === "e2e");
    assert.equal(on.includes("bash"), name !== "e2e-scope");
    assert.equal(on.includes("edit"), name !== "e2e-scope");
  }
});
test("OpenCode lists the three with their modes", { skip: !has("opencode") && "opencode is not installed" }, () => {
  const { run } = madeHome();
  const list = JSON.parse(run("opencode", "debug", "agents", "--standalone"));
  for (const name of NAMES) {
    const a = list.find((x) => x.id === name);
    assert.ok(a, name);
    assert.equal(a.mode, name === "e2e" ? "all" : "subagent");
    assert.ok(a.system.includes(MARK));
    for (const [action, resource, effect] of rules(name, false)) assert.ok(a.permissions.some((r) => r.action === action && r.resource === resource && r.effect === effect), `${name}: ${action} ${resource}`);
  }
});

const anyPort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
// The commands and the two examples of the texts, run in a copy of a demo project (AGENTS_DEMO) with real k6 and Playwright.
const DEMO = process.env.AGENTS_DEMO;
const free = (port) => new Promise((ok) => { const s = net.createServer(); s.once("error", () => ok(false)); s.listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
test("the commands and examples in the texts work on the demo", { skip: !DEMO ? "set AGENTS_DEMO to a demo project" : !has("k6") && "k6 is not installed" }, async (t) => {
  // The demo's own ports, or free ones when something (a demo server, say) holds them: the copy is changed to match.
  const ports = (await free(13000)) && (await free(18080)) ? null : { 13000: await anyPort(), 18080: await anyPort() };
  const work = tmp("agents-demo-"), shop = path.join(work, "tests-demo"), herdr = path.join(work, "herdr");
  fs.cpSync(MOD, path.join(herdr, "mods", MODNAME), { recursive: true, filter: (f) => path.basename(f) !== "agents" });
  fs.mkdirSync(shop);
  for (const f of ["tests", "demo-server.mjs", "package.json", "playwright.config.js"]) fs.cpSync(path.join(DEMO, f), path.join(shop, f), { recursive: true });
  fs.symlinkSync(path.join(DEMO, "node_modules"), path.join(shop, "node_modules"));
  for (const f of ports ? ["demo-server.mjs", "tests/config.yaml"] : []) {
    const file = path.join(shop, f);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/13000|18080/g, (p) => ports[p]));
  }
  const server = spawn(process.execPath, ["demo-server.mjs"], { cwd: shop, env: { ...process.env, DEMO_PASSWORD: "demo-pass-123" }, stdio: ["ignore", "pipe", "inherit"] });
  t.after(() => server.kill());
  await new Promise((ok) => server.stdout.once("data", ok));
  // TESTS_KEYCHAIN keeps the real Keychain out of it.
  const env = { ...process.env, HERDR_APP_HOME: herdr, TESTS_KEYCHAIN: "/usr/bin/false", CUSTOMER_PASSWORD: "demo-pass-123", TESTS_DATA: path.join(work, "data") };
  const command = read("roles/command.md");
  const find = /```sh\n(ls -d .*)\n```/.exec(command)[1];
  const script = execFileSync("/bin/sh", ["-c", find], { env, encoding: "utf8" }).trim();
  const [, shown] = /```text\n(\/home\/you\/.*)\n```/.exec(command), line = /```text\n(sh ".*)\n```/.exec(command)[1];
  const sh = (rest, input) => spawnSync("/bin/sh", ["-c", `${line.replace(/state --brief$/, rest).replace(shown, script)}${input ? ` <<'JSON'\n${JSON.stringify(input)}\nJSON` : ""}`], { cwd: shop, env, encoding: "utf8", timeout: 50_000 });
  const ok = (rest, input, code = 0) => { const r = sh(rest, input); assert.equal(r.status, code, `${rest}: ${r.stdout}${r.stderr}`); return r.stdout; };
  const state = () => JSON.parse(ok("state --brief"));
  const sha = (f) => state().features.find((x) => x.file === `tests/cases/${f}`).sha;
  const tools = state().tools;
  assert.deepEqual([tools.k6, tools.playwright], [true, true]);
  ok("check"); ok("list"); ok("init");
  const secrets = ok("secrets");
  assert.ok(JSON.parse(secrets).secrets.some((x) => x.name === "CUSTOMER_PASSWORD" && x.set && x.from === "environment"));
  assert.ok(!secrets.includes("demo-pass-123"), "names only, never a value");
  assert.equal(JSON.parse(ok("run --json --case ORD-001")).counts.failed, 0);
  ok("run --env local --feature orders", null, 1);
  ok("run --failed", null, 1);
  assert.match(ok("run --env production", null, 2), /run: never/);

  const [k6, ui] = [...read("roles/writer.md").matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]);
  fs.writeFileSync(path.join(shop, "tests/api/example.js"), k6);
  const spec = path.join(shop, "tests/ui/refusal.spec.js");
  fs.writeFileSync(spec, ui);
  ok("new-feature", { file: "example.yaml", feature: "Example", next: { id: "ORD-009", title: "refused", type: "api", script: "tests/api/example.js", signed_in_as: "customer", data: { qty: 11 } } });
  ok("add", { file: "example.yaml", seen: sha("example.yaml"), next: { id: "ORD-010", title: "shows why an order was refused", type: "ui", signed_in_as: "customer", data: { qty: 11 } } });
  for (const [id, file, right, wrong] of [["ORD-009", path.join(shop, "tests/api/example.js"), "422", "201"], ["ORD-010", spec, '"New order", await', '"Other", await']]) {
    const counts = () => JSON.parse(sh(`run --case ${id} --json`).stdout).counts;
    assert.equal(counts().failed, 0, id);
    const good = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, good.replace(right, wrong));
    assert.equal(counts().failed, 1, `${id} must be able to fail`);
    fs.writeFileSync(file, good);
    assert.equal(counts().failed, 0, id);
    assert.equal(JSON.parse(ok("confirm", { id })).ok, true);
  }
  ok("save", { file: "example.yaml", id: "ORD-010", seen: sha("example.yaml"), next: { id: "ORD-010", title: "renamed", type: "ui", signed_in_as: "customer", data: { qty: 11 } } });
  ok("remove", { file: "example.yaml", id: "ORD-010", seen: sha("example.yaml") });
  const missing = spawnSync("/bin/sh", ["-c", find], { env: { ...env, HERDR_APP_HOME: path.join(work, "nowhere") } });
  assert.notEqual(missing.status, 0);
});
