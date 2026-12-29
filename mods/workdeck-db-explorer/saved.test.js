import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSaved, psqlArgs, savedConnection, savedEntry, explain, keychainLabel, newId } from "./saved.js";

const base = { id: "abc123def456", name: "", host: " db.example.com ", port: "", user: "app", database: "shop", ssl: true, password: "secret-pw" };

test("an entry is trimmed, gets defaults, and never holds the password", () => {
  const e = savedEntry(base);
  assert.deepEqual(e, { id: base.id, type: "postgres", host: "db.example.com", port: "5432", user: "app", database: "shop", ssl: true, password: true, name: "shop@db.example.com" });
  assert.ok(!JSON.stringify(e).includes("secret-pw"));
  assert.match(newId(), /^[a-z0-9]{12}$/);
});

test("bad values are refused", () => {
  for (const bad of [{ host: "" }, { host: "a b" }, { host: "x;rm" }, { user: " " }, { port: "99999" }, { id: 'a" -x' }, { name: "a\nb" }]) assert.throws(() => savedEntry({ ...base, ...bad }));
});

test("a damaged file is an error, an empty one is an empty list", () => {
  assert.deepEqual(parseSaved(null), []);
  assert.throws(() => parseSaved("{oops"));
  assert.throws(() => parseSaved("{}"));
});

test("a connection that looks like production is marked", () => {
  assert.equal(savedConnection(savedEntry(base)).production, false);
  assert.equal(savedConnection(savedEntry({ ...base, host: "prod-db.example.com" })).production, true);
});

test("sessions are read-only unless changes are allowed, and psql commands are refused", () => {
  const e = savedEntry(base);
  assert.ok(psqlArgs(e, "shop", "select 1", null).some((a) => a.includes("default_transaction_read_only=on")));
  assert.ok(!psqlArgs(e, "shop", "select 1", null, { readOnly: false }).some((a) => a.includes("read_only=on")));
  assert.throws(() => psqlArgs(e, "shop", " \\! id", null));
});

test("labels hold no quotes, and pooler errors are explained", () => {
  assert.equal(keychainLabel('a"b\\c\n'), "DB Explorer: a_b_c_");
  assert.match(explain("unsupported startup parameter: options"), /direct host/);
});
