// End to end: two local HTTP servers (UI and API), a project with cases, and the real k6. Skipped with a message when k6 is missing.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { run } from "./run.mjs";

// Every temporary folder of this file goes into one scratch folder, removed when the file is done.
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-scratch-"));
process.env.TMPDIR = SCRATCH;
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
const HERE = path.dirname(fileURLToPath(import.meta.url));
const K6 = process.env.TESTS_K6 ?? "k6";
const k6 = spawnSync(K6, ["version"], { stdio: "ignore" }).status === 0;
const SKIP = k6 ? false : `k6 is not installed (tried "${K6}"); set TESTS_K6 to its path`;
const PASSWORD = "pw-Very-Secret-77", TOKEN = "tok-Very-Secret-88", SECRET_ENV = "TEST_CUSTOMER_PASSWORD";

const hits = { ui: 0, api: 0 };
const orders = [];
let uiServer, apiServer, uiPort, apiPort, tmp, runTmp, savedTmp;

function apiHandler(req, res, body) {
  const send = (code, data) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
  if (req.method === "POST" && req.url === "/auth/login") {
    const j = JSON.parse(body || "{}");
    return j.email === "ana@example.com" && j.password === PASSWORD ? send(200, { token: TOKEN }) : send(401, { error: "bad login" });
  }
  if (req.method === "GET" && req.url === "/products") return send(200, [{ id: "p-100", name: "Tea" }]);
  if (req.method === "POST" && req.url === "/orders") {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, { error: "sign in" });
    const j = JSON.parse(body || "{}");
    if (j.qty > 10) return send(422, { error: "qty" });
    const rec = { id: `o-${orders.length + 1}`, name: j.name, qty: j.qty, product_id: j.product_id };
    orders.push(rec);
    return send(201, rec);
  }
  if (req.method === "POST" && req.url === "/auth/session") {
    res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": "session=sess-cookie-9876; Path=/; HttpOnly" });
    return res.end("{}");
  }
  if (req.method === "GET" && req.url === "/me") {
    return String(req.headers.cookie ?? "").includes("session=sess-cookie-9876") ? send(200, { user: "ana" }) : send(401, { error: "no cookie" });
  }
  if (req.method === "GET" && req.url === "/keyed") {
    return req.headers["x-api-key"] === "key-Secret-4321" ? send(200, { ok: true }) : send(401, { error: "no key" });
  }
  const m = /^\/orders\/([^/]+)$/.exec(req.url);
  if (req.method === "GET" && m) {
    const rec = orders.find((o) => o.id === m[1]);
    return rec ? send(200, rec) : send(404, { error: "none" });
  }
  return send(404, { error: "no route" });
}

function listen(handler) {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => handler(req, res, body));
    });
    s.listen(0, "127.0.0.1", () => resolve({ server: s, port: s.address().port }));
  });
}

/** Writes a project with the local addresses and a production that is marked run: never. */
function project(name, productionUi = "https://shop.example.com", productionApi = "https://api.example.com") {
  const root = path.join(tmp, name);
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("tests/config.yaml", `environments:
  local:
    ui: http://127.0.0.1:${uiPort}
    api: http://127.0.0.1:${apiPort}
    apis:
      payments: http://127.0.0.1:${apiPort}/v2
  production:
    ui: ${productionUi}
    api: ${productionApi}
    run: never
sign_ins:
  customer:
    request: POST /auth/login
    body:
      email: ana@example.com
      password: $${SECRET_ENV}
    take:
      token: body.token
    send:
      Authorization: Bearer {token}
`);
  write("tests/lib/case.js", fs.readFileSync(path.join(HERE, "lib", "case.js"), "utf8"));
  write("tests/api/shop.js", `import http from "k6/http";
import { cases, expect, give, API } from "../lib/case.js";
export { options } from "../lib/case.js";
export default cases({
  "PRD-001": () => {
    const r = http.get(\`\${API}/products\`);
    expect(1, { status: [r.status, 200] });
    give("product_id", r.json()[0].id);
  },
  "ORD-001": ({ me, data }) => {
    const r = http.post(\`\${API}/orders\`, JSON.stringify(data), me);
    expect(1, { status: [r.status, 201], name: [r.json("name"), data.name], qty: [r.json("qty"), data.qty] });
    give("order_id", r.json("id"));
  },
  "ORD-002": ({ me, data }) => {
    const r = http.post(\`\${API}/orders\`, JSON.stringify(data), me);
    expect(1, { status: [r.status, 201] });
  },
  "ORD-004": ({ me, data }) => {
    const r = http.get(\`\${API}/orders/\${data.order_id}\`, me);
    expect(1, { status: [r.status, 200], product: [r.json("product_id"), data.product_id] });
  },
  "ORD-005": ({ me, data }) => {
    const r = http.post(\`\${API}/orders\`, JSON.stringify(data), me);
    expect(1, { status: [r.status, 201] });
  },
  "NOCHK-001": () => {
    http.get(\`\${API}/products\`);
  },
});
`);
  write("tests/api/broken.js", `import { cases } from "../lib/case.js";
throw new Error("cannot start on purpose");
export default cases({ "CRASH-001": () => {} });
`);
  write("tests/cases/shop.yaml", `feature: Shop
cases:
  - id: PRD-001
    title: List products and keep one id
    type: api
    script: tests/api/shop.js
  - id: ORD-001
    title: Create an order
    type: api
    script: tests/api/shop.js
    signed_in_as: customer
    login: saved
    data:
      name: random full_name
      qty: random int 1 5
    needs:
      - case: PRD-001
        take: product_id
        run: once
  - id: ORD-002
    title: Refuse an order over ten items
    type: api
    script: tests/api/shop.js
    signed_in_as: customer
    data:
      name: random full_name
      qty: 99
    needs:
      - case: PRD-001
        take: product_id
  - id: ORD-003
    title: Work on after a refused order
    type: api
    script: tests/api/shop.js
    needs:
      - case: ORD-002
  - id: ORD-004
    title: Read the order back
    type: api
    script: tests/api/shop.js
    signed_in_as: customer
    needs:
      - case: ORD-001
        take: order_id
      - case: PRD-001
        take: product_id
  - id: ORD-005
    title: Order again with a product fetched each time
    type: api
    script: tests/api/shop.js
    signed_in_as: customer
    data:
      name: random full_name
      qty: random int 1 5
    needs:
      - case: PRD-001
        take: product_id
        run: every
  - id: NOCHK-001
    title: A script with no checks
    type: api
    script: tests/api/shop.js
  - id: CRASH-001
    title: A script that crashes when it starts
    type: api
    script: tests/api/broken.js
`);
  return root;
}

const opts = (root, extra = {}) => ({
  root, here: HERE, dataDir: path.join(tmp, "data", path.basename(root)), keychain: path.join(tmp, "no-keychain.sh"), k6: K6, ...extra,
});
/** A project with its own config, cases and script, on the local servers (review round 2 tests). */
function custom(name, config, cases, script) {
  const root = path.join(tmp, name);
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("tests/config.yaml", `environments:
  local:
    ui: http://127.0.0.1:${uiPort}
    api: http://127.0.0.1:${apiPort}
${config}`);
  write("tests/lib/case.js", fs.readFileSync(path.join(HERE, "lib", "case.js"), "utf8"));
  write("tests/api/x.js", script);
  write("tests/cases/x.yaml", cases);
  return root;
}
const byId = (r, id) => r.result.cases.find((c) => c.id === id);
const allText = (r) => JSON.stringify(r.result) + r.lines.join("\n");

before(async () => {
  if (SKIP) return;
  savedTmp = process.env.TMPDIR;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "tests-e2e-")));
  runTmp = path.join(tmp, "run-tmp");
  fs.mkdirSync(runTmp);
  process.env.TMPDIR = runTmp; // the run's private folders go here, so that leftovers can be seen
  fs.writeFileSync(path.join(tmp, "no-keychain.sh"), "#!/bin/sh\nexit 44\n", { mode: 0o755 });
  const ui = await listen((req, res) => { hits.ui++; res.end("<html>ok</html>"); });
  const api = await listen((req, res, body) => { hits.api++; apiHandler(req, res, body); });
  uiServer = ui.server; apiServer = api.server; uiPort = ui.port; apiPort = api.port;
  process.env[SECRET_ENV] = PASSWORD;
});

after(() => {
  if (SKIP) return;
  uiServer?.close(); apiServer?.close();
  delete process.env[SECRET_ENV];
  process.env.TMPDIR = savedTmp;
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a full run: passes, a failed check with expected and actual, blocked, taken values, every, crash, no checks", { skip: SKIP, timeout: 120_000 }, async () => {
  const root = project("shop");
  const before = { ...hits };
  const r = await run(opts(root, { env: "local" }));
  assert.equal(r.code, 1, r.lines.join("\n"));
  assert.equal(byId(r, "PRD-001").status, "passed");
  assert.equal(byId(r, "ORD-001").status, "passed");
  assert.ok(byId(r, "ORD-001").checks.every((c) => c.ok && c.step === 1), "data is compared with the answer");
  assert.equal(byId(r, "ORD-002").status, "failed");
  const bad = byId(r, "ORD-002").checks.find((c) => !c.ok);
  assert.deepEqual([bad.name, bad.expected, bad.actual], ["status", 201, 422]);
  assert.equal(byId(r, "ORD-003").status, "blocked");
  assert.equal(byId(r, "ORD-003").cause, "ORD-002");
  assert.equal(byId(r, "ORD-004").status, "passed", JSON.stringify(byId(r, "ORD-004")));
  assert.equal(byId(r, "ORD-004").data.product_id, "p-100", "the value came from the needed case");
  assert.equal(byId(r, "ORD-005").status, "passed");
  const every = byId(r, "ORD-005").needs.find((n) => n.case === "PRD-001");
  assert.deepEqual([every.run, every.status], ["every", "passed"]);
  assert.equal(byId(r, "NOCHK-001").status, "error");
  assert.match(byId(r, "NOCHK-001").message, /no checks/);
  assert.equal(byId(r, "CRASH-001").status, "error");
  assert.match(byId(r, "CRASH-001").message, /did not finish/);
  assert.deepEqual(r.result.counts, { passed: 4, failed: 1, blocked: 1, error: 2 });
  assert.ok(hits.api > before.api, "requests reached the API");
  assert.ok(r.file && fs.existsSync(r.file), "a result file was written");
  assert.equal(path.dirname(r.file), path.join(tmp, "data", "shop"));
  assert.equal(r.result.environment, "local");
  assert.equal(r.result.addresses.api, `http://127.0.0.1:${apiPort}`);
  assert.ok("commit" in r.result && "uncommitted" in r.result && "duration_ms" in r.result);
  assert.match(r.lines.join("\n"), /Passed 4, failed 1, blocked 1, errors 2/);
});

test("no password or token is in the result, the output, or the temporary folder", { skip: SKIP, timeout: 120_000 }, async () => {
  const root = project("secrets");
  const r = await run(opts(root, { env: "local" }));
  assert.equal(r.code, 1);
  const text = allText(r);
  assert.ok(!text.includes(PASSWORD) && !text.includes(TOKEN), "no secret value in result or output");
  assert.deepEqual(fs.readdirSync(runTmp).filter((f) => f.startsWith("tests-run-")), [], "the private folder is deleted");
  for (const f of fs.readdirSync(path.join(tmp, "data", "secrets"))) {
    assert.ok(!fs.readFileSync(path.join(tmp, "data", "secrets", f), "utf8").includes(PASSWORD));
  }
});

test("the same values again: the same seed gives the same data", { skip: SKIP, timeout: 120_000 }, async () => {
  const root = project("same");
  const first = await run(opts(root, { env: "local", ids: ["ORD-001"] }));
  const again = await run(opts(root, { env: "local", ids: ["ORD-001"], sameValues: path.basename(first.file) }));
  const a = byId(first, "ORD-001"), b = byId(again, "ORD-001");
  assert.equal(a.seed, b.seed);
  assert.deepEqual(a.data, b.data);
  assert.equal(again.result.values_from, path.basename(first.file));
});

test("a case picked with --case brings the cases it needs, in order", { skip: SKIP, timeout: 120_000 }, async () => {
  const root = project("picked");
  const r = await run(opts(root, { env: "local", ids: ["ORD-004"] }));
  assert.equal(r.code, 0, r.lines.join("\n"));
  assert.deepEqual(r.result.cases.map((c) => c.id), ["PRD-001", "ORD-001", "ORD-004"]);
});

test("--failed runs what failed last time, with what it needs", { skip: SKIP, timeout: 120_000 }, async () => {
  const root = project("again");
  await run(opts(root, { env: "local" }));
  const r = await run(opts(root, { env: "local", failed: true }));
  const ids = r.result.cases.map((c) => c.id);
  assert.ok(ids.includes("ORD-002") && ids.includes("ORD-003") && ids.includes("NOCHK-001") && ids.includes("CRASH-001"), ids.join(","));
  assert.ok(!ids.includes("ORD-001") && !ids.includes("ORD-005"), ids.join(","));
});

test("an environment marked run: never is refused before any request", { skip: SKIP }, async () => {
  const root = project("refused");
  const before = { ...hits };
  const r = await run(opts(root, { env: "production" }));
  assert.equal(r.code, 2);
  assert.match(r.lines.join("\n"), /run: never/);
  assert.deepEqual(hits, before, "no request reached a server");
});

test("an environment that shares a host with a run: never one is refused, and nothing is sent", { skip: SKIP }, async () => {
  const root = project("sharedhost", `http://127.0.0.1:${uiPort + 1}`, "https://api.example.com");
  const before = { ...hits };
  const r = await run(opts(root, { env: "local" }));
  assert.equal(r.code, 2);
  assert.match(r.lines.join("\n"), /same host|127\.0\.0\.1/);
  assert.deepEqual(hits, before, "no request reached a server");
});

test("a missing secret stops the run before the first request, naming only the secret", { skip: SKIP }, async () => {
  const root = project("nosecret");
  const saved = process.env[SECRET_ENV];
  delete process.env[SECRET_ENV];
  try {
    const before = { ...hits };
    const r = await run(opts(root, { env: "local" }));
    assert.equal(r.code, 2);
    assert.match(r.lines.join("\n"), new RegExp(`^${SECRET_ENV} is not set\\. Set it in Herdr: Tests, Secrets\\.$`, "m"));
    assert.deepEqual(hits, before, "no request reached a server");
  } finally {
    process.env[SECRET_ENV] = saved;
  }
});

test("the results folder is a parameter, and nothing is written in the project", { skip: SKIP, timeout: 60_000 }, async () => {
  const root = project("nowrite");
  const r = await run(opts(root, { env: "local", ids: ["PRD-001"] }));
  assert.equal(r.code, 0);
  assert.deepEqual(fs.readdirSync(root).sort(), ["tests"]);
});

// ---- Review round 2 (real k6 and the local servers).
const CUSTOMER_SIGN = `sign_ins:
  customer:
    request: POST /auth/login
    body:
      email: ana@example.com
      password: $${SECRET_ENV}
    take:
      token: body.token
    send:
      Authorization: Bearer {token}
`;

test("an expected value that is undefined (a typo in data) is an error that names the check", { skip: SKIP, timeout: 60_000 }, async () => {
  const root = custom("typo", "", "feature: T\ncases:\n  - id: TYPO-1\n    type: api\n    script: tests/api/x.js\n    data:\n      name: Ana\n", `import { cases, expect } from "../lib/case.js";
export { options } from "../lib/case.js";
export default cases({
  "TYPO-1": ({ data }) => {
    expect(1, { name: [data.name, data.nmae] });
  },
});
`);
  const r = await run(opts(root, { env: "local" }));
  const c = byId(r, "TYPO-1");
  assert.equal(c.status, "error", JSON.stringify(c));
  assert.match(c.message, /step 1: name/);
  assert.match(c.message, /undefined/);
});

test("objects are compared without regard to the order of their keys", { skip: SKIP, timeout: 60_000 }, async () => {
  const root = custom("order", "", "feature: O\ncases:\n  - id: ORDER-1\n    type: api\n    script: tests/api/x.js\n", `import { cases, expect } from "../lib/case.js";
export { options } from "../lib/case.js";
export default cases({
  "ORDER-1": () => {
    expect(1, { o: [{ a: 1, b: 2 }, { b: 2, a: 1 }] });
  },
});
`);
  const r = await run(opts(root, { env: "local" }));
  assert.equal(byId(r, "ORDER-1").status, "passed", JSON.stringify(byId(r, "ORDER-1")));
});

test("a sign-in may take a cookie and send it back in a header", { skip: SKIP, timeout: 60_000 }, async () => {
  const root = custom("cookie", `${CUSTOMER_SIGN}  web:
    request: POST /auth/session
    take:
      session: cookie.session
    send:
      Cookie: session={session}
`, "feature: C\ncases:\n  - id: COOK-1\n    type: api\n    script: tests/api/x.js\n    signed_in_as: web\n", `import http from "k6/http";
import { cases, expect, API } from "../lib/case.js";
export { options } from "../lib/case.js";
export default cases({
  "COOK-1": ({ me }) => {
    const r = http.get(\`\${API}/me\`, me);
    expect(1, { status: [r.status, 200] });
  },
});
`);
  const r = await run(opts(root, { env: "local" }));
  assert.equal(byId(r, "COOK-1").status, "passed", JSON.stringify(byId(r, "COOK-1")));
  assert.ok(!allText(r).includes("sess-cookie-9876"), "the cookie value is hidden");
});

test("a sign-in with no request, only headers with a secret, signs a case in", { skip: SKIP, timeout: 60_000 }, async () => {
  process.env.TEST_DELIVERY_KEY = "key-Secret-4321";
  try {
    const root = custom("keyed", `${CUSTOMER_SIGN}  key:
    send:
      X-Api-Key: $TEST_DELIVERY_KEY
`, "feature: K\ncases:\n  - id: KEY-1\n    type: api\n    script: tests/api/x.js\n    signed_in_as: key\n", `import http from "k6/http";
import { cases, expect, API } from "../lib/case.js";
export { options } from "../lib/case.js";
export default cases({
  "KEY-1": ({ me }) => {
    const r = http.get(\`\${API}/keyed\`, me);
    expect(1, { status: [r.status, 200] });
  },
});
`);
    const r = await run(opts(root, { env: "local" }));
    assert.equal(byId(r, "KEY-1").status, "passed", JSON.stringify(byId(r, "KEY-1")));
    assert.ok(!allText(r).includes("key-Secret-4321"));
  } finally {
    delete process.env.TEST_DELIVERY_KEY;
  }
});

test("rows: one request per row with its values; the row that fails is named", { skip: SKIP, timeout: 60_000 }, async () => {
  const root = custom("rows", CUSTOMER_SIGN.replace("sign_ins:", "sign_ins:") , "feature: R\ncases:\n  - id: ROW-1\n    type: api\n    script: tests/api/x.js\n    signed_in_as: customer\n    data:\n      name: random full_name\n    rows:\n      - qty: 1\n      - qty: 99\n", `import http from "k6/http";
import { cases, expect, API } from "../lib/case.js";
export { options } from "../lib/case.js";
export default cases({
  "ROW-1": ({ me, data }) => {
    const r = http.post(\`\${API}/orders\`, JSON.stringify(data), me);
    expect(1, { status: [r.status, 201] });
  },
});
`);
  const r = await run(opts(root, { env: "local" }));
  const c = byId(r, "ROW-1");
  assert.equal(c.status, "failed", JSON.stringify(c));
  assert.deepEqual(c.rows.map((x) => [x.row, x.status, x.data.qty]), [[1, "passed", 1], [2, "failed", 99]]);
  const bad = c.rows[1].checks.find((x) => !x.ok);
  assert.deepEqual([bad.expected, bad.actual], [201, 422]);
});
