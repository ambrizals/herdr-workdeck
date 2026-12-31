// Startup without processes: the config and its mistakes, the local file, permission, which steps a run needs, what is
// found in a project, and writing the steps into tests/config.yaml.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadProject, readyOf } from "./config.mjs";
import { project, SCRATCH } from "./startup-fixtures.mjs";
import { receive, shownSteps } from "./startup-allow.mjs";
import { findCommands } from "./startup-find.mjs";
import { saveStartup, sharedSteps } from "./startup-save.mjs";
import { kindsOf, neededSteps, permission, printOf, startupLines } from "./startup.mjs";

const SPEC = `      - name: Database         # required, unique in the environment
        service: docker compose up db     # keeps running
        ready: port 5432
      - name: Test data
        task: npm run db:seed
        in: backend
      - name: Backend
        service: npm run dev
        in: backend
        env: { JWT_KEY: $JWT_KEY }        # $NAME is a secret
        ready: http://localhost:8080/health
        wait: 60
      - name: Frontend
        service: npm run dev
        in: frontend
        ready: http://localhost:3000
        for: ui
`;
const local = (p) => loadProject(p.root).config.environments.local;

test("the example of the agreement reads as written, with its defaults", () => {
  const p = project(SPEC, { more: "    after_run: keep\n" });
  fs.mkdirSync(path.join(p.root, "frontend"));
  const r = loadProject(p.root);
  assert.deepEqual(r.problems, []);
  const e = r.config.environments.local;
  assert.equal(e.after_run, "keep");
  assert.deepEqual(e.start.map((s) => [s.name, s.kind, s.command, s.in, s.readyText, s.wait, s.for]), [
    ["Database", "service", "docker compose up db", "", "port 5432", 60, null], ["Test data", "task", "npm run db:seed", "backend", null, 60, null],
    ["Backend", "service", "npm run dev", "backend", "http://localhost:8080/health", 60, null], ["Frontend", "service", "npm run dev", "frontend", "http://localhost:3000", 60, "ui"]]);
  assert.deepEqual(e.start[2].env, { JWT_KEY: "$JWT_KEY" });
  assert.deepEqual(r.secrets, ["JWT_KEY"]);
  assert.deepEqual([readyOf("port 5432"), readyOf("text Listening on"), readyOf("https://x.test/h"), readyOf("port 0"), readyOf("ftp://x"), readyOf("soon")],
    [{ type: "port", port: 5432 }, { type: "text", text: "Listening on" }, { type: "http", url: "https://x.test/h" }, null, null, null]);
});

test("every mistake is reported with its file and step", () => {
  const p = project(`      - name: Backend
        service: npm run dev
      - name: Backend
        task: echo
        ready: port 1
      - name: "Bad;name"
        task: echo
      - name: Both
        service: a
        task: b
        ready: port 2
      - name: Out
        task: echo
        in: ../elsewhere
      - name: Abs
        task: echo
        in: /tmp
      - name: Odd
        task: echo
        wait: 0
        for: both
        env: { "bad name": x }
        colour: red
      - just text
`, { more: "    after_run: maybe\n" });
  const got = loadProject(p.root).problems.map((x) => `${x.file}: ${x.message}`);
  for (const part of ["tests/config.yaml: environment local: after_run must be \"keep\" or \"stop\"",
    "start step 1 (Backend): a service needs ready:", "start step 2 (Backend): this name is used twice", "start step 2 (Backend): a task has no ready",
    "start step 3 (Bad;name): name is required: letters, digits, spaces and . _ - only", "start step 4 (Both): needs exactly one of service:",
    "start step 5 (Out): in must be a folder inside the project", "start step 6 (Abs): in must be a folder inside the project",
    "start step 7 (Odd): wait must be a whole number", "start step 7 (Odd): for must be \"api\" or \"ui\"", "start step 7 (Odd): env name \"bad name\"", "start step 7 (Odd): unknown setting \"colour\"",
    "start step 8: must be a map"]) assert.ok(got.some((g) => g.includes(part)), `${part}\n${got.join("\n")}`);
  const text = project(null);
  fs.appendFileSync(path.join(text.root, "tests/config.yaml"), "    start: text\n");
  assert.deepEqual(loadProject(text.root).problems.map((x) => x.message), ["environment local: start must be a list of steps"]);
  assert.equal(loadProject(project(`      - name: ${"x".repeat(41)}\n        task: echo\n`).root).problems.length, 1);
});

test("in: may not leave the project through a link", () => {
  const p = project("      - name: Seed\n        task: echo\n        in: linked\n      - name: Deep\n        task: echo\n        in: backend/up/x\n");
  const outside = fs.mkdtempSync(path.join(SCRATCH, "outside-"));
  fs.mkdirSync(path.join(outside, "x"));
  fs.symlinkSync(outside, path.join(p.root, "linked"));
  fs.symlinkSync(outside, path.join(p.root, "backend/up"));
  assert.deepEqual(loadProject(p.root).problems.map((x) => x.message), ["environment local: start step 1 (Seed): in: linked leaves the project through a link", "environment local: start step 2 (Deep): in: backend/up/x leaves the project through a link"]);
  fs.rmSync(path.join(p.root, "linked"));
  fs.symlinkSync(path.join(p.root, "backend"), path.join(p.root, "linked"));
  assert.equal(loadProject(p.root).problems.length, 1, "a link that stays inside is fine");
});

test("config.local.yaml changes a step by its name, adds steps, and its mistakes name it", () => {
  const p = project(SPEC, { local: "environments:\n  local:\n    after_run: stop\n    start:\n      - name: Backend\n        in: .\n        ready: http://localhost:9999/health\n      - name: Mail\n        service: mailpit\n        ready: port 1025\n" });
  const e = local(p);
  assert.equal(e.after_run, "stop");
  assert.deepEqual(e.start.map((s) => s.name), ["Database", "Test data", "Backend", "Frontend", "Mail"]);
  const backend = e.start[2];
  assert.deepEqual([backend.command, backend.in, backend.readyText, backend.file, backend.local], ["npm run dev", "", "http://localhost:9999/health", "tests/config.yaml", ["name", "in", "ready"]]);
  assert.equal(e.start[4].file, "tests/config.local.yaml");
  fs.writeFileSync(path.join(p.root, "tests/config.local.yaml"), "environments:\n  local:\n    start:\n      - name: Backend\n        wait: soon\n      - name: New\n        service: x\n");
  assert.deepEqual(loadProject(p.root).problems.map((x) => [x.file, x.message.split(":").slice(0, 2).join(":")]), [["tests/config.local.yaml", "environment local: start step 3 (Backend)"], ["tests/config.local.yaml", "environment local: start step 5 (New)"]]);
});

test("permission is for exactly this folder, environment, name, kind, command, folder and env", () => {
  const p = project(SPEC);
  const steps = () => local(p).start;
  assert.deepEqual([...permission(p.dir, p.root, "local", steps()).values()].map((x) => x.allowed), [false, false, false, false]);
  p.allow();
  assert.deepEqual([...permission(p.dir, p.root, "local", steps()).values()].map((x) => x.allowed), [true, true, true, true]);
  const base = steps()[2], print = printOf(p.root, "local", base);
  for (const change of [{ command: "npm run dev -- --inspect" }, { kind: "task" }, { in: "" }, { env: {} }, { env: { JWT_KEY: "plain" } }, { env: { JWT_KEY: "$JWT_KEY", DEBUG: "1" } }, { name: "Backend 2" }]) {
    assert.notEqual(printOf(p.root, "local", { ...base, ...change }), print, JSON.stringify(change));
  }
  assert.notEqual(printOf(p.root, "staging", base), print);
  assert.notEqual(printOf(`${p.root}-copy`, "local", base), print);
  assert.equal(printOf(p.root, "local", { ...base, wait: 5, for: "ui", ready: null }), print, "wait, for and ready are not part of it");
  // A change through the local file asks again too, and says what was allowed before.
  fs.writeFileSync(path.join(p.root, "tests/config.local.yaml"), "environments:\n  local:\n    start:\n      - name: Test data\n        task: npm run db:reset && npm run db:seed\n");
  const now = permission(p.dir, p.root, "local", steps());
  assert.deepEqual([...now.values()].map((x) => x.allowed), [true, false, true, true]);
  assert.equal(now.get("Test data").was.command, "npm run db:seed");
  // Kept outside the project.
  assert.ok(!path.resolve(p.dir).startsWith(p.root));
});

test("the tab's way to allow: one request with a one-time word, and nothing else", async () => {
  const p = project(SPEC);
  const ready = path.join(p.data, "allow.ready");
  const waiting = receive(ready, { dir: p.dir, timeout: 5000 });
  for (let i = 0; i < 100 && !fs.existsSync(ready); i++) await new Promise((r) => setTimeout(r, 20));
  const at = JSON.parse(fs.readFileSync(ready, "utf8"));
  assert.equal(fs.statSync(ready).mode & 0o777, 0o600);
  const shown = local(p).start.slice(0, 2).map(({ name, kind, command, in: dir, env }) => ({ name, kind, command, in: dir, env }));
  const post = (token, body) => fetch(`http://127.0.0.1:${at.port}/allow`, { method: "POST", headers: { "x-token": token }, body: JSON.stringify(body) }).then((r) => r.json());
  assert.equal((await post("guess", { project: p.root, environment: "local", steps: shown })).ok, false);
  assert.deepEqual([...permission(p.dir, p.root, "local", local(p).start).values()].map((x) => x.allowed), [false, false, false, false]);
  assert.deepEqual(await post(at.token, { project: p.root, environment: "local", steps: shown }), { ok: true });
  await waiting;
  assert.deepEqual([...permission(p.dir, p.root, "local", local(p).start).values()].map((x) => x.allowed), [true, true, false, false], "exactly what was shown");
  assert.equal(shownSteps({ project: p.root, environment: "local", steps: [{ name: "x", kind: "service" }] }), null);
  assert.equal(shownSteps({ project: "relative", environment: "local", steps: shown }), null);
});

test("only the steps the chosen cases need", () => {
  const cases = [{ id: "A", type: "api", needs: [], signed_in_as: null }, { id: "U", type: "ui", needs: [{ case: "A" }], signed_in_as: "shopper" },
    { id: "L", type: "ui", needs: [], signed_in_as: null }, { id: "B", type: "api", needs: [], signed_in_as: "shopper" }];
  const signs = { shopper: { ui_case: "L" } };
  assert.deepEqual([...kindsOf(cases, signs, ["A"])], ["api"]);
  assert.deepEqual([...kindsOf(cases, signs, ["L"])], ["ui"]);
  assert.deepEqual([...kindsOf(cases, signs, ["U"])].sort(), ["api", "ui"]);
  assert.deepEqual([...kindsOf(cases, { shopper: { request: "POST /login" } }, ["L"])], ["ui"]);
  const steps = [{ name: "Db", for: null }, { name: "Api", for: "api" }, { name: "Web", for: "ui" }];
  assert.deepEqual(neededSteps(steps, new Set(["api"])).map((s) => s.name), ["Db", "Api"]);
  assert.deepEqual(neededSteps(steps, new Set(["ui"])).map((s) => s.name), ["Db", "Web"]);
  assert.deepEqual(neededSteps(steps, new Set(), "Web").map((s) => s.name), ["Web"]);
});

test("the lines a terminal shows", () => {
  assert.deepEqual(startupLines([
    { name: "Database", state: "was_running" }, { name: "Test data", state: "finished", seconds: 3.1 }, { name: "Backend", state: "running", seconds: 2.4 }, { name: "Frontend", state: "not_needed" },
  ]), ["Startup  Database   was running", "Startup  Test data  finished in 3.1 s", "Startup  Backend    ready in 2.4 s", "Startup  Frontend   not needed"]);
  assert.deepEqual(startupLines([{ name: "Backend", state: "failed", message: "ended after 1.2 s with code 1", lines: ["Error: Cannot find module"] }, { name: "Web", state: "off" }]),
    ["Startup  Backend  did not start: ended after 1.2 s with code 1", "    Error: Cannot find module", "Startup  Web      not started"]);
});

test("find reads package.json scripts and compose files, one or two folders deep, and runs nothing", () => {
  const p = project(null, { api: "http://localhost:8080" });
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(p.root, rel)), { recursive: true }); fs.writeFileSync(path.join(p.root, rel), text); };
  write("docker-compose.yml", "services:\n  db:\n    image: postgres:16\n    ports:\n      - \"5432:5432\"\n  mail:\n    image: axllent/mailpit\nvolumes:\n  data:\n");
  write("backend/package.json", JSON.stringify({ scripts: { dev: "node --watch src/server.js", "db:seed": "node seed.js", test: "node --test", build: "tsc" } }));
  write("apps/frontend/package.json", JSON.stringify({ scripts: { dev: "vite --port 3000", storybook: "storybook dev" } }));
  write("apps/frontend/pnpm-lock.yaml", "");
  write("node_modules/x/package.json", JSON.stringify({ scripts: { dev: "no" } }));
  write("a/b/c/package.json", JSON.stringify({ scripts: { dev: "too deep" } }));
  write("broken/package.json", "{ not json");
  const found = findCommands(p.root, { api: "http://localhost:8080", ui: "http://localhost:3000" });
  assert.deepEqual(found.map((c) => [c.name, c.kind, c.command, c.in, c.source, c.ready, c.for, c.suggested]), [
    ["Database", "service", "docker compose up db", "", "docker-compose.yml", "port 5432", null, true],
    ["Mail", "service", "docker compose up mail", "", "docker-compose.yml", null, null, true],
    ["Test data", "task", "npm run db:seed", "backend", "backend/package.json", null, null, true],
    ["Backend", "service", "npm run dev", "backend", "backend/package.json", "http://localhost:8080", null, true],
    ["Frontend", "service", "pnpm run dev", "apps/frontend", "apps/frontend/package.json", "http://localhost:3000", "ui", true],
    ["Storybook", "service", "pnpm run storybook", "apps/frontend", "apps/frontend/package.json", "http://localhost:6006", null, false],
  ]);
});

test("saving the steps changes only their lines, and removing the last one gives the file back as it was", () => {
  const before = "# The shop\nenvironments:\n  local:   # this Mac\n    ui: http://localhost:3000\n    api: http://localhost:8080 # the API\n\n  staging:\n    api: https://staging.example.test\n    run: never\n\nsign_ins:\n  shopper:\n    request: POST /login\n";
  const p = project(null);
  const file = path.join(p.root, "tests/config.yaml");
  fs.writeFileSync(file, before);
  const steps = [{ name: "Database", service: "docker compose up db", ready: "port 5432" }, { name: "Backend", service: "npm run dev", in: "backend", env: { JWT_KEY: "$JWT_KEY" }, ready: "http://localhost:8080/health", wait: 30, for: "" }];
  let r = saveStartup({ root: p.root, environment: "local", seen: sharedSteps(p.root, "local").seen, steps });
  assert.equal(r.ok, true, JSON.stringify(r));
  const text = fs.readFileSync(file, "utf8");
  assert.equal(text, before.replace("    api: http://localhost:8080 # the API\n", "    api: http://localhost:8080 # the API\n    start:\n      - name: Database\n        service: docker compose up db\n        ready: port 5432\n      - name: Backend\n        service: npm run dev\n        in: backend\n        env:\n          JWT_KEY: $JWT_KEY\n        ready: http://localhost:8080/health\n        wait: 30\n"));
  assert.deepEqual(local(p).start.map((s) => s.name), ["Database", "Backend"]);
  // One step changes: the other step's lines, and a comment on them, stay.
  fs.writeFileSync(file, text.replace("        ready: port 5432\n", "        ready: port 5432   # the usual one\n"));
  const now = sharedSteps(p.root, "local");
  r = saveStartup({ root: p.root, environment: "local", seen: now.seen, steps: [now.steps[0], { ...now.steps[1], service: "npm start" }], after_run: "stop" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const third = fs.readFileSync(file, "utf8");
  assert.ok(third.includes("        ready: port 5432   # the usual one\n") && third.includes("        service: npm start\n") && third.includes("    after_run: stop\n"));
  assert.equal(local(p).after_run, "stop");
  assert.deepEqual(saveStartup({ root: p.root, environment: "local", seen: now.seen, steps: [] }).reason, "changed");
  assert.equal(saveStartup({ root: p.root, environment: "local", seen: r.sha, steps: [{ name: "x;y", task: "echo" }] }).reason, "invalid");
  assert.equal(saveStartup({ root: p.root, environment: "moon", seen: r.sha, steps: [] }).reason, "missing");
  assert.equal(fs.readFileSync(file, "utf8"), third, "a refused save writes nothing");
  r = saveStartup({ root: p.root, environment: "local", seen: r.sha, steps: [] });
  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});
