import { test } from "node:test";
import assert from "node:assert/strict";
import { wasSaved } from "./edit.js";
import { guessTypes, importSql, parseCsvTable, toCsv, toInsert, toJson } from "./transfer.js";
import { open } from "./testkit.mjs";

const rows = [["1", 'say "hi"', null, ""], ["2", "a,b", "line\r\nbreak\n", " x "], ["3", "é🙂", "NULL", "'\\"]];
const header = ["id", "a b", "c", 'q"q'];

test("CSV there and back keeps NULL, empty text, quotes and line ends", () => {
  assert.deepEqual(parseCsvTable(toCsv(header, rows)), { header, rows, delimiter: ",", problems: [] });
  assert.deepEqual(parseCsvTable(toCsv(header, rows, { delimiter: ";" })).rows, rows);
  assert.deepEqual(parseCsvTable(toCsv(["a"], [["1"], [null], [""], ["2"]])).rows, [["1"], [null], [""], ["2"]]);
  assert.throws(() => toCsv(["a"], [[{ dbx: "cell", text: "x", cut: 900 }]]), /start of a long value/);
});

test("CSV as other programs write it", () => {
  assert.deepEqual(parseCsvTable("\ufeffa;b\r\n1;2\r\n\r\n3;\r\n"), { header: ["a", "b"], rows: [["1", "2"], ["3", null]], delimiter: ";", problems: [] });
  assert.equal(parseCsvTable("a\tb\n1\t2").delimiter, "\t");
  assert.deepEqual(parseCsvTable("a,a,\n1,2,3").header, ["a", "a_2", "column_3"]);
  assert.deepEqual(parseCsvTable("1,2\n3,4", { header: false }), { header: ["column_1", "column_2"], rows: [["1", "2"], ["3", "4"]], delimiter: ",", problems: [] });
  const bad = parseCsvTable('a,b\n1\n1,2,3\n"x\n\ny",2\n4,"open');
  assert.deepEqual(bad.rows, [["1", null], ["1", "2", "3"], ["x\n\ny", "2"], ["4", "open"]]);
  assert.deepEqual(bad.problems.map((p) => p.line).sort(), [2, 3, 7]);
  assert.deepEqual(parseCsvTable(""), { header: [], rows: [], delimiter: ",", problems: [] });
});

test("JSON keeps large numbers", () => {
  const c = [{ name: "a", type: "bigint" }, { name: "b", type: "numeric(5,2)" }, { name: "c", type: "boolean" }, { name: "d", type: "jsonb" }, { name: "e", type: "text" }];
  assert.deepEqual(JSON.parse(toJson(c, [["9007199254740993", "1.50", "true", '{"x": 1}', "5"], ["120", null, "false", null, ""]])),
    [{ a: "9007199254740993", b: 1.5, c: true, d: { x: 1 }, e: "5" }, { a: 120, b: null, c: false, d: null, e: "" }]);
  assert.deepEqual(JSON.parse(toJson(c, [])), []);
});

test("types are guessed with care", () => {
  const t = (values, engine) => guessTypes(values.map((v) => [v]), engine)[0];
  assert.deepEqual(t(["1", null]), { type: "integer", nullable: true });
  assert.equal(t(["1", "3000000000"]).type, "bigint");
  assert.equal(t(["0123", "1"]).type, "text");
  assert.equal(t(["1.5", "2"]).type, "numeric");
  assert.equal(t(["1.5", "200"], "mysql").type, "decimal(6,1)");
  assert.equal(t(["2026-02-28"]).type, "date");
  assert.equal(t(["2026-02-30"]).type, "text");
  assert.equal(t(["2026-02-28 10:00", "2026-02-28T10:00:01"]).type, "timestamp");
  assert.equal(t(["2026-02-28 10:00Z"]).type, "timestamptz");
  assert.equal(t(["true", "false"], "mysql").type, "tinyint(1)");
  assert.equal(t([null]).type, "text");
  assert.equal(t(["x".repeat(300)], "mysql").type, "text");
  assert.deepEqual(guessTypes([]), []);
});

for (const engine of ["pg", "mysql", "sqlite"]) {
  test(`${engine}: import and INSERT text`, (t) => {
    const d = open(engine);
    if (!d) return t.skip("not running");
    try {
      const table = { schema: "public", name: "i" };
      const q = engine === "mysql" ? "`" : '"';
      d.run(`create table i (id int primary key, ${q}a b${q} varchar(50), c varchar(50), ${engine === "mysql" ? '`q"q`' : '"q""q"'} varchar(50))`);
      const cols = d.columns(table);
      d.run(toInsert(engine, table, cols, rows));
      const read = () => d.rows("select * from i order by id");
      assert.deepEqual(read(), rows);
      const many = Array.from({ length: 3000 }, (_, i) => [String(i + 10), "x".repeat(50), null, "'\\;"]);
      const scripts = importSql(engine, table, cols, many);
      assert.ok(scripts.length > 1);
      for (const s of scripts) assert.ok(wasSaved(engine, d.run(s.sql)));
      assert.equal(read().length, 3003);
      // One bad row: that script leaves nothing.
      assert.throws(() => d.run(importSql(engine, table, cols, [["9000"], ["1"]])[0].sql));
      assert.equal(read().length, 3003);
      assert.throws(() => importSql(engine, table, cols, [["1", "2", "3", "4", "5"]]), /Row 1: A row has 5 cells/);
    } finally { d.close(); }
  });
}
