// The logic of an output: error lines, the part around the first error, search, wrapping, cutting and times.
import test from "node:test";
import assert from "node:assert/strict";
import * as O from "./output-model.js";

test("an error line is known by what it is, and k6's own summary is not one", () => {
  const kind = (l) => O.errorOf(l)?.kind ?? null;
  assert.equal(kind('02:08:40 warning: Request Failed: Get "http://localhost:8080/orders": dial tcp 127.0.0.1:8080: connect: connection refused'), "refused");
  assert.equal(kind('02:08:40 warning: Request Failed: Get "http://localhost:8080/slow": request timeout'), "timeout");
  assert.equal(kind("← 500 POST http://localhost:8080/orders"), "answer");
  assert.equal(O.errorOf("← 500 POST http://localhost:8080/orders").words, "The API answered 500");
  assert.equal(kind("console error: Order failed: stock is null"), "console");
  assert.equal(kind("02:08:38 printed error: order 9 answered 500"), "printed");
  assert.equal(kind("✕ step 2: total: expected 90000, got 100000"), "check");
  assert.equal(kind("TypeError: Cannot read properties of undefined (reading 'id')"), "thrown");
  assert.equal(O.errorOf("TypeError: Cannot read properties of undefined (reading 'id')").words, "TypeError");
  assert.equal(kind("sh: nodemon: command not found"), "missing");
  assert.equal(kind("npm ERR! code ELIFECYCLE"), "logged");
  for (const fine of ["✓ step 1: status: 200", "GET /orders 200", "    ✗ step 1: status", "      ↳  0% — ✓ 0 / ✗ 1", "    checks_failed......: 100.00% 1 out of 1", "    http_req_failed......: 100.00% 1 out of 1", ""]) assert.equal(kind(fine), null, fine);
});

test("the error lines have their numbers, and the part shown starts a few lines before the first", () => {
  const lines = Array.from({ length: 40 }, (_, i) => (i === 19 ? "Error: it broke" : i === 30 ? "✕ step 1: a: expected 1, got 2" : `line ${i + 1}`));
  assert.deepEqual(O.errorLines(lines).map((e) => [e.n, e.kind]), [[20, "thrown"], [31, "check"]]);
  assert.deepEqual(O.excerpt(40, 20), { from: 17, to: 28, total: 40 });
  assert.deepEqual(O.excerpt(40, 2), { from: 1, to: 12, total: 40 }, "never before the first line");
  assert.deepEqual(O.excerpt(40, 39), { from: 29, to: 40, total: 40 }, "a full part at the end");
  assert.deepEqual(O.excerpt(40, null), { from: 29, to: 40, total: 40 }, "no error: the end");
  assert.deepEqual(O.excerpt(5, 3), { from: 1, to: 5, total: 5 });
  assert.deepEqual(O.excerpt(0, null), { from: 0, to: 0, total: 0 });
  assert.deepEqual(O.tailShown(["a", "b", "Error: x", "  at y", "c"], 3), [{ n: 2, text: "b" }, { n: 3, text: "Error: x" }, { n: 4, text: "  at y" }]);
  assert.deepEqual(O.tailShown(["a", "b", "c"], 2), [{ n: 2, text: "b" }, { n: 3, text: "c" }]);
});

test("a search and Only errors leave the lines that match, with their own numbers", () => {
  const lines = ["GET /orders 200", "Error: Stock is null", "get /stock 500"];
  assert.deepEqual(O.shownLines(lines).map((l) => l.n), [1, 2, 3]);
  assert.deepEqual(O.shownLines(lines, { query: "STOCK" }).map((l) => l.n), [2, 3]);
  assert.deepEqual(O.shownLines(lines, { onlyErrors: true }).map((l) => l.n), [2]);
  assert.deepEqual(O.shownLines(lines, { query: "get", onlyErrors: true }), []);
});

test("a long line is wrapped into rows, or cut to one", () => {
  const long = "a".repeat(30) + "b".repeat(30) + "c".repeat(5);
  assert.deepEqual(O.rowsOf(long, 30, true), ["a".repeat(30), "b".repeat(30), "ccccc"]);
  assert.deepEqual(O.rowsOf(long, 30, false), [`${"a".repeat(29)}…`]);
  assert.deepEqual(O.rowsOf("short", 30, true), ["short"]);
  assert.deepEqual(O.rowsOf("", 30, true), [""]);
  assert.equal(O.rowsOf(long, 3, true)[0].length, 20, "never narrower than 20 characters");
});

test("colour codes go, and a text over the limit keeps its start and its end and says what went", () => {
  assert.deepEqual(O.linesOf("\x1b[31mred\x1b[0m\r\nplain\n"), ["red", "plain"]);
  const text = Array.from({ length: 1000 }, (_, i) => `line ${i + 1}`).join("\n");
  assert.deepEqual(O.capText(text, 100_000), { text, cut: false });
  const cut = O.capText(text, 2000);
  assert.equal(cut.cut, true);
  assert.ok(cut.text.length <= 2100);
  const lines = cut.text.split("\n");
  assert.equal(lines[0], "line 1");
  assert.equal(lines.at(-1), "line 1000");
  const mark = lines.find((l) => l.startsWith(O.CUT_MARK));
  const gone = Number(/(\d+) lines were left out/.exec(mark)[1]);
  assert.equal(lines.length - 1 + gone, 1000, "every line is either kept or counted");
});

test("the lines of a step that ran while a case ran are found by their times, and not guessed without them", () => {
  const times = O.timesOf("1000\n2000\n-\n5000\n9000\n", 5);
  assert.deepEqual(times, [1000, 2000, null, 5000, 9000]);
  assert.equal(O.timesOf("1000\n2000\n", 5), null, "another number of lines: the times are not of these lines");
  assert.equal(O.timesOf("", 0), null);
  const d = O.during(times, 4500, 6000);
  assert.equal(d.known, true);
  assert.ok(d.from <= 4 && d.to >= 4 && d.to < 5, JSON.stringify(d));
  assert.deepEqual(O.during(times, 20_000, 21_000), { known: true, from: 0, to: 0 }, "known, and nothing from then");
  assert.deepEqual(O.during(null, 1, 2), { known: false, from: 0, to: 0 });
  assert.match(O.clock(Date.UTC(2026, 0, 1, 14, 32, 7)), /^\d\d:\d\d:07$/);
});
