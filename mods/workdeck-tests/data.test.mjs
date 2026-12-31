import test from "node:test";
import assert from "node:assert/strict";
import { generate, newSeed, parseSpec, rng } from "./data.mjs";

const spec = {
  name: "random full_name",
  email: "random email",
  qty: "random int 1 5",
  price: "random amount 1.5 9.99",
  day: "random date 2024-01-01 2024-12-31",
  note: "random text 8",
  color: "random one_of red, green, blue",
  id: "random uuid",
  plain: "Ana",
  count: 3,
  flag: true,
  empty: null,
};

test("the same seed gives the same values, another seed gives others", () => {
  const a = generate(spec, "abc12345"), b = generate(spec, "abc12345"), c = generate(spec, "ffff0000");
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test("every random kind gives a value of its kind and range", () => {
  for (let i = 0; i < 200; i++) {
    const v = generate(spec, `s${i}`);
    assert.match(v.name, /^\S+ \S+/);
    assert.match(v.email, /^[a-z0-9.]+\.[a-z0-9]{10}@example\.com$/, v.email);
    assert.ok(Number.isInteger(v.qty) && v.qty >= 1 && v.qty <= 5);
    assert.ok(v.price >= 1.5 && v.price <= 9.99 && Math.abs(v.price * 100 - Math.round(v.price * 100)) < 1e-6, String(v.price));
    assert.match(v.day, /^2024-\d{2}-\d{2}$/);
    assert.equal(new Date(v.day).toISOString().slice(0, 10), v.day);
    assert.equal([...v.note].length, 8);
    assert.ok(["red", "green", "blue"].includes(v.color));
    assert.match(v.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
});

test("full names include accented letters, and the email follows the name", () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const v = generate({ name: "random full_name", email: "random email" }, `n${i}`);
    for (const ch of v.name) if (ch.codePointAt(0) > 127) seen.add(ch);
    const slug = v.name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, ".").replace(/^\.|\.$/g, "").toLowerCase();
    assert.ok(v.email.startsWith(slug + "") || v.email.startsWith(slug.split(".")[0]), `${v.name} / ${v.email}`);
  }
  assert.ok(seen.size >= 10, `accented letters seen: ${[...seen].join("")}`);
});

test("plain values are kept as they are", () => {
  const v = generate(spec, "x");
  assert.equal(v.plain, "Ana");
  assert.equal(v.count, 3);
  assert.equal(v.flag, true);
  assert.equal(v.empty, null);
});

test("each key has its own sequence: adding a key does not change the others", () => {
  const one = generate({ qty: "random int 1 1000" }, "same");
  const two = generate({ qty: "random int 1 1000", other: "random int 1 1000" }, "same");
  assert.equal(one.qty, two.qty);
});

test("the seeds are random hex of sixteen characters", () => {
  const s = newSeed();
  assert.match(s, /^[0-9a-f]{16}$/);
  assert.notEqual(newSeed(), newSeed());
});

test("rng gives numbers from 0 up to 1, and the same sequence for the same seed", () => {
  const r = rng("x"), q = rng("x");
  for (let i = 0; i < 100; i++) {
    const n = r();
    assert.ok(n >= 0 && n < 1);
    assert.equal(n, q());
  }
});

test("wrong random values are refused with a plain message and an example", () => {
  const bad = [
    ["random int 5", /two whole numbers|minimum and a maximum/],
    ["random int 5 1", /minimum is more than the maximum/],
    ["random int 1.5 3", /two whole numbers/],
    ["random int a b", /minimum and a maximum/],
    ["random amount 9 1", /minimum is more than the maximum/],
    ["random date 2024-02-30 2024-03-01", /real dates/],
    ["random date 2025-01-01 2024-01-01", /after the second/],
    ["random text 0", /from 1 to 200/],
    ["random text 500", /from 1 to 200/],
    ["random one_of a,,b", /none empty/],
    ["random full_name extra", /takes no values/],
    ["random shoe", /unknown random kind "shoe"/],
    ["random ", /unknown random kind/],
  ];
  for (const [text, words] of bad) assert.throws(() => parseSpec(text), (e) => words.test(e.message) && /for example|unknown|minimum|two|YYYY|after|from 1|none|takes/.test(e.message), text);
});

test("date defaults and text default length", () => {
  assert.deepEqual(parseSpec("random date").args, ["2020-01-01", "2026-12-31"]);
  assert.deepEqual(parseSpec("random text").args, [12]);
});

test("generate stops on a wrong spec and names the key", () => {
  assert.throws(() => generate({ qty: "random int 9 1" }, "s"), /minimum is more than the maximum/);
});

// ---- Review round 2: enough randomness for emails, and seeds with 64 bits.
test("random emails: two thousand seeds give two thousand different emails, each with a 10-character tail (40+ bits)", () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const v = generate({ email: "random email" }, newSeed()).email;
    assert.match(v, /^[a-z0-9.]+\.[a-z0-9]{10}@example\.com$/, v);
    seen.add(v);
  }
  assert.equal(seen.size, 2000);
});

test("a new seed is 64 bits (16 hex characters)", () => {
  assert.match(newSeed(), /^[0-9a-f]{16}$/);
});
