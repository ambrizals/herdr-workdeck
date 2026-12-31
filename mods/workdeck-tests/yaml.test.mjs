import test from "node:test";
import assert from "node:assert/strict";
import { parse, YamlError } from "./yaml.mjs";

const fails = (text, line, words) => {
  try { parse(text); } catch (e) {
    assert.ok(e instanceof YamlError, `not a YamlError: ${e}`);
    assert.equal(e.line, line, e.message);
    assert.match(e.message, new RegExp(`^line ${line}: .*`));
    if (words) assert.match(e.message, words);
    return;
  }
  assert.fail(`no error for: ${JSON.stringify(text)}`);
};

test("nested maps, lists of maps and lists of text", () => {
  const v = parse(`
environments:
  local:
    ui: http://localhost:3000
    apis:
      payments: http://localhost:8090/v2
  production:
    run: never
sign_ins:
  customer:
    take:
      token: body.token
    send:
      Authorization: Bearer {token}
cases:
  - id: ORD-001
    needs:
      - case: PRD-001
        run: once
    steps:
      - do: POST /orders with {name}
        expect:
          - status equals 201
`);
  assert.deepEqual(v, {
    environments: {
      local: { ui: "http://localhost:3000", apis: { payments: "http://localhost:8090/v2" } },
      production: { run: "never" },
    },
    sign_ins: { customer: { take: { token: "body.token" }, send: { Authorization: "Bearer {token}" } } },
    cases: [{
      id: "ORD-001",
      needs: [{ case: "PRD-001", run: "once" }],
      steps: [{ do: "POST /orders with {name}", expect: ["status equals 201"] }],
    }],
  });
});

test("a list may sit at the same indent as its key", () => {
  assert.deepEqual(parse("cases:\n- id: A\n- id: B\n"), { cases: [{ id: "A" }, { id: "B" }] });
});

test("scalars: numbers, booleans, quoted text, empty values", () => {
  const v = parse(`a: 201
b: -3
c: 1.5
d: true
e: false
f: "quoted: 1 # not a comment"
g: 'it''s #1'
h: "tab\\tand \\"quote\\" \\u00e9"
i:
j: 007
k: text with # comment
l: Ana Lopez   # trailing
m: ""
n: 'x'  # after quote
`);
  assert.deepEqual(v, {
    a: 201, b: -3, c: 1.5, d: true, e: false,
    f: "quoted: 1 # not a comment", g: "it's #1",
    h: "tab\tand \"quote\" é",
    i: null, j: "007", k: "text with", l: "Ana Lopez", m: "", n: "x",
  });
});

test("comments and blank lines are ignored; an empty text is null", () => {
  assert.equal(parse(""), null);
  assert.equal(parse("# only a comment\n\n   # indented\n"), null);
  assert.deepEqual(parse("# top\na: 1 # one\n\n# between\nb: 2\n"), { a: 1, b: 2 });
});

test("a key with only a comment after it takes the block below", () => {
  assert.deepEqual(parse("a: # the block\n  b: 1\n"), { a: { b: 1 } });
});

test("list items: empty items, maps across lines, quoted keys", () => {
  assert.deepEqual(parse('"ORD-001":\n  title: One\n'), { "ORD-001": { title: "One" } });
  assert.deepEqual(parse("items:\n  -\n    a: 1\n  - plain\n"), { items: [{ a: 1 }, "plain"] });
  assert.deepEqual(parse("x:\n  -   spaced: yes\n      more: 2\n"), { x: [{ spaced: "yes", more: 2 }] });
});

test("text with colons that are not followed by a space is fine", () => {
  assert.deepEqual(parse("url: http://localhost:8080\nwhen: 10:30\n"), { url: "http://localhost:8080", when: "10:30" });
});

test("wrong input is refused with the line number", () => {
  fails("a: 1\n\tb: 2\n", 2, /tabs/);
  fails("a: &anchor 1\n", 1, /anchors/);
  fails("a: *alias\n", 1, /aliases/);
  fails("a: !!str 1\n", 1, /tags/);
  fails("a: |\n  text\n", 1, /block text/);
  fails("a: >\n  text\n", 1, /block text/);
  fails("- { x: 1 }\n", 1, /maps in \{ \}/);
  fails("a: [1, 2]\n", 1, /flow lists/);
  fails("a: 1\na: 2\n", 2, /duplicate key "a"/);
  fails("a: 1\nb: 2\na: 3\n", 3, /duplicate key "a"/);
  fails("title: Create: an order\n", 1, /colon followed by a space/);
  fails('a: "not closed\n', 1, /not closed/);
  fails('a: "closed" extra\n', 1, /after the closing quote/);
  fails('a: "bad \\q escape"\n', 1, /unknown escape/);
  fails("a: 1\n  b: 2\n", 2, /indented under a value/);
  fails("a:\n  - x\n  - y\n b: 1\n", 4, /unexpected indentation|expected|not allowed/);
  fails("a: 1\n---\nb: 2\n", 2, /documents/);
  fails("just text\n", 1, /expected "key: value"/);
  fails("a:1\n", 1, /expected "key: value"/);
  fails("a:\n  - - x\n", 2, /list inside a list item/);
  fails(": 1\n", 1, /key is missing/);
});

test("the error names the first bad line, not a later one", () => {
  fails("ok: 1\nalso: 2\nbad &x\nworse: *y\n", 3, /expected "key: value"/);
});

test("the key __proto__ is refused with its line number, at any depth", () => {
  fails("a: 1\n__proto__: 2\n", 2, /__proto__/);
  fails("a:\n  __proto__: x\n", 2, /__proto__/);
  fails("items:\n  - __proto__: x\n", 2, /__proto__/);
});

test("a small map in { } on one line is read as the value of a key", () => {
  assert.deepEqual(parse("env: { JWT_KEY: $JWT_KEY, PORT: 8080, NAME: \"a, b\" }  # note\nx: 1\n"), { env: { JWT_KEY: "$JWT_KEY", PORT: 8080, NAME: "a, b" }, x: 1 });
  assert.deepEqual(parse("env: {}\n"), { env: {} });
  assert.deepEqual(parse("env: { URL: http://localhost:8080/x }\n"), { env: { URL: "http://localhost:8080/x" } });
  for (const [text, why] of [["a: { x: 1\n", /closed/], ["a: { x: { y: 1 } }\n", /another map/], ["a: { x: 1 } y\n", /after the closing/], ["a: { x: 1, x: 2 }\n", /duplicate/], ["a: { __proto__: 1 }\n", /__proto__/], ["a: { x 1 }\n", /colon/]]) {
    assert.throws(() => parse(text), why, text);
  }
});
