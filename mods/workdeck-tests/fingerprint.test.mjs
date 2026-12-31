// Fingerprints of cases, and the confirmed.json file that keeps them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fingerprint, stateOf, confirm, readConfirmed } from "./fingerprint.mjs";

const base = () => ({
  id: "ORD-1", title: "Create", description: null, type: "api", script: "tests/api/o.js",
  data: { qty: { kind: "int", min: 1 } }, rows: null,
  needs: [{ case: "PRD-1", take: "product_id", run: "once" }],
  steps: [{ do: "POST /orders", expect: ["status equals 201"] }],
});
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "fp-"));

test("the fingerprint ignores the title and the description, and the order of keys", () => {
  const a = base();
  const b = { ...base(), title: "Other title", description: "text" };
  b.data = { qty: { min: 1, kind: "int" } };
  assert.equal(fingerprint(a), fingerprint(b));
});

test("the fingerprint changes with the steps, the data, the rows, the needs, the type and the script", () => {
  const f = fingerprint(base());
  const changes = [
    (c) => { c.steps[0].expect[0] = "status equals 200"; },
    (c) => { c.data.qty.min = 2; },
    (c) => { c.rows = [{ qty: 1 }]; },
    (c) => { c.needs[0].run = "every"; },
    (c) => { c.type = "ui"; },
    (c) => { c.script = "tests/api/other.js"; },
  ];
  for (const change of changes) {
    const c = base();
    change(c);
    assert.notEqual(fingerprint(c), f);
  }
});

test("a case never confirmed is unconfirmed; confirmed and unchanged is matches; a change is changed", () => {
  const d = dir();
  const c = base();
  assert.equal(stateOf(d, c), "unconfirmed");
  confirm(d, c.id, fingerprint(c));
  assert.equal(stateOf(d, c), "matches");
  c.steps[0].do = "POST /orders again";
  assert.equal(stateOf(d, c), "changed");
  c.steps[0].do = "POST /orders";
  assert.equal(stateOf(d, c), "matches", "changing back matches again");
  c.title = "Only the title";
  assert.equal(stateOf(d, c), "matches", "the title is not part of it");
  fs.rmSync(d, { recursive: true, force: true });
});

test("a damaged confirmed.json counts as unconfirmed and is kept as a copy before it is written again", () => {
  const d = dir();
  const c = base();
  fs.writeFileSync(path.join(d, "confirmed.json"), "{ not json");
  assert.deepEqual(readConfirmed(d), { map: {}, damaged: true });
  assert.equal(stateOf(d, c), "unconfirmed");
  const r = confirm(d, c.id, fingerprint(c));
  assert.ok(r.kept, "the damaged file is kept");
  assert.equal(fs.readFileSync(r.kept, "utf8"), "{ not json");
  assert.equal(stateOf(d, c), "matches");
  fs.rmSync(d, { recursive: true, force: true });
});

test("a file that is a list or has numbers is damaged too", () => {
  const d = dir();
  fs.writeFileSync(path.join(d, "confirmed.json"), JSON.stringify([1, 2]));
  assert.equal(readConfirmed(d).damaged, true);
  fs.writeFileSync(path.join(d, "confirmed.json"), JSON.stringify({ A: 5 }));
  assert.equal(readConfirmed(d).damaged, true);
  fs.rmSync(d, { recursive: true, force: true });
});

test("confirm leaves no temporary file behind", () => {
  const d = dir();
  confirm(d, "A-1", "abc");
  confirm(d, "A-2", "def");
  assert.deepEqual(fs.readdirSync(d).sort(), ["confirmed.json"]);
  assert.deepEqual(readConfirmed(d).map, { "A-1": "abc", "A-2": "def" });
  fs.rmSync(d, { recursive: true, force: true });
});
