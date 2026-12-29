import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const S = await import("data:text/javascript," + encodeURIComponent(fs.readFileSync(new URL("./secret.js", import.meta.url), "utf8")));
const o = { metadata: { name: "db", namespace: "shop" } }, b64 = (x) => Buffer.from(x).toString("base64");
test("only the one key is asked for, and a key can't change the template", () => {
  assert.deepEqual(S.args(o, "tls.crt"), ["get", "secret", "db", "-n", "shop", "-o", 'go-template={{index .data "tls.crt"}}']);
  for (const k of ['a"}}{{.data', "a b", ""]) assert.throws(() => S.args(o, k));
});
test("text comes back as it was", () => {
  for (const x of ["a", "ab", "abc", "pässword ✓ 🔑", "line\nline\r\n\ttab", "x".repeat(4000)]) assert.deepEqual(S.shown(b64(x)), { text: x, note: "" });
});
test("empty, binary, long and missing values say so", () => {
  assert.equal(S.shown("").note, "Empty");
  for (const x of [[0xff, 0xfe], [0], [0xc0, 0x80], [0xe2, 0x9c], [0xed, 0xa0, 0x80]]) assert.match(S.shown(b64(Buffer.from(x))).note, /^Not text/);
  const long = S.shown(b64("y".repeat(5000))); assert.equal(long.text.length, 4000); assert.match(long.note, /5000/);
  assert.throws(() => S.shown("<no value>"), /no such key/);
});
