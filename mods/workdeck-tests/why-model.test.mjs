// "What happened" in words: each kind of not passed has its headline, says whether it is about the app, and what to try.
import test from "node:test";
import assert from "node:assert/strict";
import * as W from "./why-model.js";
import { failure } from "./startup-model.js";

const check = { id: "ORD-004", type: "api", status: "failed", where: "tests/api/orders.js:14", steps: [{ do: "ask for the orders" }, { do: "ask for the total with the coupon" }],
  checks: [{ step: 1, name: "status", ok: true, expected: 200, actual: 200 }, { step: 2, name: "total", ok: false, expected: 90000, actual: 100000 }, { step: 2, name: "coupon", ok: false, expected: "TEA10", actual: null }] };

test("a passed case, a running one and none have nothing to explain", () => {
  for (const status of ["passed", "running", "none"]) assert.equal(W.explain({ id: "A-1", status }), null);
  assert.equal(W.explain(null), null);
});

test("a failed check: the step, what was expected and what came, and it is about the app", () => {
  const x = W.explain(check, { before: { file: "r47.json", started: "2026-01-01T10:00:00Z" } });
  assert.equal(x.kind, "check");
  assert.equal(x.tag, "Failed");
  assert.equal(x.headline, "Step 2 did not pass: total was 100000, not 90000.");
  assert.equal(x.sentence, "The step: ask for the total with the coupon. It was 100000; the case expects 90000. 1 more check did not pass.");
  assert.match(x.about, /about your app/);
  assert.equal(x.where, "tests/api/orders.js:14");
  assert.equal(x.action, "fix");
  assert.deepEqual(x.before, { file: "r47.json", started: "2026-01-01T10:00:00Z" });
  assert.equal(W.beforeWords(x.before, () => "10:00"), "Passed in the run of 10:00");
  assert.equal(W.beforeWords(null, () => "x"), null);
  assert.deepEqual(W.failedCheck(check).more, 1);
  assert.equal(W.explain({ id: "A-1", status: "failed", checks: [{ name: "name", ok: false, expected: "Tea", actual: "Cup", row: 3 }] }).headline, 'Row 3, a check did not pass: name was "Cup", not "Tea".');
});

test("a fact that the result does not hold is left out", () => {
  const x = W.explain({ id: "A-1", status: "failed", checks: [{ name: "status", ok: false, expected: 200, actual: 404 }] });
  assert.equal(x.where, null);
  assert.equal(x.before, null);
  assert.equal(x.headline, "A check did not pass: status was 404, not 200.");
  assert.equal(x.sentence, "It was 404; the case expects 200.", "no step words, as the case has no steps");
});

test("a ui check says what was seen just before: the failed request and the console", () => {
  const c = { id: "ORD-006", type: "ui", status: "failed", checks: [{ step: 3, name: "Order created", ok: false, expected: "visible", actual: "not visible" }],
    evidence: { failed_requests: [{ method: "POST", url: "http://localhost:8080/orders", status: 500 }], console_errors: ["Order failed: stock is null\n  at x"] } };
  const x = W.explain(c);
  assert.equal(x.kind, "check");
  assert.equal(x.headline, 'Step 3 did not pass: the page never showed "Order created".');
  assert.equal(x.sentence, 'Just before that, the page asked POST /orders and the API answered 500, and the browser console said "Order failed: stock is null".');
  assert.equal(x.try, "Look at what answers POST /orders in the app.");
  assert.deepEqual(W.seenBefore({ evidence: { failed_requests: [{ method: "GET", url: "http://x/a", error: "net::ERR_FAILED" }] } }), ["the page asked GET /a and got no answer (net::ERR_FAILED)"]);
  assert.deepEqual(W.seenBefore({}), []);
});

test("the test itself broke: nothing is said about the app, and the place is the test file", () => {
  const x = W.explain({ id: "ORD-004", type: "api", status: "error", message: "the script failed: Cannot read property 'id' of undefined", where: "tests/api/orders.js:31" });
  assert.equal(x.kind, "test");
  assert.equal(x.tag, "Error");
  assert.equal(x.headline, "ORD-004: the test itself broke.");
  assert.equal(x.sentence, "It said: Cannot read property 'id' of undefined.");
  assert.match(x.about, /says nothing about your app yet/);
  assert.equal(x.try, "Fix the test file tests/api/orders.js, line 31.");
  assert.equal(W.explain({ id: "U-1", type: "ui", status: "error", message: "ReferenceError: page2 is not defined" }).kind, "test");
});

test("nothing answers: the port, Startup instead of a fix, and whether Startup has a step", () => {
  const c = { id: "ORD-001", type: "api", status: "failed", checks: [{ step: 1, name: "status", ok: false, expected: 200, actual: 0 }],
    output: { errors: [{ n: 2, text: '02:08:40 warning: Request Failed: Get "http://localhost:8080/orders": dial tcp 127.0.0.1:8080: connect: connection refused' }] } };
  const x = W.explain(c, { environment: "local", startup: false, api: "http://localhost:8080" });
  assert.equal(x.kind, "no_answer");
  assert.equal(x.headline, "ORD-001: nothing answers at :8080.");
  assert.equal(x.sentence, 'It said: Request Failed: Get "http://localhost:8080/orders": dial tcp 127.0.0.1:8080: connect: connection refused.');
  assert.match(x.about, /The connection was refused, so the API is not running there\. Startup has no step on local\./);
  assert.equal(x.try, "Start the app, or add it to Startup.");
  assert.equal(x.action, "startup");
  assert.match(W.explain(c, { startup: true }).about, /Startup did not have it running/);
  assert.doesNotMatch(W.explain(c, {}).about, /Startup/, "unknown: nothing is said about Startup");
  const host = W.explain({ id: "A-1", type: "api", status: "error", message: 'the script failed: Get "https://api.shop.example.test/x": lookup api.shop.example.test: no such host' });
  assert.equal(host.headline, "A-1: nothing answers at api.shop.example.test.");
  assert.match(host.about, /The address could not be found/);
});

test("too slow: a timeout of the page, of k6 as a whole, and of one request whose check then got 0", () => {
  const ui = W.explain({ id: "CHK-002", type: "ui", status: "failed", checks: [{ step: 2, name: "Pay", ok: false, expected: "visible", actual: "not visible", message: "Timeout 30000ms exceeded" }], evidence: { screenshot: { path: "/x.png" } } });
  assert.equal(ui.kind, "slow");
  assert.equal(ui.headline, 'CHK-002 waited 30 s for "Pay".');
  assert.equal(ui.try, "Open the picture: it shows the page at that moment.");
  assert.equal(W.explain({ id: "A-1", type: "api", status: "error", message: "k6 was stopped after 120 s" }).headline, "A-1 waited 120 s.");
  const req = W.explain({ id: "ORD-007", type: "api", status: "failed", checks: [{ step: 1, name: "status", ok: false, expected: 200, actual: 0 }],
    output: { errors: [{ n: 2, text: '02:13:25 warning: Request Failed: Get "http://localhost:18080/slow": request timeout' }] } });
  assert.equal(req.kind, "slow");
  assert.equal(req.headline, "ORD-007: GET /slow did not answer in time.");
  assert.equal(req.sentence, 'It said: Request Failed: Get "http://localhost:18080/slow": request timeout. So status was 0, not 200.');
  // A check of a value that failed stays a failed check, also when something else was slow.
  assert.equal(W.explain({ ...check, output: { errors: [{ n: 9, text: "warning: request timeout" }] } }).kind, "check");
});

test("a refused sign-in offers Secrets, and says how many cases use it", () => {
  const c = { id: "ORD-002", type: "api", status: "error", message: 'sign-in customer answered HTTP 401: {"error":"bad login"}' };
  const x = W.explain(c, { needs: 14, environment: "local" });
  assert.equal(x.kind, "sign_in");
  assert.equal(x.tag, "Blocked");
  assert.equal(x.headline, 'Sign-in "customer" was refused: the API answered 401.');
  assert.match(x.sentence, /so this case could not start\. 14 cases of this run use this sign-in\./);
  assert.equal(x.action, "secrets");
  assert.equal(x.try, 'Check the secret that "customer" signs in with, for local.');
  assert.equal(W.explain({ ...c, message: "sign-in customer answered HTTP 500: oops" }).action, "fix");
  assert.equal(W.explain({ ...c, message: 'sign-in customer: Post "http://localhost:8080/login": connection refused' }, {}).kind, "no_answer");
});

test("not run: a secret that is not set, and a case another one stopped", () => {
  const s = W.explain({ id: "ORD-002", status: "blocked", missing: ["CUSTOMER_PASSWORD", "API_KEY"] });
  assert.equal(s.kind, "secret");
  assert.equal(s.headline, "CUSTOMER_PASSWORD, API_KEY are not set, so ORD-002 was not run.");
  assert.equal(s.action, "secrets");
  assert.match(s.about, /does not count as failed/);
  const b = W.explain({ id: "ORD-003", status: "blocked", cause: "ORD-001", message: "needs order_id from ORD-001" }, { cases: [{ id: "ORD-001", title: "Make an order" }] });
  assert.equal(b.kind, "blocked");
  assert.equal(b.headline, "ORD-003 was not run, because ORD-001 Make an order did not pass.");
  assert.equal(b.action, "cause");
});

test("an unknown shape is an Error with its first line, and never a blank box", () => {
  const x = W.explain({ id: "X-1", type: "api", status: "error", message: "something odd happened\nand more" });
  assert.equal(x.kind, "error");
  assert.equal(x.headline, "X-1: something odd happened");
  for (const c of [{ id: "X-2", status: "error" }, { id: "X-3", status: "failed" }, { id: "X-4", status: "failed", checks: [] }, { id: "X-5", status: "error", message: "" }]) {
    const e = W.explain(c);
    assert.ok(e.headline.length > 10 && e.words && e.tag && e.about, JSON.stringify(e));
  }
});

test("every kind has its words and its tag", () => {
  assert.deepEqual(Object.keys(W.KINDS).sort(), ["blocked", "check", "ended", "error", "no_answer", "secret", "sign_in", "slow", "startup", "test"]);
  for (const k of Object.values(W.KINDS)) assert.ok(k.words && ["Failed", "Error", "Blocked"].includes(k.tag));
});

test("a run that ended early: how far it came, and that the rest does not count as failed", () => {
  const x = W.explainEnded({ message: "k6 is not installed", done: 4, total: 24 });
  assert.equal(x.kind, "ended");
  assert.equal(x.headline, "The run ended early.");
  assert.equal(x.sentence, "The runner stopped after 4 of 24 cases. The other 20 were not run and do not count as failed. It said: k6 is not installed.");
  assert.match(W.explainEnded({ done: 7, total: 8, said: {} }).sentence, /The other 1 was not run and does not count as failed\. It printed nothing\.$/);
  assert.match(W.explainEnded({ done: 0, total: 3, message: "SyntaxError: Unexpected token (18:4)\nmore" }).sentence, /SyntaxError: Unexpected token/);
  assert.ok(W.explainEnded({}).headline);
});

test("a startup step that did not start gets the same treatment, with a thing to try from what it printed", () => {
  const s = { name: "Backend", kind: "service", state: "failed", why: "ended", seconds: 1.2, code: 1, message: "ended after 1.2 s with code 1", lines: ["> npm run dev", "Error: Cannot find module 'express'", "Node.js v24.14.1"] };
  const x = W.explainStep(s, failure(s, []), 24);
  assert.equal(x.kind, "startup");
  assert.equal(x.tag, "Blocked");
  assert.match(x.headline, /^Backend /);
  assert.match(x.sentence, /The run did not begin: 24 cases were not run, and none counts as failed\./);
  assert.match(x.about, /Cannot find module 'express'/);
  assert.match(x.try, /npm install/);
  assert.match(W.explainStep({ ...s, lines: ["Error: listen EADDRINUSE: address already in use :::8080"] }, failure(s, [])).try, /8080|already|port/i);
  assert.ok(W.explainStep({ name: "Seed", state: "failed", lines: [] }, failure({ name: "Seed", state: "failed" }, [])).try);
});

test("the same explanation as lines of text, for the command", () => {
  const c = { ...check, title: "Order total with a coupon", duration_ms: 439, output: { file: "x/ORD-004.log", lines: 37, first: 5, errors: [{ n: 5, text: "✕ step 2: total: expected 90000, got 100000" }] } };
  const text = W.whyLines(c, W.explain(c), { run: "2026-01-01T10-00-00-000Z_local_ab12.json", started: "10:00", command: 'sh "/x/tests.sh"' }).join("\n");
  for (const part of ["ORD-004  Order total with a coupon", "Step 2 did not pass: total was 100000, not 90000.", "Kind         A check failed", "  expected   90000", "  got        100000",
    "First error  line 5: ✕ step 2: total: expected 90000, got 100000", "Where        tests/api/orders.js:14", 'All 37 lines:  sh "/x/tests.sh" why ORD-004 --run 2026-01-01T10-00-00-000Z_local_ab12 --output']) assert.ok(text.includes(part), `${part}\n---\n${text}`);
  assert.match(W.whyLines({ ...check, output: null }, W.explain(check)).join("\n"), /No output was kept for this case\./);
});
