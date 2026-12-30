import test from "node:test";
import assert from "node:assert/strict";
import { csvParts, guessInParts, readCsv } from "./csv-parts.js";
import { guessTypes, parseCsvTable } from "./transfer.js";

const lines = Array.from({ length: 300 }, (_, i) => `${i},"a, ""b""\nline ${i}",x"y${i % 7 ? "" : ",extra"}`);
const text = `id,name,odd\r\n${lines.join("\r\n")}\r\n`;

test("parts put together are the text, and none ends inside a cell", () => {
  const parts = [...csvParts(text, ",", 50)];
  assert.equal(parts.join(""), text);
  assert.ok(parts.length > 50);
  for (const p of parts) assert.match(p, /\n$/);
});

test("reading in parts gives what reading in one go gives", async () => {
  for (const header of [true, false]) for (const size of [1, 40, 500, 1e6]) {
    for (const s of [text, "a;b\n1;2\n\n3", "a\n\n\"\"\n", "", "a,b", "a,b\n\"open,1\n2,3\n", "\ufeffa|b\n1|2\n", "a\tb\n1\t2\n"]) {
      const whole = parseCsvTable(s, { header }), parts = await readCsv(s, { header, size });
      assert.deepEqual(parts.rows, whole.rows, JSON.stringify([s.slice(0, 20), header, size]));
      assert.deepEqual(parts.header, whole.header);
      assert.equal(parts.delimiter, whole.delimiter);
      if (header) assert.deepEqual(parts.problems, whole.problems);
    }
  }
});

test("types guessed in parts are the types guessed in one go", async () => {
  const col = (...v) => v.map((x) => [x]);
  for (const engine of ["pg", "mysql", "sqlite"]) for (const rows of [
    col("1", "2", "3"), col("1", "3000000000"), col("1", "1.25", "300.5"), col("1", "a"), col("true", "false", null), col("2026-01-01", "2026-01-02 10:00:00"),
    col("2026-01-01", "x"), col(null, null), col("x", "y".repeat(400), "z"), col("007", "1"), col("a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", "b"),
  ]) assert.deepEqual(await guessInParts(rows, engine, undefined, 1), guessTypes(rows, engine), JSON.stringify([engine, rows]).slice(0, 80));
});
