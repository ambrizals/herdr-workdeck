import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONFIG, findCycles, isAddress, loadProject, merge } from "./config.mjs";

/** A project folder with the given files (path -> text). */
// Every temporary folder of this file goes into one scratch folder, removed when the file is done.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
function project(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-proj-")));
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}
const LIB = { "tests/lib/case.js": "export {};\n" };
const CONFIG_OK = `environments:
  local:
    ui: http://localhost:3000
    api: http://localhost:8080
    apis:
      payments: http://localhost:8090/v2
  production:
    ui: https://shop.example.com
    api: https://api.example.com
    run: never
sign_ins:
  customer:
    request: POST /auth/login
    body:
      email: ana@example.com
      password: $CUSTOMER_PASSWORD
    take:
      token: body.token
    send:
      Authorization: Bearer {token}
    ui_case: LOG-001
`;
const ORDERS = `feature: Orders
cases:
  - id: ORD-001
    title: Create an order
    type: api
    script: tests/api/orders.js
    signed_in_as: customer
    login: saved
    data:
      name: random full_name
      qty: random int 1 5
    needs:
      - case: PRD-001
        take: product_id
        run: once
    steps:
      - do: POST /orders with {name}
        expect:
          - status equals 201
  - id: LOG-001
    title: Log in
    type: ui
  - id: PRD-001
    type: api
    script: tests/api/orders.js
`;
const bad = (r, file, words) => r.problems.some((p) => p.file === file && (words === undefined || words.test(p.message)));

test("a good project loads with no problems", () => {
  const root = project({ [CONFIG]: CONFIG_OK, "tests/cases/orders.yaml": ORDERS, "tests/api/orders.js": "", ...LIB, "tests/cases/x.txt": "ignored" });
  const r = loadProject(root);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.cases.map((c) => c.id), ["ORD-001", "LOG-001", "PRD-001"]);
  assert.equal(r.cases[0].feature, "Orders");
  assert.equal(r.cases[0].login, "saved");
  assert.equal(r.cases[1].login, "saved");
  assert.deepEqual(r.cases[0].needs, [{ case: "PRD-001", take: "product_id", run: "once" }]);
  assert.equal(r.config.environments.production.run, "never");
  assert.equal(r.config.sign_ins.customer.ui_case, "LOG-001");
  assert.deepEqual(r.secrets, ["CUSTOMER_PASSWORD"]);
});

test("the local file overrides the shared one on this computer, key by key", () => {
  const root = project({
    [CONFIG]: CONFIG_OK,
    "tests/config.local.yaml": "environments:\n  local:\n    ui: http://localhost:4000\n",
    "tests/cases/orders.yaml": ORDERS,
    "tests/api/orders.js": "", ...LIB,
  });
  const r = loadProject(root);
  assert.equal(r.config.environments.local.ui, "http://localhost:4000");
  assert.equal(r.config.environments.local.api, "http://localhost:8080");
  assert.equal(r.config.environments.local.apis.payments, "http://localhost:8090/v2");
});

test("every problem is listed at once, each with its file", () => {
  const root = project({
    [CONFIG]: CONFIG_OK,
    "tests/cases/orders.yaml": `feature: Orders
cases:
  - id: ORD-001
    type: api
    script: tests/api/orders.js
    signed_in_as: nobody
    login: sometimes
  - id: ORD-005
    type: api
    script: tests/api/orders.js
    needs:
      - case: MISSING-9
  - id: ORD-002
    type: soap
    script: tests/api/x.js
  - id: ORD-003
    type: api
    script: tests/api/gone.js
    data:
      n: random int 9 1
    needs:
      - case: ORD-004
  - id: ORD-004
    type: api
    script: tests/api/orders.js
    needs:
      - case: ORD-003
`,
    "tests/cases/other.yaml": `feature: Other
cases:
  - id: ORD-001
    type: ui
  - id: "bad id!"
    type: ui
`,
    "tests/api/orders.js": "",
  });
  const r = loadProject(root);
  assert.ok(bad(r, "tests/cases/orders.yaml", /signed_in_as nobody is not a sign-in/), "unknown sign-in");
  assert.ok(bad(r, "tests/cases/orders.yaml", /login must be "saved" or "fresh"/), "bad login");
  assert.ok(bad(r, "tests/cases/orders.yaml", /case ORD-005 needs MISSING-9, which is not in the cases/), "unknown needed case");
  assert.ok(bad(r, "tests/cases/orders.yaml", /type must be "api"/), "bad type");
  assert.ok(bad(r, "tests/cases/orders.yaml", /data n: random int needs|minimum is more than/), "bad data");
  assert.ok(bad(r, "tests/cases/orders.yaml", /script tests\/api\/gone.js does not exist/), "missing script");
  assert.ok(bad(r, "tests/cases/other.yaml", /case ORD-001 is also in tests\/cases\/orders.yaml/), "duplicate id");
  assert.ok(bad(r, "tests/cases/other.yaml", /id is required/), "bad id");
  assert.ok(r.problems.some((p) => /these cases need each other in a circle: ORD-003 -> ORD-004 -> ORD-003/.test(p.message)), "circle named");
  assert.ok(r.problems.length >= 9, `problems: ${r.problems.length}`);
  assert.ok(bad(r, "tests/lib/case.js", /missing: run node tests.mjs init/), "lib missing");
});

test("a YAML mistake names its file and line, and the other files are still read", () => {
  const root = project({
    [CONFIG]: CONFIG_OK,
    "tests/cases/broken.yaml": "feature: Broken\ncases:\n  - id: B-1\n    type: ui\n    title: &anchor Bad\n",
    "tests/cases/orders.yaml": ORDERS,
    "tests/api/orders.js": "", ...LIB,
  });
  const r = loadProject(root);
  assert.ok(bad(r, "tests/cases/broken.yaml", /^line 5: anchors/), JSON.stringify(r.problems));
  assert.equal(r.cases.length, 3);
});

test("a ui case with a script, an api case with a bad script path, and a sign-in without ui_case", () => {
  const root = project({
    [CONFIG]: CONFIG_OK.replace("    ui_case: LOG-001\n", ""),
    "tests/cases/a.yaml": `feature: A
cases:
  - id: UI-1
    type: ui
    script: tests/x.js
    signed_in_as: customer
  - id: API-1
    type: api
    script: ../outside.js
    signed_in_as: customer
`,
    ...LIB,
  });
  const r = loadProject(root);
  assert.ok(bad(r, "tests/cases/a.yaml", /a ui case has no script/));
  assert.ok(bad(r, "tests/cases/a.yaml", /script must be a path inside the project/));
  assert.ok(bad(r, "tests/cases/a.yaml", /UI-1: sign-in customer has no ui_case/));
});

test("config and sign-in shape problems", () => {
  const root = project({
    [CONFIG]: `environments:
  local:
    uii: http://localhost:3000
    api: localhost:8080
    run: sometimes
    apis:
      pay: ftp://x
sign_ins:
  customer:
    request: fetch /login
    take:
      token: nothing
    send:
      Authorization: Bearer {missing}
  other:
    request: POST /x
    ui_case: NOPE
    colour: blue
top: 1
`,
    "tests/cases/a.yaml": "feature: A\ncases:\n  - id: A-0\n    type: ui\n",
    ...LIB,
  });
  const r = loadProject(root);
  for (const re of [/unknown setting "uii"/, /api must be an http or https address/, /run must be "never" or "always"/, /apis.pay must be/,
    /request must be a method and a path/, /take token must start with body., header. or cookie./, /send Authorization uses \{missing\}/,
    /ui_case NOPE is not in the cases/, /unknown setting "colour"/, /unknown top-level setting "top"/]) {
    assert.ok(r.problems.some((p) => p.file === CONFIG && re.test(p.message)), `expected ${re}: ${JSON.stringify(r.problems.map((p) => p.message))}`);
  }
});

test("missing files and folders are reported, a file that is not a map too", () => {
  const empty = project({});
  const r = loadProject(empty);
  assert.ok(bad(r, CONFIG, /file not found/));
  assert.ok(bad(r, "tests/cases", /folder not found/));
  const list = project({ [CONFIG]: "- a\n- b\n", "tests/cases/x.yaml": "- 1\n" });
  const l = loadProject(list);
  assert.ok(bad(l, CONFIG, /must be a map/) || bad(l, CONFIG, /environments/));
  assert.ok(bad(l, "tests/cases/x.yaml", /top of this file must be a map/));
});

test("a case that needs another case's take name used as data is refused; unknown keys are refused", () => {
  const root = project({
    [CONFIG]: CONFIG_OK,
    "tests/cases/a.yaml": `feature: A
cases:
  - id: A-1
    type: ui
    data:
      product_id: 5
    needs:
      - case: A-2
        take: product_id
        run: sometimes
  - id: A-2
    type: ui
    colour: red
`,
    ...LIB,
  });
  const r = loadProject(root);
  assert.ok(bad(r, "tests/cases/a.yaml", /take product_id is also a data name/));
  assert.ok(bad(r, "tests/cases/a.yaml", /run must be "once" or "every"/));
  assert.ok(bad(r, "tests/cases/a.yaml", /unknown setting "colour"/));
});

test("a feature name is required", () => {
  const root = project({ [CONFIG]: CONFIG_OK, "tests/cases/a.yaml": "cases:\n  - id: A-0\n    type: ui\n", ...LIB });
  assert.ok(bad(loadProject(root), "tests/cases/a.yaml", /feature: a name is required/));
});

test("findCycles names each circle once, including a case that needs itself", () => {
  const c = (id, ...needs) => ({ id, needs: needs.map((n) => ({ case: n })) });
  assert.deepEqual(findCycles([c("A", "B"), c("B", "C"), c("C", "A"), c("D", "A")]).map((r) => r.join(" -> ")), ["A -> B -> C -> A"]);
  assert.deepEqual(findCycles([c("X", "X")]).map((r) => r.join(" -> ")), ["X -> X"]);
  assert.deepEqual(findCycles([c("A", "B"), c("B")]), []);
  assert.equal(findCycles([c("A", "B"), c("B", "A"), c("C", "A", "B")]).length, 1);
});

test("merge replaces lists and text, merges maps; isAddress accepts only http and https", () => {
  assert.deepEqual(merge({ a: { b: 1, c: [1, 2] } }, { a: { c: [3] } }), { a: { b: 1, c: [3] } });
  assert.equal(merge({ a: 1 }, { a: 2 }).a, 2);
  assert.equal(isAddress("http://localhost:3000"), true);
  assert.equal(isAddress("https://shop.example.com"), true);
  assert.equal(isAddress("ftp://x"), false);
  assert.equal(isAddress("localhost:8080"), false);
  assert.equal(isAddress("not a url"), false);
  assert.equal(isAddress(42), false);
});

// ---- Review round 2: circles through sign-ins, the local file, cookies, sign-ins without a request, rows.
const LOGIN_CASES = (extra) => `feature: L\ncases:\n${extra}`;

test("a ui case signed in with a sign-in whose ui_case is itself is a circle", () => {
  const root = project({ [CONFIG]: CONFIG_OK, "tests/cases/l.yaml": LOGIN_CASES("  - id: LOG-001\n    type: ui\n    signed_in_as: customer\n"), ...LIB });
  const r = loadProject(root);
  assert.ok(r.problems.some((p) => /circle: LOG-001 -> LOG-001/.test(p.message)), JSON.stringify(r.problems));
});

test("a ui case that needs a ui case signed in with the sign-in whose ui_case is the first is a circle", () => {
  const root = project({
    [CONFIG]: CONFIG_OK,
    "tests/cases/l.yaml": LOGIN_CASES("  - id: LOG-001\n    type: ui\n    needs:\n      - case: LOG-002\n  - id: LOG-002\n    type: ui\n    signed_in_as: customer\n"),
    ...LIB,
  });
  const r = loadProject(root);
  assert.ok(r.problems.some((p) => /circle: LOG-001 -> LOG-002 -> LOG-001/.test(p.message)), JSON.stringify(r.problems));
});

test("two sign-ins whose ui cases are signed in with each other are a circle", () => {
  const root = project({
    [CONFIG]: `sign_ins:
  alpha:
    request: POST /a
    ui_case: LOGA
  beta:
    request: POST /b
    ui_case: LOGB
`,
    "tests/cases/l.yaml": LOGIN_CASES("  - id: LOGA\n    type: ui\n    signed_in_as: beta\n  - id: LOGB\n    type: ui\n    signed_in_as: alpha\n"),
    ...LIB,
  });
  const r = loadProject(root);
  assert.ok(r.problems.some((p) => /circle: LOG[AB] -> LOG[AB] -> LOG[AB]/.test(p.message)), JSON.stringify(r.problems));
});

test("config.local.yaml may not change an environment marked run: never in config.yaml", () => {
  const root = project({ [CONFIG]: CONFIG_OK, "tests/config.local.yaml": "environments:\n  production:\n    api: http://localhost:9\n    run: always\n", "tests/cases/orders.yaml": ORDERS, "tests/api/orders.js": "", ...LIB });
  const r = loadProject(root);
  assert.ok(bad(r, "tests/config.local.yaml", /production is marked run: never in tests\/config\.yaml; config\.local\.yaml may not change it/), JSON.stringify(r.problems));
});

test("config.local.yaml may add an environment, and change one that is not run: never", () => {
  const root = project({
    [CONFIG]: CONFIG_OK,
    "tests/config.local.yaml": "environments:\n  mine:\n    api: http://localhost:7000\n  local:\n    api: http://localhost:7001\n",
    "tests/cases/orders.yaml": ORDERS, "tests/api/orders.js": "", ...LIB,
  });
  assert.deepEqual(loadProject(root).problems, []);
});

test("a sign-in may take a cookie with cookie.name, and send it; it may have no request when it only sends headers", () => {
  const root = project({
    [CONFIG]: `environments:
  local:
    api: http://localhost:8080
sign_ins:
  web:
    request: POST /auth/session
    take:
      session: cookie.session
    send:
      Cookie: session={session}
  key:
    send:
      X-Api-Key: $DELIVERY_KEY
`,
    "tests/cases/a.yaml": "feature: A\ncases:\n  - id: A-1\n    type: api\n    script: tests/api/x.js\n    signed_in_as: key\n",
    "tests/api/x.js": "",
    ...LIB,
  });
  const r = loadProject(root);
  assert.deepEqual(r.problems, [], JSON.stringify(r.problems));
  assert.deepEqual(r.secrets, ["DELIVERY_KEY"]);
});

test("a sign-in needs at least one of request, send or ui_case; a cookie take must name a cookie", () => {
  const root = project({
    [CONFIG]: `environments:
  local:
    api: http://localhost:8080
sign_ins:
  empty:
    take:
      token: body.token
  badcookie:
    request: POST /x
    take:
      session: cookie
`,
    "tests/cases/a.yaml": "feature: A\ncases:\n  - id: A-1\n    type: ui\n",
    ...LIB,
  });
  const r = loadProject(root);
  assert.ok(r.problems.some((p) => /sign-in empty: needs at least one of request, send or ui_case/.test(p.message)), JSON.stringify(r.problems));
  assert.ok(r.problems.some((p) => /take session must start with body\., header\. or cookie\./.test(p.message)), JSON.stringify(r.problems));
});

test("a case may run once per row; rows must be a list of maps", () => {
  const good = project({ [CONFIG]: CONFIG_OK.replace("    ui_case: LOG-001\n", ""), "tests/cases/r.yaml": "feature: R\ncases:\n  - id: R-1\n    type: ui\n    data:\n      email: random email\n    rows:\n      - qty: 1\n      - qty: 2\n", ...LIB });
  assert.deepEqual(loadProject(good).problems, []);
  assert.deepEqual(loadProject(good).cases[0].rows, [{ qty: 1 }, { qty: 2 }]);
  const bad1 = project({ [CONFIG]: CONFIG_OK.replace("    ui_case: LOG-001\n", ""), "tests/cases/r.yaml": "feature: R\ncases:\n  - id: R-1\n    type: ui\n    rows: nope\n", ...LIB });
  assert.ok(bad(loadProject(bad1), "tests/cases/r.yaml", /rows must be a list of maps/));
  const bad2 = project({ [CONFIG]: CONFIG_OK.replace("    ui_case: LOG-001\n", ""), "tests/cases/r.yaml": "feature: R\ncases:\n  - id: R-1\n    type: ui\n    rows:\n      - 5\n", ...LIB });
  assert.ok(bad(loadProject(bad2), "tests/cases/r.yaml", /rows must be a list of maps/));
});

test("a case with rows cannot be needed by another case with take", () => {
  const root = project({
    [CONFIG]: CONFIG_OK,
    "tests/cases/r.yaml": "feature: R\ncases:\n  - id: R-1\n    type: api\n    script: tests/api/x.js\n    rows:\n      - qty: 1\n  - id: R-2\n    type: api\n    script: tests/api/x.js\n    needs:\n      - case: R-1\n        take: product_id\n",
    "tests/api/x.js": "", ...LIB,
  });
  assert.ok(bad(loadProject(root), "tests/cases/r.yaml", /case R-2 takes product_id from R-1, which has rows; a case with rows cannot give values/));
});
