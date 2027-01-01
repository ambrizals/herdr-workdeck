// signin-model.js: the form of a sign-in and the file agree, mistakes are said in words, and one sign-in is chosen for many cases.
import test from "node:test";
import assert from "node:assert/strict";
import * as S from "./signin-model.js";

const CUSTOMER = { request: "POST /auth/login", body: { email: "ana@example.com", password: "$CUSTOMER_PASSWORD", remember: true }, take: { token: "body.token", session: "cookie.session" }, send: { Authorization: "Bearer {token}", Cookie: "session={session}" }, ui_case: "LOG-1" };
const CASES = [
  { id: "ORD-1", title: "Create an order", type: "api", signed_in_as: "customer", feature: "Orders" },
  { id: "ORD-2", title: "List the orders", type: "api", signed_in_as: null, feature: "Orders" },
  { id: "ORD-3", title: "Cancel an order", type: "api", signed_in_as: "admin", feature: "Orders" },
  { id: "LOG-1", title: "Log in with the page", type: "ui", signed_in_as: null, feature: "Login" },
  { id: "UI-1", title: "See the orders page", type: "ui", signed_in_as: null, feature: "Orders" },
];

test("a sign-in goes into the form and comes back as the file had it", () => {
  const d = S.fromFile("customer", CUSTOMER);
  assert.equal(d.kind, "request");
  assert.deepEqual([d.method, d.path], ["POST", "/auth/login"]);
  assert.deepEqual(d.body, [["email", "ana@example.com"], ["password", "$CUSTOMER_PASSWORD"], ["remember", "true"]]);
  assert.deepEqual(S.toFile(d), CUSTOMER, "true stays true, not the text");
  for (const s of [{ send: { "X-Api-Key": "$DELIVERY_KEY" } }, { ui_case: "LOG-1" }, { send: { "X-Shop": "demo" }, ui_case: "LOG-1" }, { request: "GET /token" }]) {
    assert.deepEqual(S.toFile(S.fromFile("x", s)), s);
  }
  assert.deepEqual([S.kindOf(CUSTOMER), S.kindOf({ send: {} }), S.kindOf({ ui_case: "LOG-1" })], ["request", "header", "case"]);
  assert.equal(S.kindWord({ ui_case: "LOG-1" }), "Test case");
});

test("a body with more than plain values is kept as it is", () => {
  const s = { request: "POST /login", body: { user: { email: "ana@example.com" }, scopes: ["a"] } };
  const d = S.fromFile("x", s);
  assert.deepEqual(d.body, []);
  assert.deepEqual(S.toFile(d), s);
});

test("only what the kind uses is written, and empty lines are left out", () => {
  const d = S.fromFile("customer", CUSTOMER);
  d.body.push(["", ""]);
  d.take.push(["  ", ""]);
  assert.deepEqual(S.toFile(d), CUSTOMER);
  assert.deepEqual(S.toFile({ ...d, kind: "header", send: [["X-Api-Key", " $KEY "]] }), { send: { "X-Api-Key": "$KEY" }, ui_case: "LOG-1" });
  assert.deepEqual(S.toFile({ ...d, kind: "case" }), { ui_case: "LOG-1" });
  const changed = S.fromFile("customer", CUSTOMER);
  changed.body[2][1] = "yes";
  assert.equal(S.toFile(changed).body.remember, "yes");
});

test("a new sign-in says what is missing before it can be saved", () => {
  const d = S.blank("customer");
  assert.deepEqual(S.draftProblems(d, [], CASES), ["Body: email has no value.", "Body: password has no value."]);
  d.body = [["email", "ana@example.com"], ["password", "$CUSTOMER_PASSWORD"]];
  assert.deepEqual(S.draftProblems(d, [], CASES), []);
  assert.deepEqual(S.draftProblems(d, ["customer"], CASES), ["Another sign-in is already called customer."]);
});

test("mistakes in the form, each in words", () => {
  const d = S.fromFile("customer", CUSTOMER);
  const said = (change, others = []) => S.draftProblems({ ...d, ...change }, others, CASES).join("\n");
  assert.match(said({ name: "my customer" }), /^Name: letters/);
  assert.match(said({ path: "auth/login" }), /the path starts with \//);
  assert.match(said({ take: [["token", "token"]] }), /Take token: where it is in the answer/);
  assert.match(said({ take: [["my token", "body.token"]] }), /must be a plain word/);
  assert.match(said({ take: [["token", "body.token"]] }), /Send Cookie: \{session\} is not taken from the answer above/);
  assert.match(said({ send: [["Authorization", ""]] }), /Send: Authorization has no value/);
  assert.match(said({ send: [["X Key", "a"]] }), /is not the name of a header/);
  assert.match(said({ body: [["email", "a"], ["email", "b"]] }), /Body: email is there twice/);
  assert.match(said({ ui_case: "ORD-1" }), /ORD-1 is not a UI case/);
  assert.match(said({ kind: "header", send: [] }), /add at least one header/);
  assert.match(said({ kind: "header" }), /this sign-in makes no request/);
  assert.match(said({ kind: "case", ui_case: "" }), /choose the case that logs in with the page/);
  assert.equal(said({ kind: "case" }), "");
});

test("whether the form differs from what is saved", () => {
  const a = S.fromFile("customer", CUSTOMER), b = S.fromFile("customer", CUSTOMER);
  assert.equal(S.sameSign(a, b), true);
  b.take.push(["", ""]);
  assert.equal(S.sameSign(a, b), true, "an empty line is no change");
  b.take[0][1] = "body.jwt";
  assert.equal(S.sameSign(a, b), false);
  assert.equal(S.sameSign(a, { ...a, name: "shopper" }), false);
  assert.equal(S.freeName("customer", ["customer", "customer-2"]), "customer-3");
});

test("the lines that go in Git, with the secret's name marked", () => {
  const lines = S.fileLines("customer", S.toFile(S.fromFile("customer", CUSTOMER)));
  assert.deepEqual(lines.slice(0, 5).map((l) => l.text), ["customer:", "  request: POST /auth/login", "  body:", "    email: ana@example.com", "    password: $CUSTOMER_PASSWORD"]);
  assert.deepEqual(lines.filter((l) => l.secret).map((l) => l.text.trim()), ["password: $CUSTOMER_PASSWORD"]);
  assert.equal(lines.at(-1).text, "  ui_case: LOG-1");
});

test("the cases that can be added to a sign-in: who can, and who uses another one now", () => {
  const rows = S.addRows(CASES, "customer", { ui_case: "LOG-1" });
  assert.deepEqual(rows.map((r) => [r.id, r.other, r.ok, r.why]), [
    ["ORD-2", null, true, null],
    ["ORD-3", "admin", true, null],
    ["LOG-1", null, false, "logs in by itself"],
    ["UI-1", null, true, null],
  ], "ORD-1 uses it already, so it is not offered");
  // Without a login page case, a UI case cannot use it; an API case can.
  const none = S.addRows(CASES, "customer", { send: { A: "b" } });
  assert.deepEqual(none.filter((r) => !r.ok).map((r) => [r.id, r.why]), [["LOG-1", "needs a login page case"], ["UI-1", "needs a login page case"]]);
  assert.deepEqual(S.addRows(CASES, "customer", {}, "cancel").map((r) => r.id), ["ORD-3"]);
  assert.deepEqual(S.addRows(CASES, "customer", {}, "login").map((r) => r.id), ["LOG-1"], "the feature is searched too");
  assert.equal(S.casesWord(1), "1 case");
  assert.equal(S.casesWord(14), "14 cases");
});

test("a long list of cases under a sign-in shows its first seven, then how many more", () => {
  const list = Array.from({ length: 14 }, (_, i) => ({ id: `C-${i}` }));
  assert.deepEqual([S.casesShown(list, false).shown.length, S.casesShown(list, false).more], [7, 7]);
  assert.deepEqual([S.casesShown(list, true).shown.length, S.casesShown(list, true).more], [14, 0]);
  assert.equal(S.casesShown(list.slice(0, 8), false).more, 0, "one more is shown, not counted");
});
