// signins-save.mjs: a sign-in is written into tests/config.yaml with the rest of the file byte for byte; one sign-in is
// shared by as many cases as are chosen; refusals leave every file untouched.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { listSignIns, saveSignIn, useSignIn } from "./signins-save.mjs";
import { loadProject } from "./config.mjs";
import { parse } from "./yaml.mjs";

const CONFIG = [
  "# Where the tests may run.",
  "environments:",
  "  local:",
  "    ui: http://127.0.0.1:9   # the shop",
  "    api: http://127.0.0.1:9",
  "",
  "# Who the tests can be.",
  "sign_ins:",
  "  customer:",
  "    request: POST /auth/login   # the shop's login",
  "    body:",
  "      email: ana@example.com",
  "      password: $CUSTOMER_PASSWORD",
  "    take:",
  "      token: body.token",
  "    send:",
  "      Authorization: Bearer {token}",
  "  delivery:",
  "    send:",
  "      X-Api-Key: $DELIVERY_KEY",
  "",
].join("\n");
const ORDERS = [
  "feature: Orders",
  "cases:",
  "  - id: ORD-1",
  "    title: Create an order",
  "    type: api",
  "    script: tests/api/o.js",
  "    signed_in_as: customer",
  "    steps:",
  "      - do: POST /orders",
  "        expect:",
  "          - status equals 201",
  "",
  "  # Nobody signs in here yet.",
  "  - id: ORD-2",
  "    title: List the orders",
  "    type: api",
  "    script: tests/api/o.js",
  "    data:",
  "      qty: 2",
  "",
  "  - id: ORD-3",
  "    title: Cancel an order",
  "    type: api",
  "    script: tests/api/o.js",
  "    signed_in_as: delivery",
  "    login: fresh",
  "",
  "  - id: LOG-1",
  "    title: Log in with the page",
  "    type: ui",
  "",
  "  - id: UI-1",
  "    title: See the orders page",
  "    type: ui",
  "",
].join("\n");

function project(config = CONFIG) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "signins-"));
  fs.mkdirSync(path.join(root, "tests/cases"), { recursive: true });
  fs.mkdirSync(path.join(root, "tests/api"), { recursive: true });
  fs.mkdirSync(path.join(root, "tests/lib"), { recursive: true });
  fs.writeFileSync(path.join(root, "tests/config.yaml"), config);
  fs.writeFileSync(path.join(root, "tests/cases/orders.yaml"), ORDERS);
  fs.writeFileSync(path.join(root, "tests/api/o.js"), "export default function () {}\n");
  fs.writeFileSync(path.join(root, "tests/lib/case.js"), "");
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
  return { root, config: () => read("tests/config.yaml"), orders: () => read("tests/cases/orders.yaml"), list: () => listSignIns(root) };
}
const named = (list, name) => list.sign_ins.find((s) => s.name === name);

test("the list: each sign-in with the cases that use it, and the cases of nobody", () => {
  const p = project();
  assert.deepEqual(loadProject(p.root).problems, []);
  const l = p.list();
  assert.deepEqual(l.sign_ins.map((s) => s.name), ["customer", "delivery"]);
  assert.deepEqual(named(l, "customer").cases.map((c) => c.id), ["ORD-1"]);
  assert.deepEqual(named(l, "delivery").cases, [{ id: "ORD-3", title: "Cancel an order", type: "api", login: "fresh", file: "tests/cases/orders.yaml" }]);
  assert.deepEqual(l.nobody.map((c) => c.id), ["ORD-2", "LOG-1", "UI-1"]);
  assert.deepEqual(named(l, "customer").secrets, ["CUSTOMER_PASSWORD"]);
  assert.equal(named(l, "customer").edit.body.password, "$CUSTOMER_PASSWORD", "only the name, as the file has it");
  assert.equal(named(l, "customer").local, false);
  assert.deepEqual(Object.keys(l.files), ["tests/cases/orders.yaml"]);
});

test("a sign-in of config.local.yaml alone is listed, marked, and has nothing to edit", () => {
  const p = project();
  fs.writeFileSync(path.join(p.root, "tests/config.local.yaml"), "sign_ins:\n  mine:\n    send:\n      X-Me: yes\n  customer:\n    take:\n      token: body.jwt\n");
  const l = p.list();
  assert.equal(named(l, "mine").edit, null);
  assert.equal(named(l, "mine").local, true);
  assert.deepEqual(named(l, "mine").shown, { send: { "X-Me": "yes" } });
  assert.equal(named(l, "customer").local, true);
  assert.equal(named(l, "customer").edit.take.token, "body.token", "what the team's file says");
  assert.equal(named(l, "customer").shown.take.token, "body.jwt", "what a run uses");
});

test("changing one value changes one line; comments and the rest stay byte for byte", () => {
  const p = project(), l = p.list();
  const next = { ...named(l, "customer").edit, take: { token: "body.access_token" } };
  const r = saveSignIn({ root: p.root, seen: l.seen, name: "customer", was: "customer", next });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(p.config(), CONFIG.replace("token: body.token", "token: body.access_token"));
  assert.deepEqual(r.messages, []);
  // Saving the same again writes nothing.
  const again = saveSignIn({ root: p.root, seen: r.sha, name: "customer", was: "customer", next });
  assert.equal(again.ok, true);
  assert.equal(again.sha, r.sha);
});

test("a new sign-in goes after the others; the first one of a file adds sign_ins:", () => {
  const p = project(), l = p.list();
  const r = saveSignIn({ root: p.root, seen: l.seen, name: "admin", next: { ui_case: "LOG-1", request: "", take: {} } });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(p.config().startsWith(CONFIG.trimEnd()), "what was there is as it was");
  assert.deepEqual(parse(p.config()).sign_ins.admin, { ui_case: "LOG-1" }, "nothing empty is written");
  assert.deepEqual(Object.keys(parse(p.config()).sign_ins), ["customer", "delivery", "admin"]);

  const bare = project("environments:\n  local:\n    api: http://127.0.0.1:9\n");
  // No sign-in exists there yet, so the cases that name one are problems already: they are not new ones.
  const first = saveSignIn({ root: bare.root, seen: bare.list().seen, name: "customer", next: { send: { "X-Api-Key": "$KEY" } } });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(bare.config(), "environments:\n  local:\n    api: http://127.0.0.1:9\nsign_ins:\n  customer:\n    send:\n      X-Api-Key: $KEY\n");
});

test("what is refused, with the file untouched", () => {
  const p = project(), l = p.list(), edit = named(l, "customer").edit;
  const same = () => assert.equal(p.config(), CONFIG);
  assert.equal(saveSignIn({ root: p.root, seen: "0".repeat(64), name: "customer", was: "customer", next: edit }).reason, "changed");
  let r = saveSignIn({ root: p.root, seen: l.seen, name: "delivery", next: { send: { A: "b" } } });
  assert.match(r.messages[0], /already a sign-in called delivery/);
  r = saveSignIn({ root: p.root, seen: l.seen, name: "shopper", was: "customer", next: edit });
  assert.match(r.messages[0], /keeps its name: 1 case uses it/);
  r = saveSignIn({ root: p.root, seen: l.seen, name: "customer", was: "customer", next: null });
  assert.match(r.messages[0], /not removed: 1 case uses it \(ORD-1\)/);
  r = saveSignIn({ root: p.root, seen: l.seen, name: "no way", next: { send: { A: "b" } } });
  assert.equal(r.reason, "invalid");
  r = saveSignIn({ root: p.root, seen: l.seen, name: "ghost", was: "ghost", next: edit });
  assert.equal(r.reason, "missing");
  // What the project's own checks refuse: a value that is sent but never taken, and a login case that is not one.
  r = saveSignIn({ root: p.root, seen: l.seen, name: "customer", was: "customer", next: { ...edit, send: { Authorization: "Bearer {jwt}" } } });
  assert.match(r.messages.join("\n"), /uses \{jwt\}, which is not in take/);
  r = saveSignIn({ root: p.root, seen: l.seen, name: "customer", was: "customer", next: { ...edit, ui_case: "ORD-1" } });
  assert.match(r.messages.join("\n"), /ui_case ORD-1 must be a ui case/);
  r = saveSignIn({ root: p.root, seen: l.seen, name: "empty", next: {} });
  assert.match(r.messages.join("\n"), /needs at least one of request, send or ui_case/);
  same();
});

test("one sign-in for several cases: chosen together, each case keeps its other lines", () => {
  const p = project(), l = p.list();
  const r = useSignIn({ root: p.root, name: "customer", use: ["ORD-2", "ORD-3"], seen: l.files });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.done, ["ORD-2", "ORD-3"]);
  const want = ORDERS
    .replace("    script: tests/api/o.js\n    data:", "    script: tests/api/o.js\n    signed_in_as: customer\n    data:")
    .replace("signed_in_as: delivery", "signed_in_as: customer");
  assert.equal(p.orders(), want, "ORD-2 gets the line after its script, ORD-3 changes one word and keeps login: fresh");
  const now = p.list();
  assert.deepEqual(named(now, "customer").cases.map((c) => c.id), ["ORD-1", "ORD-2", "ORD-3"]);
  assert.deepEqual(named(now, "delivery").cases, []);
  assert.deepEqual(now.files, r.files);
  assert.deepEqual(loadProject(p.root).problems, []);

  // Taking cases out again: they sign in as nobody, and "login" goes with it.
  const back = useSignIn({ root: p.root, name: "customer", drop: ["ORD-2", "ORD-3"], seen: r.files });
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.deepEqual(named(p.list(), "customer").cases.map((c) => c.id), ["ORD-1"]);
  const three = parse(p.orders()).cases.find((c) => c.id === "ORD-3");
  assert.ok(!("signed_in_as" in three) && !("login" in three));
  // Put back as it was: with its fresh login.
  const undo = useSignIn({ root: p.root, name: "delivery", use: ["ORD-3"], fresh: ["ORD-3"], seen: back.files });
  assert.equal(undo.ok, true, JSON.stringify(undo));
  assert.deepEqual(named(p.list(), "delivery").cases.map((c) => [c.id, c.login]), [["ORD-3", "fresh"]]);
  assert.equal(useSignIn({ root: p.root, name: "delivery", drop: ["ORD-3"], seen: undo.files }).ok, true);
  // Now that nobody uses it, delivery can be removed.
  const gone = saveSignIn({ root: p.root, seen: p.list().seen, name: "delivery", was: "delivery", next: null });
  assert.equal(gone.ok, true, JSON.stringify(gone));
  assert.deepEqual(Object.keys(parse(p.config()).sign_ins), ["customer"]);
});

test("a UI case can use a sign-in only when it has a login page case, and never its own", () => {
  const p = project(), l = p.list();
  let r = useSignIn({ root: p.root, name: "customer", use: ["UI-1"], seen: l.files });
  assert.match(r.messages[0], /UI-1 is a UI case, and customer has no login page case/);
  assert.equal(p.orders(), ORDERS);
  const saved = saveSignIn({ root: p.root, seen: l.seen, name: "customer", was: "customer", next: { ...named(l, "customer").edit, ui_case: "LOG-1" } });
  assert.equal(saved.ok, true, JSON.stringify(saved));
  r = useSignIn({ root: p.root, name: "customer", use: ["LOG-1"], seen: l.files });
  assert.match(r.messages[0], /LOG-1 is the login page case of customer/);
  r = useSignIn({ root: p.root, name: "customer", use: ["UI-1", "ORD-2"], seen: l.files });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(named(p.list(), "customer").cases.map((c) => c.id), ["ORD-1", "ORD-2", "UI-1"]);
  assert.deepEqual(loadProject(p.root).problems, []);
});

test("choosing cases is refused as a whole for an unknown case, an unknown sign-in or a changed file", () => {
  const p = project(), l = p.list();
  assert.equal(useSignIn({ root: p.root, name: "customer", use: ["ORD-2", "NOPE-1"], seen: l.files }).reason, "missing");
  assert.equal(useSignIn({ root: p.root, name: "ghost", use: ["ORD-2"], seen: l.files }).reason, "missing");
  assert.equal(useSignIn({ root: p.root, name: "customer", use: ["ORD-2"], seen: {} }).reason, "changed");
  fs.appendFileSync(path.join(p.root, "tests/cases/orders.yaml"), "# someone else\n");
  assert.equal(useSignIn({ root: p.root, name: "customer", use: ["ORD-2"], seen: l.files }).reason, "changed");
  assert.equal(p.orders(), `${ORDERS}# someone else\n`);
});

test("the commands: sign-ins, signin-save and signin-use print one JSON object", () => {
  const p = project(), here = path.dirname(fileURLToPath(import.meta.url));
  const cli = (args, input) => {
    const r = spawnSync(process.execPath, [path.join(here, "tests.mjs"), ...args], { cwd: p.root, input: input === undefined ? "" : JSON.stringify(input), encoding: "utf8" });
    return { code: r.status, json: JSON.parse(r.stdout) };
  };
  const l = cli(["sign-ins"]);
  assert.equal(l.code, 0);
  assert.deepEqual(l.json.sign_ins.map((s) => s.name), ["customer", "delivery"]);
  const saved = cli(["signin-save"], { seen: l.json.seen, name: "admin", next: { send: { "X-Admin": "$ADMIN_KEY" } } });
  assert.equal(saved.json.ok, true, JSON.stringify(saved.json));
  const used = cli(["signin-use"], { name: "admin", use: ["ORD-1", "ORD-2"], seen: l.json.files });
  assert.equal(used.json.ok, true, JSON.stringify(used.json));
  assert.deepEqual(cli(["sign-ins"]).json.sign_ins.find((s) => s.name === "admin").cases.map((c) => c.id), ["ORD-1", "ORD-2"]);
  const refused = cli(["signin-save"], { seen: "x", name: "admin", was: "admin", next: null });
  assert.equal(refused.code, 1);
  assert.equal(refused.json.reason, "changed");
});
