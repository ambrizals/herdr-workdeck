// The YAML writer (stringify) must write what parse reads back as exactly the same value.
import test from "node:test";
import assert from "node:assert/strict";
import { parse, stringify, scalarText, YamlError } from "./yaml.mjs";

/** A small seeded generator (mulberry32), so that the random values are the same on every run. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PIECES = ["a", "Z", " ", "  ", "é", "ü", "ñ", "😀", "🧪", '"', "'", "\\", ":", ": ", "#", " #", "$", "{", "}", "[", "]", "-", "- ", "?", "&", "*", "!", "|", ">", "%", "@", "`", ",", "/", "\t", "\r", "\n", "\u0001", "true", "false", "null", "007", "1.10", "1e3", "-4", "0.5", "x"];

function randomText(r) {
  const roll = r();
  if (roll < 0.02) return "";
  if (roll < 0.04) return "x".repeat(3000 + Math.floor(r() * 3000));
  const n = 1 + Math.floor(r() * 8);
  let s = "";
  for (let i = 0; i < n; i++) s += PIECES[Math.floor(r() * PIECES.length)];
  return s;
}

test("500 random texts from a fixed seed read back exactly the same, as a value and as a list item", () => {
  const r = rng(20261231);
  for (let i = 0; i < 500; i++) {
    const v = randomText(r);
    const doc = { name: v, items: [v, { inner: v }] };
    const back = parse(stringify(doc));
    assert.deepEqual(back, doc, `text #${i}: ${JSON.stringify(v)} wrote as ${JSON.stringify(stringify(doc))}`);
  }
});

test("texts that would read as something else get quotes", () => {
  for (const s of ["007", "1.10", "true", "false", "null", "1e3", "- x", "$NAME", "a: b", "x:", "a #b", " lead", "trail ", "", "#c", "{x}", "[y]", "a\nb"]) {
    assert.deepEqual(parse(stringify({ v: s })), { v: s }, JSON.stringify(s));
  }
  assert.equal(scalarText("007"), "007", "007 reads back as text, so it stays plain");
  assert.equal(scalarText("1.10"), "1.10", "1.10 reads back as text (the reader keeps the zero), so it stays plain");
  assert.equal(scalarText("5"), '"5"', "5 would read as the number 5, so it is quoted");
  assert.deepEqual(parse(stringify({ v: "5" })), { v: "5" });
  assert.equal(scalarText("plain words"), "plain words");
});

test("numbers, booleans and empty values write as their plain text", () => {
  assert.deepEqual(parse(stringify({ a: 5, b: -3, c: 1.5, d: true, e: false })), { a: 5, b: -3, c: 1.5, d: true, e: false });
  assert.equal(stringify({ a: null }), "a:\n", "an empty value is a key with nothing after it");
  assert.deepEqual(parse(stringify({ a: null })), { a: null });
});

test("a map inside a list item and a list inside a map round trip", () => {
  const doc = {
    cases: [
      { id: "A-1", steps: [{ do: "open", expect: ["the title is Orders", "status 201"] }] },
      { id: "A-2", needs: [{ case: "A-1", take: "order_id", run: "every" }] },
    ],
  };
  assert.deepEqual(parse(stringify(doc)), doc);
});

test("an empty map or list, a list inside a list, and a key that cannot be written are refused", () => {
  assert.throws(() => stringify({ data: {} }), YamlError);
  assert.throws(() => stringify({ data: [] }), YamlError);
  assert.throws(() => stringify({ x: [[1]] }), YamlError);
  assert.throws(() => stringify({ "a b": 1 }), YamlError);
  assert.throws(() => stringify({ x: Infinity }), YamlError);
});

test("undefined values are left out", () => {
  assert.equal(stringify({ a: 1, b: undefined }), "a: 1\n");
});
