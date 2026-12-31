import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createSecrets, secretNames, serviceOf, oldServiceOf, hashOf, HIDDEN } from "./secrets.mjs";

// Every temporary folder of this file goes into one scratch folder, removed when the file is done.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
const dir = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-secrets-")));

/** A fake Keychain program: it logs its arguments and answers only for the service and account it knows. */
function fakeKeychain(answers) {
  const d = dir(), log = path.join(d, "calls.log"), prog = path.join(d, "fake-keychain.mjs");
  fs.writeFileSync(prog, `#!/usr/bin/env node
import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");
const answers = ${JSON.stringify(answers)};
const s = args[args.indexOf("-s") + 1], a = args[args.indexOf("-a") + 1];
const v = answers[s + "|" + a];
if (v === undefined) { process.stderr.write("The specified item could not be found in the keychain.\\n"); process.exit(44); }
process.stdout.write(v + "\\n");
`);
  fs.chmodSync(prog, 0o755);
  return { prog, log, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []) };
}

test("secretNames finds $NAME references once each, and nothing else", () => {
  assert.deepEqual(secretNames("password: $CUSTOMER_PASSWORD and $API_KEY, again $API_KEY"), ["CUSTOMER_PASSWORD", "API_KEY"]);
  assert.deepEqual(secretNames("costs $5 or $lower or 5$X"), ["X"]);
  assert.deepEqual(secretNames(undefined), []);
  assert.deepEqual(secretNames(42), []);
});

test("the Keychain service is workdeck-tests:, the folder name and a mark of the real path", () => {
  assert.match(serviceOf("/a/b/shop"), /^workdeck-tests:shop:[0-9a-f]{8}$/);
  assert.equal(serviceOf("/a/b/shop/"), serviceOf("/a/b/shop"));
  assert.equal(oldServiceOf("/a/b/shop/"), "workdeck-tests:shop");
});

test("two folders of one name do not share a service; a link to a folder is the same project", () => {
  const a = path.join(dir(), "shop"), b = path.join(dir(), "shop"), link = path.join(dir(), "shop");
  fs.mkdirSync(a); fs.mkdirSync(b); fs.symlinkSync(a, link);
  assert.notEqual(serviceOf(a), serviceOf(b));
  assert.equal(hashOf(link), hashOf(a));
});

test("an environment variable wins and the Keychain program is not called", async () => {
  const fake = fakeKeychain({ [serviceOf("/x/shop") + "|PASS"]: "from-keychain" });
  const s = createSecrets({ root: "/x/shop", keychain: fake.prog, env: { PASS: "from-env" } });
  assert.equal(await s.read("PASS"), "from-env");
  assert.deepEqual(fake.calls(), []);
});

test("the Keychain program is asked with the service and the account, and its answer is used", async () => {
  const fake = fakeKeychain({ [serviceOf("/x/shop") + "|PASS"]: "kc-secret" });
  const s = createSecrets({ root: "/x/shop", keychain: fake.prog, env: {} });
  assert.equal(await s.read("PASS"), "kc-secret");
  assert.deepEqual(fake.calls(), [["find-generic-password", "-s", serviceOf("/x/shop"), "-a", "PASS", "-w"]]);
});

test("a missing secret fails with its name and no other detail", async () => {
  const fake = fakeKeychain({ [serviceOf("/x/shop") + "|OTHER"]: "zzz-value" });
  const s = createSecrets({ root: "/x/shop", keychain: fake.prog, env: {} });
  await assert.rejects(s.read("NOPE"), (e) => {
    assert.match(e.message, /^NOPE is not set\. Set it in Herdr: Tests, Secrets\. Or set the environment variable NOPE\.$/);
    assert.doesNotMatch(e.message, /zzz-value/);
    return true;
  });
});

test("a Keychain program that is not there is the same clear message", async () => {
  const s = createSecrets({ root: "/x/shop", keychain: "/nonexistent/keychain-program", env: {} });
  await assert.rejects(s.read("PASS"), /PASS is not set\./);
});

test("hide replaces every known value with dots, longest first", async () => {
  const s = createSecrets({ root: "/x/shop", env: { A: "secret", B: "secretlonger" } });
  await s.read("A"); await s.read("B");
  assert.equal(s.hide("x secretlonger y secret z"), `x ${HIDDEN} y ${HIDDEN} z`);
  assert.equal(s.hide("nothing here"), "nothing here");
  assert.equal(s.hide(undefined), "");
});

test("hideData hides strings inside any shape and keeps other values", () => {
  const s = createSecrets({ root: "/x/shop", env: {} });
  s.remember("tok-123456");
  assert.deepEqual(s.hideData({ a: ["Bearer tok-123456"], n: 4, b: true, z: null, o: { k: "x tok-123456" } }),
    { a: [`Bearer ${HIDDEN}`], n: 4, b: true, z: null, o: { k: `x ${HIDDEN}` } });
});

test("cookie and local storage values from a storage state are hidden", () => {
  const s = createSecrets({ root: "/x/shop", env: {} });
  s.rememberStorage({ cookies: [{ name: "sid", value: "cookie-value-1" }], origins: [{ origin: "http://a", localStorage: [{ name: "t", value: "ls-value-2" }] }] });
  s.rememberStorage(null);
  assert.equal(s.hide("cookie-value-1 and ls-value-2"), `${HIDDEN} and ${HIDDEN}`);
});

test("remember ignores empty and non-text values", () => {
  const s = createSecrets({ root: "/x/shop", env: {} });
  s.remember(""); s.remember(undefined); s.remember(12);
  assert.equal(s.known.size, 0);
  assert.equal(s.hide("12 and empty"), "12 and empty");
});

// ---- Review round 2: what hide() covers, and what it must leave alone.
test("values from a storage state shorter than 8 characters are not remembered", () => {
  const s = createSecrets({ root: "/x/shop", env: {} });
  s.rememberStorage({ cookies: [{ name: "c", value: "xy" }], origins: [{ origin: "http://a", localStorage: [{ name: "a", value: "a" }, { name: "b", value: "passed" }] }] });
  assert.equal(s.hide("passed a xy"), "passed a xy");
});

test("a declared secret is hidden whatever its length", async () => {
  const s = createSecrets({ root: "/x/shop", env: { PIN: "1" } });
  await s.read("PIN");
  assert.equal(s.hide("code 1 ok"), `code ${HIDDEN} ok`);
});

test("a token inside a JSON value of the storage is remembered; short strings inside JSON are not", () => {
  const s = createSecrets({ root: "/x/shop", env: {} });
  s.rememberStorage({ origins: [{ origin: "http://a", localStorage: [{ name: "auth", value: JSON.stringify({ token: "tok-12345678", short: "abc", list: ["nested-value-9"] }) }] }] });
  assert.equal(s.hide("tok-12345678"), HIDDEN);
  assert.equal(s.hide("nested-value-9"), HIDDEN);
  assert.equal(s.hide("abc"), "abc");
});

test("the URL-encoded, JSON-escaped and base64 forms of each known value are hidden", async () => {
  const v = 'a+b "q"\\/ç=&x';
  const s = createSecrets({ root: "/x/shop", env: { SECRET_X: v } });
  await s.read("SECRET_X");
  assert.equal(s.hide(encodeURIComponent(v)), HIDDEN, "url");
  assert.equal(s.hide(JSON.stringify(v).slice(1, -1)), HIDDEN, "json");
  assert.equal(s.hide(Buffer.from(v).toString("base64")), HIDDEN, "base64");
  assert.equal(s.hide(Buffer.from(v).toString("base64url")), HIDDEN, "base64url");
});

test("hideResult changes only free text: status, ids, cause, environment, commit, seed, type and counts stay", async () => {
  const env = { SECRET_V: "secret-value-1" };
  const s = createSecrets({ root: "/x/shop", env });
  await s.read("SECRET_V");
  const r = {
    project: "shop", environment: "secret-value-1", commit: "secret-value-1", counts: { passed: 1 },
    cases: [{
      id: "secret-value-1", status: "passed", seed: "secret-value-1", cause: "secret-value-1", type: "api",
      title: "t secret-value-1", message: "m secret-value-1", data: { a: "secret-value-1" }, given: { k: "secret-value-1" },
      checks: [{ step: 1, name: "x", expected: "secret-value-1", actual: 2, ok: true }], needs: [],
    }],
  };
  const h = s.hideResult(r);
  assert.equal(h.environment, "secret-value-1");
  assert.equal(h.commit, "secret-value-1");
  assert.deepEqual(h.counts, { passed: 1 });
  const c = h.cases[0];
  assert.deepEqual([c.id, c.status, c.seed, c.cause, c.type], ["secret-value-1", "passed", "secret-value-1", "secret-value-1", "api"]);
  assert.equal(c.title, `t ${HIDDEN}`);
  assert.equal(c.message, `m ${HIDDEN}`);
  assert.deepEqual(c.data, { a: HIDDEN });
  assert.deepEqual(c.given, { k: HIDDEN });
  assert.deepEqual(c.checks[0], { step: 1, name: "x", expected: HIDDEN, actual: 2, ok: true });
});
