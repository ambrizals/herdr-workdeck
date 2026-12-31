import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as C from "./checks.js";

const mac = { mac: true, brew: "/opt/homebrew/bin/brew", home: "/Users/ana", mods: "/Users/ana/.config/herdr-app/mods", anyAgent: true };
const s = (id, facts, env = mac) => C.stateOf(id, facts, env);

test("versions as the programs print them", () => {
  for (const [text, want] of [["git version 2.54.0 (Apple Git-157)", "2.54.0"], ["v24.14.1", "24.14.1"], ["2.1.358 (Claude Code)", "2.1.358"], ["psql (PostgreSQL) 16.15 (Homebrew)", "16.15"], ["Client Version: v1.37.2", "1.37.2"], ["Docker version 29.10.2, build abc123", "29.10.2"], ["gh version 2.108.0 (2026-12-16)", "2.108.0"], ["", null], ["no number 7", null]]) assert.equal(C.versionIn(text), want);
});
test("comparing", () => {
  assert.equal(C.compare("22.13", "22.13.0"), 0);
  assert.equal(C.compare("22.9.1", "22.13"), -1);
  assert.equal(C.compare("0.1.9", "0.1.21"), -1);
  assert.equal(C.compare("24.0.0", "22.13"), 1);
});
test("Node.js: too old, new enough, missing, and where it is from", () => {
  const old = s("node", { path: "/Users/ana/.nvm/versions/node/v20.1.0/bin/node", version: "v20.1.0" });
  assert.equal(old.state, "old"); assert.match(old.fix.command, /^nvm install/);
  assert.equal(s("node", { path: "/Users/ana/.nvm/versions/node/v24.14.1/bin/node", version: "v24.14.1" }).label, "24.14.1, from nvm");
  assert.equal(s("node", {}).state, "missing");
});
test("Herdr", () => {
  assert.equal(C.stateOf("herdr", null, { version: "0.1.20" }).state, "old");
  assert.equal(C.stateOf("herdr", null, { version: "0.1.21" }).state, "ready");
});
test("a missing optional part is only a problem with signs of use", () => {
  assert.equal(s("kubectl", {}).state, "off");
  assert.equal(s("kubectl", { used: "1" }).state, "missing");
  assert.equal(s("kubectl", {}, { ...mac, wanted: { kubectl: 1 } }).state, "missing");
});
test("commands only where they are known", () => {
  assert.equal(s("kubectl", {}).fix.command, "brew install kubectl");
  for (const env of [{ mac: true }, { mac: false, brew: "/home/linuxbrew/.linuxbrew/bin/brew" }]) { const r = s("kubectl", { used: "1" }, env); assert.equal(r.fix, undefined); assert.match(r.page, /^https:/); }
});
test("agents: one is enough, none counts once", () => {
  assert.equal(s("opencode", { "claude.path": "x" }).state, "off");
  const none = ["claude", "kilo", "opencode"].map((id) => ({ id, ...s(id, {}, { ...mac, anyAgent: false }) }));
  assert.equal(C.countsOf(none).missing, 1);
  assert.deepEqual(C.troubles(none).map((x) => x.id), ["agent"]);
});
test("Kilo's plugin", () => {
  const r = s("kilo", { "kilo.path": "/x/kilo", "kilo.version": "7.8.27" });
  assert.equal(r.state, "step"); assert.match(r.fix.command, /cp ~\/\.config\/herdr-app\/mods\/workdeck-setup-check\/kilo\/herdr-status\.js ~\//);
  assert.equal(s("kilo", { "kilo.path": "/x/kilo", "kilo.version": "7.8.27", "kilo.plugin": "1" }).label, "7.8.27");
});
test("gh: signed in, not, and not sure", () => {
  assert.equal(s("gh", { path: "/x", version: "gh version 2.108.0", auth: "yes" }).state, "ready");
  assert.equal(s("gh", { path: "/x", auth: "no" }).label, "Not signed in");
  const r = s("gh", { path: "/x", auth: "unsure" }); assert.equal(r.quiet, true); assert.equal(r.label, "Not confirmed");
});
test("Docker that isn't running, by the app that runs it", () => {
  assert.equal(s("docker", { path: "/x", context: "orbstack", "app.OrbStack": "1", "app.Docker": "1" }).fix.command, "open -a OrbStack");
  assert.equal(s("docker", { path: "/x", context: "desktop-linux", "app.Docker": "1" }).fix.command, "open -a Docker");
  assert.equal(s("docker", { path: "/x", server: "29.10.2" }).state, "ready");
  assert.equal(C.troubles([{ id: "docker", ...s("docker", { path: "/x" }) }]).length, 0);
});
test("no answer isn't missing", () => assert.equal(s("kubectl", { failed: "1", used: "1" }).label, "No answer"));
test("banner: first time everything, later only a needed part that broke", () => {
  const rows = [{ id: "git", ...s("git", {}) }, { id: "kilo", ...s("kilo", { "kilo.path": "x" }) }, { id: "gh", ...s("gh", { path: "x", auth: "no" }) }, { id: "kubectl", ...s("kubectl", { used: "1" }) }];
  const list = C.troubles(rows);
  assert.deepEqual(C.bannerFor(list, { first: true }), { title: "2 parts need a step, 2 are missing", body: "Git, Kilo status, GitHub sign-in, kubectl. Everything else is ready." });
  assert.deepEqual(C.bannerFor(list, { seen: [] }), { title: "1 part is missing", body: "Git." });
  assert.equal(C.bannerFor(list, { seen: ["git"] }), null);
  assert.equal(C.bannerFor(list.slice(1), {}), null);
  assert.equal(C.bannerFor([], { first: true }), null);
  assert.deepEqual(C.stillSeen(list), ["git"]);
});
test("the report names nobody", () => {
  const rows = [{ id: "git", state: "ready", label: "2.54.0 /Users/ana/bin ana@example.com by Ana" }, { id: "kubectl", ...s("kubectl", {}) }, { id: "draw", state: "hidden" }];
  const text = C.report(rows, { when: "2026-12-30 10:00", platform: "macOS", version: "0.1.21", home: "/Users/ana", user: "ana" });
  assert.doesNotMatch(text, /ana\b|\/Users|@example/i); assert.match(text, /Ready +Git/); assert.match(text, /Not used +kubectl\n/); assert.doesNotMatch(text, /Excalidraw/);
  assert.equal(C.clean("/home/bo/x and /Users/zed/y"), "~/x and ~/y");
});
test("paths in commands", () => {
  assert.equal(C.tilde("/Users/ana/a b/c", "/Users/ana"), "~/'a b/c'");
  assert.equal(C.tilde("/opt/x", "/Users/ana"), "/opt/x");
});
test("a part someone doesn't use isn't a problem", () => {
  const r = s("gh", { path: "/x", auth: "no" });
  assert.equal(C.withChoice(r, false).state, "off"); assert.equal(C.withChoice(r, true).state, "step"); assert.equal(C.withChoice({ state: "ready" }, false).state, "ready");
});
test("results", () => {
  assert.equal(C.resultOf("kubectl", s("kubectl", { path: "/x", version: "Client Version: v1.37.2" })).body, "Found version 1.37.2. The Kubernetes tab works now.");
  assert.equal(C.resultOf("kubectl", s("kubectl", {})).title, "Still can't find kubectl");
  assert.match(C.resultOf("kubectl", s("kubectl", {}), { code: 1 }).title, /code 1/);
});

// check.sh itself, with a made-up computer.
test("parts that are off, and the programs only they need", () => {
  assert.deepEqual(C.switched([], "kube"), ["kube"]); assert.deepEqual(C.switched(["kube", "db"], "kube"), ["db"]); assert.deepEqual(C.switched([], "asks"), []);
  assert.equal(C.unneeded("gh", ["prs"]), false); assert.equal(C.unneeded("gh", ["prs", "issues"]), true);
  assert.equal(C.unneeded("node", C.MODULES.map((m) => m.id)), false); assert.equal(C.unneeded("kubectl", []), false);
  assert.deepEqual(C.switched([], "tests"), ["tests"]);
  for (const m of C.MODULES) for (const id of m.uses) assert.ok(C.part(id), id);
});
test("check.sh finds programs in a made-up computer", () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "setup-")), root = path.join(top, "root"), mods = path.join(top, "mods"), here = path.dirname(new URL(import.meta.url).pathname);
  const put = (f, body) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body, { mode: 0o755 }); };
  try {
    put(path.join(mods, "workdeck-setup-check/check.sh"), fs.readFileSync(path.join(here, "check.sh")));
    put(path.join(top, "data/workdeck-setup-check/test-root"), root);
    fs.mkdirSync(path.join(root, "home"), { recursive: true });
    const ask = (what, ...more) => C.parseFacts(execFileSync("/bin/sh", [path.join(mods, "workdeck-setup-check/check.sh"), what, "full", ...more], { encoding: "utf8" }));
    // Some computers, such as GitHub's, have a kubectl beside the system's own programs, where check.sh looks too.
    if (!["/usr/bin", "/bin", "/usr/sbin", "/sbin"].some((d) => fs.existsSync(`${d}/kubectl`))) assert.deepEqual(ask("kubectl"), {});
    put(path.join(root, "opt/homebrew/bin/kubectl"), "#!/bin/sh\necho Client Version: v1.2.3\n");
    assert.equal(ask("kubectl").version, "Client Version: v1.2.3");
    put(path.join(root, "bin/gh"), "#!/bin/sh\n[ \"$1\" = --version ] && { echo gh version 2.1.0; exit; }\necho SECRET-TOKEN; echo SECRET >&2; exit 1\n");
    const gh = ask("gh"); assert.equal(gh.auth, "no"); assert.doesNotMatch(JSON.stringify(gh), /SECRET/);
    put(path.join(root, "bin/kilo"), "#!/bin/sh\necho 7.0.1\n");
    const agents = ask("agents"); assert.equal(agents["kilo.version"], "7.0.1"); assert.equal(agents["claude.path"], undefined); assert.equal(agents["kilo.plugin"], undefined);
    put(path.join(root, "bin/docker"), "#!/bin/sh\ncase \"$*\" in --version) echo Docker version 9.8.7;; 'context show') echo colima;; *) exit 1;; esac\n");
    const docker = ask("docker"); assert.equal(docker.context, "colima"); assert.equal(docker.server, undefined);
    assert.equal(ask("draw").hide, "1");
    put(path.join(mods, "workdeck-draw/mod.json"), "{}"); assert.equal(ask("draw").ready, undefined);
    put(path.join(top, "data/workdeck-draw/versions/1/ready.json"), "{}"); assert.equal(ask("draw").ready, "1");
  } finally { fs.rmSync(top, { recursive: true }); }
});

test("k6: not a problem until a space has API cases; how it is installed and what works after", () => {
  const unused = s("k6", {});
  assert.deepEqual([unused.state, unused.label, unused.action], ["off", "Not used", "Set up"]);
  assert.doesNotMatch(unused.why, /wasn't found/);
  const needed = s("k6", { used: "1" });
  assert.deepEqual([needed.state, needed.label, needed.action], ["missing", "Not found", "Install"]);
  assert.equal(needed.fix.command, "brew install k6");
  const there = s("k6", { path: "/opt/homebrew/bin/k6", version: "k6 v2.2.0 (go1.25)" });
  assert.equal(there.state, "ready");
  assert.equal(C.resultOf("k6", there).body, "Found version 2.2.0. API cases in Tests run now.");
  assert.deepEqual(C.MODULES.find((m) => m.id === "tests").uses, ["k6"]);
});
test("check.sh: k6 where an app from the Dock wouldn't look, and used only for API cases", () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "setup-k6-")), root = path.join(top, "root"), mods = path.join(top, "mods"), here = path.dirname(fileURLToPath(import.meta.url));
  const put = (f, body) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body, { mode: 0o755 }); };
  try {
    put(path.join(mods, "workdeck-setup-check/check.sh"), fs.readFileSync(path.join(here, "check.sh")));
    put(path.join(top, "data/workdeck-setup-check/test-root"), root);
    fs.mkdirSync(path.join(root, "home"), { recursive: true });
    const ask = (...folders) => C.parseFacts(execFileSync("/bin/sh", [path.join(mods, "workdeck-setup-check/check.sh"), "k6", "full", ...folders], { encoding: "utf8" }));
    const api = path.join(top, "api shop"), ui = path.join(top, "ui shop");
    for (const [dir, type] of [[api, "api"], [ui, "ui"]]) { put(path.join(dir, "tests/config.yaml"), "environments: {}\n"); put(path.join(dir, "tests/cases/a.yaml"), `cases:\n  - id: A\n    type: ${type}\n`); }
    assert.equal(ask(ui).used, undefined);
    assert.equal(ask(ui, api).used, "1");
    for (const at of ["opt/homebrew/bin/k6", "home/go/bin/k6", "home/.local/bin/k6"]) {
      put(path.join(root, at), "#!/bin/sh\necho k6 v2.2.0\n");
      assert.equal(ask().path, path.join(root, at));
      assert.equal(ask().version, "k6 v2.2.0");
      fs.rmSync(path.join(root, at));
    }
  } finally { fs.rmSync(top, { recursive: true }); }
});
