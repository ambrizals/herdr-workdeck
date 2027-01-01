import test from "node:test";
import assert from "node:assert/strict";
import { absorb, afterSave, andList, day, fixName, groups, missingIn, nameProblem, pastedText, runAsked, usedBy } from "./secret-model.js";

test("names: what is refused, and what is suggested instead", () => {
  assert.equal(nameProblem("SUPPORT_PASSWORD", []), null);
  assert.equal(nameProblem("", []), null);
  assert.deepEqual(nameProblem("support password", []), { words: "Small letters and spaces", tone: "bad", action: "Use SUPPORT_PASSWORD", name: "SUPPORT_PASSWORD" });
  assert.deepEqual(nameProblem("2FA_CODE", []), { words: "Starts with a number", tone: "bad", action: "Use CODE_2FA", name: "CODE_2FA" });
  assert.equal(nameProblem("CUSTOMER_PASSWORD", ["CUSTOMER_PASSWORD"]).action, "Replace its value");
  assert.equal(fixName("apiKey"), "API_KEY");
  assert.equal(fixName("9"), "SECRET_9");
});

test("the hidden field holds stand-ins only, through typing, deleting, inserting in the middle and emoji", () => {
  const map = new Map();
  let next, field = "";
  const type = (text) => { const r = absorb(text, map, next); next = r.next; field = r.shown; return r.value; };
  assert.equal(type("p"), "p");
  assert.equal(type(`${field}w`), "pw");
  assert.equal(type(field[0] + "a" + field.slice(1)), "paw");
  assert.equal(type(field.slice(0, 1) + field.slice(2)), "pw");
  assert.equal(type(`${field}ü🔑 $"`), 'pwü🔑 $"');
  for (const c of ["p", "w", "ü", "$"]) assert.ok(!field.includes(c), "no letter of the value is in the field");
  assert.equal([...field].length, [...'pwü🔑 $"'].length, "one dot for each letter");
  assert.equal(type(""), "");
});

test("a dead key's accent stays for one step, so the letter can be made", () => {
  const map = new Map();
  const a = absorb("´", map);
  assert.equal(a.shown, "´");
  const b = absorb("é", map, a.next);
  assert.equal(b.value, "é");
  assert.notEqual(b.shown, "é");
});

test("a paste with line ends loses them; line breaks inside are told", () => {
  assert.deepEqual(pastedText("abc", "abc\n"), { text: "abc", broken: false });
  assert.deepEqual(pastedText(" a b ", " a b \r\n"), { text: " a b ", broken: false });
  assert.deepEqual(pastedText("abc ", "abc\n"), { text: "abc", broken: false });
  assert.equal(pastedText("ab", "a\nb").broken, true);
  assert.deepEqual(pastedText("x", "other\ntext"), { text: "x", broken: false }, "typed, not pasted");
});

const names = [
  { name: "A", used: true, uses: [{ label: 'Sign-in "Customer"', file: "tests/config.yaml" }], cases: ["1", "2", "3"], entries: [], envVar: false },
  { name: "B", used: true, uses: [{ label: "Header X", file: "tests/cases/c.yaml" }], cases: ["3"], entries: [], envVar: false },
  { name: "C", used: true, uses: [], cases: ["4"], entries: [{ env: "staging" }], envVar: false },
  { name: "D", used: true, uses: [], cases: ["4"], entries: [], envVar: true },
  { name: "E", used: false, uses: [], cases: [], entries: [{ env: null }], envVar: false },
];

test("the groups, what is missing for an environment, and after a save", () => {
  const g = groups(names);
  assert.deepEqual([g.missing.map((n) => n.name), g.set.map((n) => n.name), g.unused.map((n) => n.name)], [["A", "B"], ["C", "D"], ["E"]]);
  assert.deepEqual(missingIn(names, "local").map((n) => n.name), ["A", "B", "C"]);
  assert.deepEqual(missingIn(names, "staging").map((n) => n.name), ["A", "B"]);
  const after = afterSave([{ ...names[0], entries: [{ env: null }] }, names[1]], "A", "local");
  assert.deepEqual([after.can, after.still, after.next.name], [2, 1, "B"]);
  assert.deepEqual(usedBy(names[1]), { what: "Header X", more: "1 case  ·  cases/c.yaml" });
  assert.equal(usedBy(names[4]).what, "No file uses it");
});

test("words", () => {
  assert.equal(andList(["A"]), "A");
  assert.equal(andList(["A", "B", "C"]), "A, B and C");
  assert.equal(day("2026-12-12T10:00:00Z", new Date("2026-12-31")), "12 Dec");
  assert.equal(day(null), "—");
  assert.deepEqual(runAsked(["--env", "staging", "--case", "A,B", "--skip-missing"]), { env: "staging", ids: ["A", "B"], feature: null, skip: true });
});

test("the table leaves room for a row's buttons, and is never narrower than it can be read", async () => {
  const { tableWidths, TABLE_LEAST } = await import("./secret-model.js");
  for (const width of [720, 800, 860, 900, 1000, 1400]) {
    const { wide, cols } = tableWidths(width);
    assert.equal(wide, Math.max(width, TABLE_LEAST));
    assert.ok(cols.name + cols.used + cols.from + cols.on + 170 + 78 <= wide, `fits at ${width}`);
    assert.ok(cols.name >= 150, `a name can be read at ${width}`);
  }
  assert.equal(tableWidths(730).wide, 760); // a tab narrower than that scrolls sideways
  assert.equal(tableWidths(1200).wide, 1200);
});
