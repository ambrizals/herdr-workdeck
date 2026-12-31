// The script pane's logic (code.js): colouring, the part of a case, and long lines.
import test from "node:test";
import assert from "node:assert/strict";
import { codeRows, findPart, tokenize } from "./code.js";

const K6 = `import { cases } from "../lib/case.js";
// "ORD-002": not this one
export default cases({
  "ORD-1": () => {
    const a = "}"; /* { */
  },
  "ORD-10": () => { expect(1, { a: [1, /\\)/.test("x")] }); },
  "ORD-002": ({ me }) => {
    const u = \`\${API}/x}\`;
    if (u) { go(u); }
  },
});`;

const PW = `// LOG-001 is below
test("LOG-001 signs in", async ({ page }) => {
  await page.goto("/");
});
test.only(
  "ORD-006 creates",
  async () => {
    check("LOG-001");
  },
);`;

const text = (l) => l.map(([, s]) => s).join("");

test("the pieces join back to the script, and strings and comments are told apart", () => {
  const lines = tokenize(K6);
  assert.equal(lines.map(text).join("\n"), K6);
  assert.equal(lines[1][0][0], "comment");
  assert.ok(lines[0].some(([k, s]) => k === "keyword" && s.startsWith("import")));
  assert.ok(lines[8].some(([k]) => k === "string"));
});

test("a k6 case is found in cases({...}), braces in strings and comments not counted", () => {
  const lines = tokenize(K6);
  assert.deepEqual(findPart(lines, "ORD-1", "api"), { start: 3, end: 5 });
  assert.deepEqual(findPart(lines, "ORD-10", "api"), { start: 6, end: 6 });
  assert.deepEqual(findPart(lines, "ORD-002", "api"), { start: 7, end: 10 });
  assert.equal(findPart(lines, "ORD-9", "api"), null);
});

test("a Playwright case is the test with the id in its title, not a mention", () => {
  const lines = tokenize(PW);
  assert.deepEqual(findPart(lines, "LOG-001", "ui"), { start: 1, end: 3 });
  assert.deepEqual(findPart(lines, "ORD-006", "ui"), { start: 4, end: 9 });
  assert.equal(findPart(lines, "ORD-00", "ui"), null);
});

test("long lines are cut into rows that fit, keeping every character", () => {
  const long = `  const answer = http.post(\`\${API}/orders/with/a/very/long/path\`, JSON.stringify(data), me);`;
  const rows = codeRows(tokenize(long), 30);
  assert.ok(rows.length > 2);
  for (const r of rows) assert.ok(text(r.pieces).length <= 30, text(r.pieces));
  assert.equal(rows.map((r, i) => (i ? text(r.pieces).slice(4) : text(r.pieces))).join(""), long);
});
