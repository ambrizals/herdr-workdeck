import test from "node:test";
import { maskLine } from "./secrets-find.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { makeFake } from "./fake-security.mjs";
import { handle, parseInput, receive } from "./secrets-cli.mjs";
import { accountOf, createSecrets, oldServiceOf, serviceOf } from "./secrets.mjs";
import { findAll, findInText, plainSecret, publicFindings, secretField, suggestedName } from "./secrets-find.mjs";
import { setLine } from "./secrets-lines.mjs";
import { agentList, listSecrets, planRun } from "./secrets-list.mjs";
import { allowOnce, askMessage, changeStore, readStore, takeAllowance } from "./secrets-store.mjs";
import { loadProject } from "./config.mjs";
import { needsByCase, usedNames } from "./secrets-uses.mjs";
import { useSecret } from "./secrets-write.mjs";
import { run } from "./run.mjs";
import { parse } from "./yaml.mjs";

const HERE = import.meta.dirname;
const made = [];
process.on("exit", () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmp = (p = "sec-") => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); made.push(d); return d; };

const CONFIG = `# the shop
environments:
  local:
    api: http://127.0.0.1:9
  staging:
    api: http://staging.invalid:9
  production:
    api: http://prod.invalid
    run: never
sign_ins:
  customer:
    request: POST /auth/login   # sign in
    body:
      email: ana@example.com
      password: $CUSTOMER_PASSWORD
    take:
      token: body.token
    send:
      Authorization: Bearer {token}
  delivery:
    send:
      X-Api-Key: $DELIVERY_KEY
`;
const CASES = `feature: Orders
cases:
  - id: ORD-001
    title: create
    type: api
    script: tests/api/a.js
    signed_in_as: customer
  - id: ORD-002
    title: needs the first
    type: api
    script: tests/api/a.js
    needs:
      - case: ORD-001
  - id: ORD-003
    title: delivery
    type: api
    script: tests/api/a.js
    signed_in_as: delivery
    data:
      code: $COUPON_CODE
  - id: ORD-004
    title: open
    type: api
    script: tests/api/a.js
`;
function project(config = CONFIG, cases = CASES) {
  const root = path.join(tmp(), "shop");
  for (const d of ["tests/cases", "tests/api", "tests/lib"]) fs.mkdirSync(path.join(root, d), { recursive: true });
  fs.writeFileSync(path.join(root, "tests/config.yaml"), config);
  fs.writeFileSync(path.join(root, "tests/cases/orders.yaml"), cases);
  fs.writeFileSync(path.join(root, "tests/api/a.js"), "// a\n");
  fs.writeFileSync(path.join(root, "tests/lib/case.js"), "// lib\n");
  return root;
}
/** A project, a fake Keychain and a store folder of their own. */
function setup(config, cases, env = {}) {
  const root = project(config, cases), kc = makeFake(tmp("kc-")), storeDir = tmp("store-");
  const full = { ...env, TESTS_KEYCHAIN: kc.program };
  const options = { root, storeDir, env: full };
  const call = (command, input = {}) => handle(command, input, options);
  return { root, kc, storeDir, env: full, options, call };
}
const read = (root, f) => fs.readFileSync(path.join(root, f), "utf8");
const allFiles = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile());
const holds = (dir, value) => allFiles(dir).some((f) => fs.readFileSync(f, "utf8").includes(value));

test("a case needs what its sign-in and the cases it needs use", () => {
  const p = loadProject(project());
  const n = needsByCase(p);
  assert.deepEqual([...n.get("ORD-002").names], ["CUSTOMER_PASSWORD"]);
  assert.equal(n.get("ORD-002").why.get("CUSTOMER_PASSWORD"), "this case needs ORD-001");
  assert.equal(n.get("ORD-001").why.get("CUSTOMER_PASSWORD"), "this case signs in as Customer");
  assert.deepEqual([...n.get("ORD-003").names].sort(), ["COUPON_CODE", "DELIVERY_KEY"]);
  const used = usedNames(p);
  assert.deepEqual(used.map((u) => [u.name, u.uses[0].label, u.cases.length]), [["CUSTOMER_PASSWORD", 'Sign-in "Customer"', 2], ["DELIVERY_KEY", "Header X-Api-Key", 1], ["COUPON_CODE", "Data of ORD-003", 1]]);
});

test("per environment: the environment's value first, then the one for all; a variable wins over both", async () => {
  const s = setup();
  const save = (env, value) => s.call("set", { name: "CUSTOMER_PASSWORD", env, value });
  assert.equal((await save(null, "for-all")).ok, true);
  assert.equal((await save("staging", "for-staging")).ok, true);
  assert.equal(s.kc.items()[`${serviceOf(s.root)}|${accountOf("CUSTOMER_PASSWORD", "staging")}`], "for-staging");
  const value = (environment, env = {}) => createSecrets({ root: s.root, keychain: s.kc.program, environment, env }).read("CUSTOMER_PASSWORD");
  assert.equal(await value("local"), "for-all");
  assert.equal(await value("staging"), "for-staging");
  assert.equal(await value("staging", { CUSTOMER_PASSWORD: "from-shell" }), "from-shell");
  assert.match((await save("production", "x")).message, /no such environment/);
  assert.match((await s.call("set", { name: "lower", value: "x" })).message, /not a name/);
  assert.match((await save(null, "\n\n")).message, /empty/);
  assert.equal((await save(null, "\npasted  \r\n")).ok, true);
  assert.equal(await value("local"), "pasted  ");
});

test("the list says where each name is used and set, reads no value, and keeps a name no file uses", async () => {
  const s = setup(undefined, undefined, { COUPON_CODE: "shell-coupon" });
  await s.call("set", { name: "DELIVERY_KEY", env: "staging", value: "key-value-55" });
  await s.call("set", { name: "OLD_TOKEN", value: "old-token-value" });
  const from = s.kc.calls().length;
  const list = await s.call("list");
  assert.ok(s.kc.calls().slice(from).every((c) => !c.includes("-w") && !c.includes("-g")), "no value is read");
  const by = Object.fromEntries(list.names.map((n) => [n.name, n]));
  assert.deepEqual(by.CUSTOMER_PASSWORD.entries, []);
  assert.deepEqual(by.DELIVERY_KEY.entries.map((e) => e.env), ["staging"]);
  assert.equal(by.COUPON_CODE.envVar, true);
  assert.equal(by.OLD_TOKEN.used, false);
  assert.ok(!/key-value-55|old-token-value|shell-coupon/.test(JSON.stringify(list)));
  assert.deepEqual(list.environments, ["local", "staging"]);
  await s.call("remove", { name: "OLD_TOKEN" });
  assert.ok(!(await s.call("list")).names.some((n) => n.name === "OLD_TOKEN"));
  assert.equal(s.kc.items()[`${serviceOf(s.root)}|OLD_TOKEN`], undefined);
});

test("an entry under the old folder name is only offered; taking it over makes this project's own", async () => {
  const s = setup();
  const { saveValue } = await import("./keychain.mjs");
  await saveValue(s.kc.program, oldServiceOf(s.root), "CUSTOMER_PASSWORD", "old-entry-value");
  await assert.rejects(createSecrets({ root: s.root, keychain: s.kc.program, env: {} }).read("CUSTOMER_PASSWORD"), /is not set/);
  const before = (await s.call("list")).names[0];
  assert.equal(before.old, true);
  assert.equal(before.entries.length, 0);
  const took = await s.call("takeover", { name: "CUSTOMER_PASSWORD" });
  assert.deepEqual(took, { ok: true });
  assert.equal(s.kc.items()[`${serviceOf(s.root)}|CUSTOMER_PASSWORD`], "old-entry-value");
  assert.equal(s.kc.items()[`${oldServiceOf(s.root)}|CUSTOMER_PASSWORD`], "old-entry-value", "the old one stays for the other project");
  assert.equal((await s.call("list")).names[0].old, false);
});

test("what agents get: names, uses, set or not and from where; never a value, and nothing read", async () => {
  const s = setup(undefined, undefined, { COUPON_CODE: "shell-coupon" });
  await s.call("set", { name: "DELIVERY_KEY", value: "key-value-55" });
  const from = s.kc.calls().length;
  const a = await agentList(s.options);
  assert.ok(s.kc.calls().slice(from).every((c) => !c.includes("-w") && !c.includes("-g")));
  assert.deepEqual(a.secrets.map((x) => [x.name, x.set, x.from]), [["CUSTOMER_PASSWORD", false, null], ["DELIVERY_KEY", true, "keychain"], ["COUPON_CODE", true, "environment"]]);
  assert.ok(!/key-value-55|shell-coupon/.test(JSON.stringify(a)));
  const cli = spawnSync(process.execPath, [path.join(HERE, "tests.mjs"), "secrets"], { cwd: s.root, env: { ...process.env, TESTS_KEYCHAIN: s.kc.program, TESTS_SECRETS_DATA: s.storeDir, COUPON_CODE: "shell-coupon" }, encoding: "utf8" });
  assert.equal(cli.status, 0, cli.stdout);
  assert.deepEqual(JSON.parse(cli.stdout), a);
});

test("the plan before a run: what is missing for the environment, and how many can run", async () => {
  const s = setup();
  await s.call("set", { name: "DELIVERY_KEY", env: "staging", value: "k1" });
  await s.call("set", { name: "COUPON_CODE", value: "c1" });
  const local = await planRun({ ...s.options, environment: "local" });
  assert.deepEqual(local.missing.sort(), ["CUSTOMER_PASSWORD", "DELIVERY_KEY"]);
  assert.deepEqual([local.total, local.waiting.length, local.ask], [4, 3, false]);
  const staging = await planRun({ ...s.options, environment: "staging" });
  assert.deepEqual(staging.missing, ["CUSTOMER_PASSWORD"]);
  assert.equal(staging.ask, true);
  const one = await planRun({ ...s.options, environment: "staging", ids: ["ORD-004"] });
  assert.deepEqual([one.names, one.ask], [[], false]);
});

const quiet = (s, extra) => run({ root: s.root, here: HERE, keychain: s.kc.program, storeDir: s.storeDir, dataDir: path.join(s.root, "..", "data"), k6: "/usr/bin/true", ...extra });

test("a missing secret: nothing starts, with the new message; with skipMissing the others run and the rest are blocked with the name", async () => {
  const s = setup();
  const stop = await quiet(s, {});
  assert.equal(stop.code, 2);
  assert.match(stop.lines.join("\n"), /^CUSTOMER_PASSWORD is not set\. Set it in Herdr: Tests, Secrets\.$/m);
  assert.match(stop.lines.join("\n"), /Or set the environment variable CUSTOMER_PASSWORD, COUPON_CODE, DELIVERY_KEY\./);
  assert.ok(!fs.existsSync(path.join(s.root, "..", "data")));
  await s.call("set", { name: "DELIVERY_KEY", value: "key-value-55" });
  await s.call("set", { name: "COUPON_CODE", value: "coupon-value-77" });
  const r = await quiet(s, { skipMissing: true });
  const by = Object.fromEntries(r.result.cases.map((c) => [c.id, c]));
  assert.deepEqual([by["ORD-001"].status, by["ORD-001"].missing], ["blocked", ["CUSTOMER_PASSWORD"]]);
  assert.equal(by["ORD-001"].message, "Not run: CUSTOMER_PASSWORD is not set, and this case signs in as Customer. No request was sent.");
  assert.equal(by["ORD-002"].status, "blocked");
  assert.equal(by["ORD-001"].started, false);
  // The fake k6 ran the other two (they end in an error: it prints no result).
  assert.deepEqual([by["ORD-003"].started, by["ORD-004"].started], [true, true]);
  assert.match(r.lines.join("\n"), /CUSTOMER_PASSWORD is not set/);
  const everything = `${r.lines.join("\n")}${JSON.stringify(r.result)}`;
  assert.ok(!/key-value-55|coupon-value-77/.test(everything), "no value in the output or the result");
  assert.ok(!holds(path.join(s.root, "..", "data"), "coupon-value-77"));
  assert.ok(!holds(s.storeDir, "coupon-value-77"));
});

test("the tests command takes --skip-missing and never a value", async () => {
  const { parseArgs } = await import("./tests.mjs");
  assert.equal(parseArgs(["run", "--skip-missing"]).skipMissing, true);
  for (const flag of ["--value", "--secret", "--password"]) assert.throws(() => parseArgs(["run", flag, "x"]), /unknown option/);
});

test("ask before a run: off for local, on for others, kept outside the project; a yes counts once, for that environment, for a minute", async () => {
  const s = setup();
  assert.deepEqual(readStore(s.storeDir, s.root).ask, { local: false, others: true });
  for (const n of ["CUSTOMER_PASSWORD", "DELIVERY_KEY", "COUPON_CODE"]) await s.call("set", { name: n, value: `v-${n}` });
  const from = s.kc.calls().length;
  const stopped = await quiet(s, { env: "staging" });
  assert.equal(stopped.code, 2);
  assert.equal(stopped.lines[0], "Staging asks before it uses secrets. Start this run in Herdr: Tests.");
  assert.equal(s.kc.calls().length, from, "the Keychain is not touched");
  assert.equal(askMessage("local")[0], "L");
  allowOnce(s.storeDir, s.root, "staging");
  assert.equal(takeAllowance(s.storeDir, s.root, "local"), false, "another environment uses it up");
  allowOnce(s.storeDir, s.root, "staging", Date.now() - 120_000);
  assert.equal(takeAllowance(s.storeDir, s.root, "staging"), false, "too old");
  await s.call("allow", { environment: "staging" });
  const allowed = await quiet(s, { env: "staging", ids: ["ORD-004", "ORD-003"] });
  assert.ok(!allowed.lines.join("\n").includes("asks before"));
  assert.match((await quiet(s, { env: "staging" })).lines[0], /asks before/, "only once");
  await s.call("ask", { local: true, others: false });
  assert.match((await quiet(s, {})).lines[0], /^Local asks/);
  assert.ok(!(await quiet(s, { env: "staging" })).lines[0].includes("asks"));
  // A case with no secret is never asked about.
  assert.ok(!(await quiet(s, { ids: ["ORD-004"] })).lines[0].includes("asks"));
  assert.ok(!fs.readdirSync(path.join(s.root, "tests")).includes("secrets.json"));
});

test("fields that hold a password are found by their name; names, places, made-up and empty values are not", () => {
  for (const k of ["password", "passwd", "client_secret", "apiToken", "X-Api-Key", "api_key", "Authorization", "access_token"]) assert.equal(secretField(k), true, k);
  for (const k of ["email", "token_type", "password_min_length", "secret_name", "max_tokens", "tokenizer", "key", "idempotency_key"]) assert.equal(secretField(k), false, k);
  for (const v of ["", " ", "$X", "Bearer $X", "Bearer {token}", "{password}", "random text 12", "random uuid", "Bearer", true, null, 3]) assert.equal(plainSecret(v), null, String(v));
  assert.deepEqual(plainSecret("Bearer abc123"), { value: "abc123", before: "Bearer " });
  assert.equal(plainSecret("hunter 2").value, "hunter 2");
  assert.equal(suggestedName("customer", "password"), "CUSTOMER_PASSWORD");
  assert.equal(suggestedName("2fa", "secretKey"), "TEST_2FA_SECRET_KEY");
});

const PLAIN = `environments:\r
  local:\r
    api: http://127.0.0.1:9\r
sign_ins:\r
  customer:\r
    request: POST /auth/login\r
    body:\r
      email: ana@example.com\r
      password: "hunter 2 # not a comment"   # her own\r
    take:\r
      token: body.token\r
    send:\r
      Authorization: Bearer {token}\r
      X-Api-Key: Token plain-key-4455\r
`;
const PLAIN_CASES = `feature: Orders
cases:
  - id: ORD-001
    title: create
    type: api
    script: tests/api/a.js
    data:
      card_token: tok_live_998877
      note: hello
    rows:
      - password: row-pass-1234
        qty: 1
`;

test("what the screen gets of a found value is where it is, with dots; the value is not in it", () => {
  const root = project(PLAIN, PLAIN_CASES);
  const found = findAll(root);
  assert.deepEqual(found.map((f) => [f.file, f.path.join("."), f.name]), [
    ["tests/config.yaml", "sign_ins.customer.body.password", "CUSTOMER_PASSWORD"],
    ["tests/config.yaml", "sign_ins.customer.send.X-Api-Key", "CUSTOMER_X_API_KEY"],
    ["tests/cases/orders.yaml", "cases.0.data.card_token", "ORD_001_CARD_TOKEN"],
    ["tests/cases/orders.yaml", "cases.0.rows.0.password", "ORD_001_PASSWORD"],
  ]);
  const shown = JSON.stringify(publicFindings(root, found));
  for (const v of ["hunter 2", "plain-key-4455", "tok_live_998877", "row-pass-1234"]) assert.ok(!shown.includes(v), v);
  assert.ok(shown.includes("••••••••") && shown.includes("ana@example.com"));
  assert.equal(findInText("tests/config.yaml", "a: [1]\n").length, 0);
});

test("moving a found value saves it first, then writes only its name; every other byte stays", async () => {
  const s = setup(PLAIN, PLAIN_CASES);
  for (const f of findAll(s.root)) {
    const r = await s.call("move", { id: f.id });
    assert.equal(r.ok, true, r.message);
    assert.ok(!JSON.stringify(r).includes(f.value));
    assert.equal(s.kc.items()[`${serviceOf(s.root)}|${r.name}`], f.value);
  }
  assert.equal(read(s.root, "tests/config.yaml"), PLAIN.replace('"hunter 2 # not a comment"', "$CUSTOMER_PASSWORD").replace("Token plain-key-4455", "Token $CUSTOMER_X_API_KEY"));
  assert.equal(read(s.root, "tests/cases/orders.yaml"), PLAIN_CASES.replace("tok_live_998877", "$ORD_001_CARD_TOKEN").replace("row-pass-1234", "$ORD_001_PASSWORD"));
  assert.equal(findAll(s.root).length, 0);
  assert.equal(loadProject(s.root).problems.length, 0);
});

test("a move that the Keychain refuses leaves the file; a taken name gets a number; 'not a secret' is remembered by field", async () => {
  const s = setup(PLAIN, PLAIN_CASES);
  const [first] = findAll(s.root);
  s.kc.refuse(true);
  const r = await s.call("move", { id: first.id });
  assert.equal(r.ok, false);
  assert.ok(!r.message.includes("hunter"));
  assert.equal(read(s.root, "tests/config.yaml"), PLAIN);
  s.kc.refuse(false);
  await s.call("set", { name: "CUSTOMER_PASSWORD", value: "another" });
  assert.equal((await s.call("move", { id: first.id })).name, "CUSTOMER_PASSWORD_2");
  const next = findAll(s.root)[0];
  await s.call("not-secret", { id: next.id });
  assert.ok(!(await s.call("list")).found.some((f) => f.id === next.id));
  assert.ok(!holds(s.storeDir, next.value), "kept by file and field, not by value");
  assert.ok(readStore(s.storeDir, s.root).notSecret.includes(next.id));
});

test("a new secret in a sign-in, a header or a case: the lines are shown, then only those are written", async () => {
  const s = setup();
  const before = read(s.root, "tests/config.yaml");
  const where = { kind: "header", id: "delivery", field: "X-Shop" };
  const look = await s.call("use", { name: "SHOP_KEY", where });
  assert.equal(look.ok, true);
  assert.ok(look.lines.some((l) => l.added && l.text.trim() === "X-Shop: $SHOP_KEY"));
  assert.equal(read(s.root, "tests/config.yaml"), before, "showing writes nothing");
  assert.equal((await s.call("use", { name: "SHOP_KEY", where, dry: false, seen: look.seen })).ok, true);
  assert.equal(read(s.root, "tests/config.yaml"), `${before}      X-Shop: $SHOP_KEY\n`);
  const stale = await s.call("use", { name: "OTHER", where, dry: false, seen: look.seen });
  assert.match(stale.message, /changed meanwhile/);

  const pass = await s.call("use", { name: "NEW_PASSWORD", where: { kind: "password", id: "customer" }, dry: false, seen: (await s.call("use", { name: "NEW_PASSWORD", where: { kind: "password", id: "customer" } })).seen });
  assert.equal(pass.ok, true, pass.message);
  assert.ok(read(s.root, "tests/config.yaml").includes("      password: $NEW_PASSWORD\n"));
  assert.ok(read(s.root, "tests/config.yaml").includes("# sign in"));

  const inCase = { kind: "data", id: "ORD-004", field: "card_token" };
  const seen = (await s.call("use", { name: "CARD_TOKEN", where: inCase })).seen;
  assert.equal((await s.call("use", { name: "CARD_TOKEN", where: inCase, dry: false, seen })).ok, true);
  assert.equal(read(s.root, "tests/cases/orders.yaml"), `${CASES}    data:\n      card_token: $CARD_TOKEN\n`);
  assert.equal(loadProject(s.root).problems.length, 0);
});

test("a line is added inside the right block, before what follows it", () => {
  const text = "a:\n  b:\n    c: 1\n\n  # about d\n  d:\n    e: 2\n";
  assert.equal(setLine(text, ["a", "b", "x"], "$X").text, "a:\n  b:\n    c: 1\n    x: $X\n\n  # about d\n  d:\n    e: 2\n");
  assert.equal(parse(setLine(text, ["a", "d", "new", "y"], "$Y").text).a.d.new.y, "$Y");
  assert.equal(setLine("a: 1\n", ["a", "b"], "$B"), null);
});

test("a shape that cannot be written gives the line to paste", async () => {
  const s = setup();
  fs.writeFileSync(path.join(s.root, "tests/config.local.yaml"), "sign_ins:\n  extra:\n    send:\n      X-Api-Key: abc\n");
  const r = await s.call("use", { name: "X_KEY", where: { kind: "header", id: "extra", field: "X-Api-Key" } });
  assert.deepEqual([r.ok, r.manual, r.file], [true, "X-Api-Key: $X_KEY", "tests/config.yaml"]);
});

test("the command takes a value on standard input only and prints no value, also when the input is broken", () => {
  const s = setup();
  const cli = (command, input) => spawnSync(process.execPath, [path.join(HERE, "secrets-cli.mjs"), command, "--project", s.root], { input, env: { ...process.env, TESTS_KEYCHAIN: s.kc.program, TESTS_SECRETS_DATA: s.storeDir }, encoding: "utf8" });
  const value = "stdin-value-31337";
  const ok = cli("set", JSON.stringify({ name: "CUSTOMER_PASSWORD", value }));
  assert.equal(ok.status, 0, ok.stdout);
  const broken = cli("set", `{"name":"CUSTOMER_PASSWORD","value":"${value}`);
  assert.equal(broken.status, 1);
  assert.equal(parseInput(`${value}`), null);
  for (const r of [ok, broken, cli("list", "{}")]) assert.ok(!`${r.stdout}${r.stderr}`.includes(value));
  assert.ok(!JSON.stringify(s.kc.calls()).includes(value));
  assert.ok(!holds(s.storeDir, value) && !holds(s.root, value));
});

test("receive: one request on this computer with its token sets the value, and nothing else is answered", async () => {
  const s = setup(), dir = tmp("ready-"), ready = path.join(dir, "ready");
  const done = receive(ready, { root: s.root, env: s.env, storeDir: s.storeDir }, { timeout: 10_000 });
  while (!fs.existsSync(ready)) await new Promise((r) => setTimeout(r, 10));
  assert.equal(fs.statSync(ready).mode & 0o777, 0o600);
  const { port, token } = JSON.parse(fs.readFileSync(ready, "utf8"));
  const value = "over-loopback-808";
  const body = JSON.stringify({ project: s.root, name: "CUSTOMER_PASSWORD", env: null, value });
  const url = `http://127.0.0.1:${port}/set`;
  assert.equal((await fetch(url, { method: "POST", body })).status, 403);
  assert.equal((await fetch(url, { method: "POST", headers: { "x-token": "wrong" }, body })).status, 403);
  const r = await fetch(url, { method: "POST", headers: { "x-token": token }, body });
  const answer = await r.text();
  assert.deepEqual(JSON.parse(answer), { ok: true });
  await done;
  assert.equal(s.kc.items()[`${serviceOf(s.root)}|CUSTOMER_PASSWORD`], value);
  await assert.rejects(fetch(url, { method: "POST", headers: { "x-token": token }, body }), "it has ended");
  assert.ok(!holds(dir, value) && !JSON.stringify(s.kc.calls()).includes(value));
});

test("a line near a shown one is dotted only when it holds a secret", () => {
  assert.equal(maskLine("  password: hunter22"), "  password: ••••••••");
  assert.equal(maskLine('  api_key: "abc-123"  # old'), "  api_key: ••••••••");
  for (const line of ["  token: body.token", "  Authorization: Bearer {token}", "  password: $ADMIN_PASSWORD", "  email: a@b.example"]) assert.equal(maskLine(line), line);
});

test("a field marked not secret is remembered by the case's id, so a case added above changes nothing", () => {
  const file = "tests/cases/a.yaml", one = "  - id: A-002\n    data:\n      password: plain-one\n";
  const ids = (cases) => findInText(file, `feature: A\ncases:\n${cases}`).map((f) => f.id);
  assert.deepEqual(ids(one), [`${file} A-002.data.password`]);
  assert.deepEqual(ids(`  - id: A-001\n    title: new\n${one}`), [`${file} A-002.data.password`]);
});
