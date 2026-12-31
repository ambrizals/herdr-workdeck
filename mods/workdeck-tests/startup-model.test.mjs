// The logic of the Startup view: the form and the file, the words of a state and of a failure, what is asked, events.
import test from "node:test";
import assert from "node:assert/strict";
import * as S from "./startup-model.js";

test("a step goes from the file to the form and back unchanged", () => {
  for (const s of [
    { name: "Database", service: "docker compose up db", ready: "port 5432" },
    { name: "Test data", task: "npm run db:seed", in: "backend" },
    { name: "Backend", service: "npm run dev", in: "backend", env: { JWT_KEY: "$JWT_KEY" }, ready: "http://localhost:8080/health", wait: 90 },
    { name: "Frontend", service: "npm run dev", in: "frontend", ready: "text Local:", for: "ui" },
  ]) assert.deepEqual(S.toFile(S.fromFile(s)), s);
  assert.deepEqual(S.toFile({ ...S.fromFile({ name: "A", task: "x", wait: 60, in: "./web/" }) }), { name: "A", task: "x", in: "web" });
  assert.equal(S.sameStep(S.fromFile({ name: "A", task: "x" }), S.fromFile({ name: "A", task: "x", wait: 60 })), true);
});

test("the form says what is wrong in plain words", () => {
  const d = S.fromFile({ name: "Backend", service: "npm run dev", ready: "http://localhost:8080" });
  assert.deepEqual(S.draftProblems(d), []);
  assert.match(S.draftProblems(d, ["Backend"])[0], /already called Backend/);
  const bad = { ...d, name: "a;b", command: " ", in: "../x", address: "localhost", wait: "0", api: false, ui: false };
  assert.equal(S.draftProblems(bad).length, 6);
  assert.match(S.draftProblems({ ...d, ready: "port", port: "70000" })[0], /Port/);
  assert.match(S.draftProblems({ ...d, ready: "text", text: "" })[0], /Text/);
  assert.deepEqual(S.draftProblems({ ...d, kind: "task", address: "" }), []);
});

test("the words of each state", () => {
  const w = (s) => { const x = S.stateWords(s, 20_000); return `${x.words}${x.extra ? ` · ${x.extra}` : ""}`; };
  assert.equal(w({ state: "was_running", message: "port 5432 answered" }), "Was running · port 5432 answered");
  assert.equal(w({ state: "finished", seconds: 3.1 }), "Finished · 3.1 s");
  assert.equal(w({ state: "running", seconds: 2.4 }), "Running · ready in 2.4 s");
  assert.equal(w({ state: "starting", since: 14_000, wait: 60 }), "Starting · 6 s of 60 s");
  assert.equal(w({ state: "failed" }), "Did not start");
  assert.equal(w({ state: "off" }), "Not started");
  assert.equal(w({ state: "not_allowed", changed: {} }), "Needs your permission · it has changed");
  assert.equal(w({ state: "not_needed" }), "Not needed");
});

test("what a step that did not start says", () => {
  assert.deepEqual(S.failure({ name: "Backend", kind: "service", why: "ended", message: "ended after 1.2 s with code 1" }),
    { title: "Backend ended too early", why: "It ended after 1.2 s with code 1, before it was ready.", actions: ["edit", "again"] });
  assert.equal(S.failure({ name: "Frontend", kind: "service", why: "late", message: "http://localhost:3000 gave no answer in 60 s" }).title, "Frontend is not ready");
  assert.deepEqual(S.failure({ name: "Frontend", kind: "service", why: "late", message: "x" }).actions, ["wait", "edit"]);
  assert.equal(S.failure({ name: "Backend", kind: "service", why: "port", port: 8080, program: "java", message: "x" }).title, "Port 8080 is used by something else");
  const task = S.failure({ name: "Test data", kind: "task", why: "task", message: "ended after 0.4 s with code 1" }, ["Backend", "Frontend"]);
  assert.deepEqual([task.title, task.why], ["Test data did not finish", "The command ended after 0.4 s with code 1. Backend and Frontend were not started."]);
  assert.equal(S.failure({ name: "Seed", kind: "task", why: "folder", message: "the folder x is not there" }).why, "The folder x is not there.");
});

test("a command is shown as it is: what could hide something is written out", () => {
  assert.equal(S.plain("npm run dev"), "npm run dev");
  assert.equal(S.plain("echo ok\nrm -rf ~"), "echo ok\\nrm -rf ~");
  assert.equal(S.plain("a\u202egnp.exe\u200b\x1b[2K\tb"), "a\\u202egnp.exe\\u200b\\x1b[2K\\tb");
  assert.equal(S.plain("café ünïcode 日本"), "café ünïcode 日本");
});

test("the question shows new commands whole, and of a changed one what changed", () => {
  const step = { name: "Test data", kind: "task", command: "npm run db:reset && npm run db:seed", in: "backend", env: {} };
  assert.deepEqual(S.askLines(step), { name: "Test data", folder: "backend", lines: [{ text: step.command, sign: "" }] });
  assert.deepEqual(S.askLines({ ...step, was: { kind: "task", command: "npm run db:seed", in: "backend", env: {} } }).lines,
    [{ text: "npm run db:seed", sign: "-" }, { text: step.command, sign: "+" }]);
  const moved = S.askLines({ ...step, in: "", env: { A: "$A" }, was: { kind: "service", command: step.command, in: "backend", env: {} } });
  assert.deepEqual(moved.lines, [{ text: "in backend", sign: "-" }, { text: "a service", sign: "-" }, { text: "env A=$A", sign: "+" }, { text: "in ./", sign: "+" }, { text: "a task", sign: "+" }]);
  assert.deepEqual(S.shownSteps([{ ...step, file: "x", was: null, state: "off" }]), [{ name: "Test data", kind: "task", command: step.command, in: "backend", env: {} }]);
});

test("the events of a start, how far it is, and its bars", () => {
  const text = ['{"event":"start","total":2}', '{"event":"startup","steps":[{"name":"A","state":"starting"}]}', '{"event":"startup","steps":[{"name":"A","state":"running","seconds":2},{"name":"B","state":"starting","since":1000},{"name":"C","state":"not_needed"},{"name":"D","state":"was_running"}]}', '{"event":"startup","st'].join("\n");
  const r = S.readStartup(text);
  assert.equal(r.steps.length, 4);
  assert.equal(r.end, null);
  assert.deepEqual(S.progress(r.steps), { ready: 2, of: 3 });
  const b = S.bars(r.steps, 7000);
  assert.deepEqual(b.map((x) => [x.name, Math.round(x.from * 100), Math.round(x.size * 100), x.dot]), [["A", 0, 25, false], ["B", 25, 75, false], ["C", 100, 0, false], ["D", 100, 0, true]]);
  assert.equal(S.readStartup(`${text}\n{"event":"end","code":2,"permission":["A"]}\n`).end.code, 2);
  assert.deepEqual(S.readStartup("").steps, null);
});

test("order, names and found commands", () => {
  assert.deepEqual(S.moved(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
  assert.deepEqual(S.moved(["a", "b"], 0, -1), ["a", "b"]);
  assert.equal(S.freeName("Step", ["Step", "Step 2"]), "Step 3");
  assert.deepEqual(S.foundStep({ name: "Frontend", kind: "service", command: "npm run dev", in: "frontend", ready: "http://localhost:3000", for: "ui" }), { name: "Frontend", service: "npm run dev", in: "frontend", ready: "http://localhost:3000", for: "ui" });
  assert.deepEqual(S.foundStep({ name: "Seed", kind: "task", command: "npm run db:seed", in: "", ready: null, for: null }), { name: "Seed", task: "npm run db:seed" });
});
