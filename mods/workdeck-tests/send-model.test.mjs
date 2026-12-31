// What is sent to an agent: the text, the groups by first error, the agents to choose from, and the mark that stays.
import test from "node:test";
import assert from "node:assert/strict";
import * as S from "./send-model.js";

const CMD = 'sh "/home/demo/.config/herdr-app/mods/workdeck-tests/tests.sh"';
const RUN = "2026-01-01T10-00-00-000Z_local_ab12.json";
const refused = (id, path = "/orders") => ({ id, status: "error", output: { errors: [{ n: 2, text: `02:08:40 warning: Request Failed: Get "http://localhost:8080${path}": dial tcp 127.0.0.1:8080: connect: connection refused` }] } });

test("the first error of a case: the first error line of its output, else its message, else nothing", () => {
  assert.equal(S.firstError({ output: { errors: [{ text: "← 500 POST http://x/orders" }, { text: "later" }] }, message: "msg" }), "← 500 POST http://x/orders");
  assert.equal(S.firstError({ message: "\nthe script failed: boom\nmore" }), "the script failed: boom");
  assert.equal(S.firstError({ status: "failed" }), null);
});

test("cases with the same first error go together: the time and the case's own id do not make them differ", () => {
  const cases = [
    { id: "ORD-006", status: "failed", output: { errors: [{ text: "← 500 POST http://localhost:8080/orders (41 ms)" }] } },
    { id: "ORD-004", status: "error", message: "the script failed: ORD-004 has no data" },
    { id: "CHK-001", status: "failed", output: { errors: [{ text: "← 500 POST http://localhost:8080/orders (12 ms)" }] } },
    { id: "ORD-005", status: "error", message: "the script failed: ORD-005 has no data" },
    { id: "ORD-009", status: "failed" },
    { id: "ORD-001", status: "passed" },
  ];
  const g = S.groupsOf(cases);
  assert.deepEqual(g.map((x) => [x.cases.map((c) => c.id), x.same]), [[["ORD-006", "CHK-001"], true], [["ORD-004", "ORD-005"], true], [["ORD-009"], false]]);
  assert.equal(g[0].words, "POST /orders answered 500");
  assert.equal(g[2].words, "failed, and it did not say why");
  assert.equal(S.causeKey(refused("A-1")), S.causeKey(refused("A-2")));
  assert.notEqual(S.causeKey(refused("A-1")), S.causeKey(refused("A-2", "/health")), "another address is another cause");
  assert.equal(S.groupsOf([refused("A-1"), refused("A-2")])[0].words.startsWith("Nothing answered: Request Failed"), true);
});

test("a few words for a first error", () => {
  assert.equal(S.causeWords("✕ step 2: total: expected 90000, got 100000"), "step 2: total was 100000, not 90000");
  assert.equal(S.causeWords("Error: Cannot read property 'name' of undefined"), "Error: Cannot read property 'name' of undefined", "not Error: Error:");
  assert.equal(S.causeWords("printed error: order 9 answered 500"), "The script printed an error: order 9 answered 500");
  assert.ok(S.causeWords("x".repeat(500)).length <= 120);
});

test("the text for one case: Explain changes nothing, Explain and fix runs it again and keeps what the case expects", () => {
  const one = { command: CMD, folder: "/home/demo/shop", run: RUN, environment: "local", cases: [{ id: "ORD-006", title: "New order  in the list", headline: 'Step 3 did not pass: the page never showed "Order created".' }] };
  const e = S.sentText({ ...one, mode: "explain" });
  assert.deepEqual(e.split("\n"), [
    'Explain why the test case ORD-006 "New order in the list" did not pass. Change nothing.',
    "",
    'Tests saw:  Step 3 did not pass: the page never showed "Order created".',
    `Details:    ${CMD} why ORD-006 --run 2026-01-01T10-00-00-000Z_local_ab12`,
    `Output:     ${CMD} why ORD-006 --run 2026-01-01T10-00-00-000Z_local_ab12 --output`,
    "",
    "Run these in /home/demo/shop .",
  ]);
  const f = S.sentText({ ...one, mode: "fix", environment: "staging" });
  assert.match(f, /^Explain why the test case ORD-006 "New order in the list" did not pass, then fix the cause and run the case again\. Do not change what the case expects without telling me\.\n/);
  assert.ok(f.includes(`Run again:  ${CMD} run --case ORD-006 --env staging`));
  assert.ok(!e.includes("Run again"), "Explain gives no command that runs anything");
  assert.ok(e.length < 700, "short enough for a small model");
});

test("the text for several cases lists the groups, and the one for a step and for a run that ended early", () => {
  const cases = [{ id: "ORD-006", headline: "a" }, { id: "CHK-001", headline: "b" }, { id: "ORD-004", headline: "c" }];
  const groups = [{ words: "POST /orders answered 500", same: true, cases: [{ id: "ORD-006" }, { id: "CHK-001" }] }, { words: "The test itself broke", same: false, cases: [{ id: "ORD-004" }] }];
  const t = S.sentText({ mode: "fix", command: CMD, run: RUN, cases, groups });
  assert.match(t, /^Explain why these 3 test cases did not pass, then fix the cause and run them again\. Do not change what a case expects without telling me\./);
  assert.ok(t.includes("1. ORD-006, CHK-001 (the same first error): POST /orders answered 500"));
  assert.ok(t.includes("2. ORD-004: The test itself broke"));
  assert.ok(t.includes(`Details for each:  ${CMD} why <ID> --run 2026-01-01T10-00-00-000Z_local_ab12`));
  assert.ok(t.includes(`${CMD} run --case ORD-006,CHK-001,ORD-004`));
  assert.match(S.sentText({ mode: "explain", command: CMD, run: RUN, cases }), /^Explain why these 3 test cases did not pass\. Change nothing\.\n\n1\. ORD-006: a\n/);

  const step = S.sentText({ mode: "explain", command: CMD, environment: "local", step: { name: "Backend", headline: "Backend ended too early" } });
  assert.match(step, /^Explain why the startup step "Backend" of the tests did not start\. Change nothing\./);
  assert.ok(step.includes(`Output:     ${CMD} startup output "Backend" --env local --lines 200`));
  assert.match(S.sentText({ mode: "fix", command: CMD, step: { name: "Backend", headline: "x" } }), /Do not start or stop the app yourself/);

  const ended = S.sentText({ mode: "explain", command: CMD, run: RUN, ended: { headline: "The runner stopped after 4 of 24 cases." } });
  assert.match(ended, /^Explain why the test run ended early\. Change nothing\./);
  assert.ok(ended.includes(`Output:     ${CMD} why --run 2026-01-01T10-00-00-000Z_local_ab12 --output`));
});

test("the text holds only what it is given: a value that is already dots stays dots", () => {
  const t = S.sentText({ mode: "explain", command: CMD, run: RUN, cases: [{ id: "A-1", title: "Sign in", headline: 'Step 1 did not pass: token was "••••••••", not "x".' }] });
  assert.ok(t.includes('token was "••••••••"'));
  assert.doesNotMatch(t, /password|Bearer/i);
});

test("the agents to choose from: this computer's, this space first, one that asks something cannot be chosen", () => {
  const agents = [
    { address: "t9", pane: "p9", space: "other", space_name: "notes", tab: "tb9", tab_name: "Notes", status: "idle", program: { name: "Kilo Code" }, title: "t9", pane_name: null },
    { address: "t1", pane: "p1", space: "here", space_name: "shop", tab: "tb1", tab_name: "Add product search", status: "done", program: { name: "Kilo Code" }, title: "Add product search", pane_name: null },
    { address: "box/t3", pane: "p3", space: "here", tab: "tb3", tab_name: "Far", status: "idle", program: { name: "Claude Code" }, title: "x", pane_name: null },
    { address: "t2", pane: "p2", space: "here", space_name: "shop", tab: "tb2", tab_name: "Fix cart rounding", status: "blocked", program: { name: "Claude Code" }, title: "t2", pane_name: "Cart" },
  ];
  const rows = S.agentRows(agents, "here");
  assert.deepEqual(rows.map((r) => [r.address, r.name, r.sub, r.here, r.blocked]), [
    ["t1", "Add product search", "Kilo Code  ·  waiting for you", true, false],
    ["t2", "Cart", "Claude Code  ·  asks you something", true, true],
    ["t9", "Notes", "Kilo Code  ·  waiting for you  ·  notes", false, false],
  ]);
  assert.deepEqual(S.agentRows(null, "here"), []);
});

test("the mark of what was sent: found by id and run, its words, and when sending again asks first", () => {
  const now = Date.parse("2026-01-01T14:40:00Z");
  const marks = [
    { ids: ["ORD-006", "CHK-001"], run: "b.json", mode: "fix", at: "2026-01-01T14:35:00Z", agent: { name: "Add product search", program: "Kilo Code", tab_name: "Add product search" } },
    { ids: ["ORD-006"], run: "a.json", mode: "explain", at: "2026-01-01T12:00:00Z", agent: null },
    { ids: ["step:Backend"], run: "a.json", mode: "explain", at: "2026-01-01T14:39:30Z", agent: { name: "Claude Code", program: "Claude Code", tab_name: "a new tab", fresh: true } },
  ];
  assert.equal(S.markOf(marks, "ORD-006"), marks[0], "the newest");
  assert.equal(S.markOf(marks, "ORD-006", "a.json"), marks[1], "of that run");
  assert.equal(S.markOf(marks, "CHK-001", "a.json"), null);
  assert.equal(S.markOf(marks, "step:Backend", "zzz.json"), marks[2], "a step is not of one run");
  assert.equal(S.markOf(null, "x"), null);
  const when = () => "14:35";
  assert.deepEqual(S.markWords(marks[0], when), { title: "Sent to Add product search", sub: "Kilo Code  ·  Explain and fix  ·  14:35" });
  assert.deepEqual(S.markWords(marks[1], when), { title: "Copied for an agent", sub: "Explain  ·  14:35" });
  assert.deepEqual(S.markWords(marks[2], when), { title: "Sent to a new tab", sub: "Claude Code  ·  a new tab  ·  Explain  ·  14:35" });
  assert.equal(S.sentJustNow(marks[0], now), "5 min ago");
  assert.equal(S.sentJustNow(marks[2], now), "less than a minute ago");
  assert.equal(S.sentJustNow(marks[1], now), null, "long ago: no question");
  assert.equal(S.sentJustNow(null, now), null);
  assert.equal(S.AGAIN_MS, 600_000);
});
