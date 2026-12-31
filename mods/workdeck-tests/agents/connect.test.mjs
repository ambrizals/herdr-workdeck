import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { allowE2e, strict, taskRules, frontmatter, effectFor } from "./connect.mjs";
import { NAMES } from "./build.mjs";

const HERE = import.meta.dirname;
const DIRS = { claude: ".claude/agents", opencode: ".config/opencode/agents", kilo: ".config/kilo/agents" };
const made = (app, name) => fs.readFileSync(path.join(HERE, app, `${name}.md`), "utf8");

const temp = [];
process.on("exit", () => temp.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); temp.push(d); return d; };
/** A made-up home. Its name has a space on purpose. */
function setup(source = HERE) {
  const home = tmp("connect test ");
  const at = (f) => path.join(home, f);
  const put = (f, text) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); };
  const get = (f) => fs.readFileSync(at(f), "utf8");
  const go = (...args) => {
    const env = { ...process.env, CONNECT_HOME: home };
    const r = spawnSync(process.execPath, [path.join(source, "connect.mjs"), ...args], { env, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  /** Every file and folder of the home, but the backups. */
  const snapshot = () => {
    const all = fs.readdirSync(home, { recursive: true }).map(String).sort();
    // Backups stay after --undo, and so do the folders that hold them.
    const kept = all.some((f) => f.includes("agents-bak"));
    const ours = (f) => f.startsWith(path.join(".config", "herdr-app")) || (f === ".config" && all.filter((x) => x.startsWith(f + path.sep)).every((x) => x.startsWith(path.join(f, "herdr-app"))));
    return Object.fromEntries(all.filter((f) => !(kept && ours(f))).map((f) => [f, fs.statSync(at(f)).isFile() ? get(f) : "folder"]));
  };
  const backups = () => { const d = at(".config/herdr-app/data/workdeck-tests/agents-bak".replace("workdeck-tests", path.basename(path.dirname(source)))); return fs.existsSync(d) ? fs.readdirSync(d, { recursive: true }).map(String).filter((f) => f.endsWith(".md")).map((f) => fs.readFileSync(path.join(d, f), "utf8")) : []; };
  return { home, at, put, get, go, snapshot, backups };
}

test("installs into a new home, twice the same, and undo leaves nothing", () => {
  const h = setup(), before = h.snapshot();
  assert.equal(h.go("claude", "opencode", "kilo").code, 0);
  for (const [app, dir] of Object.entries(DIRS)) for (const n of NAMES) assert.equal(h.get(`${dir}/${n}.md`), made(app, n));
  const once = h.snapshot();
  assert.match(h.go("claude", "opencode", "kilo").out, /up to date/);
  assert.deepEqual(h.snapshot(), once);
  assert.equal(h.go("claude", "opencode", "kilo", "--undo").code, 0);
  assert.deepEqual(h.snapshot(), before);
});

test("an agent of your own with the same name is kept, and nothing is installed for that tool", () => {
  const own = "---\ndescription: mine\n---\nMine\n", damaged = "---\ndescription: mine\nMine\n";
  const h = setup();
  h.put(`${DIRS.opencode}/e2e.md`, own);
  h.put(`${DIRS.kilo}/e2e-writer.md`, damaged);
  h.put(`${DIRS.claude}/team/anything.md`, "---\nname: e2e-scope\ndescription: mine\n---\n");
  const before = h.snapshot(), r = h.go("claude", "opencode", "kilo");
  assert.equal(r.code, 1);
  assert.equal(r.out.match(/kept your own/g).length, 3);
  assert.deepEqual(h.snapshot(), before);
  h.go("claude", "opencode", "kilo", "--undo");
  assert.deepEqual(h.snapshot(), before);
});

test("an agent of the same name in a settings file is found too", () => {
  const h = setup();
  h.put(".config/opencode/opencode.jsonc", '{\n  // mine\n  "agents": { "e2e": { "description": "mine" } },\n}\n');
  const r = h.go("opencode");
  assert.equal(r.code, 1);
  assert.ok(!fs.existsSync(h.at(`${DIRS.opencode}/e2e.md`)));
});

test("a changed file of ours is backed up before it is replaced or removed", () => {
  const h = setup(), file = `${DIRS.claude}/e2e.md`;
  h.go("claude");
  const mine = h.get(file).replace("tools:", "model: opus\ntools:");
  h.put(file, mine);
  assert.match(h.go("claude").out, /backup[\s\S]*updated/);
  assert.equal(h.get(file), made("claude", "e2e"));
  assert.deepEqual(h.backups(), [mine]);
  h.put(file, `${mine}more\n`);
  h.go("claude", "--undo");
  assert.ok(!fs.existsSync(h.at(file)));
  assert.ok(h.backups().includes(`${mine}more\n`));
});

test("--project installs into the project and nowhere else", () => {
  const h = setup();
  fs.mkdirSync(h.at("code/my shop"), { recursive: true });
  const before = h.snapshot();
  assert.equal(h.go("claude", "opencode", "kilo", "--project", h.at("code/my shop")).code, 0);
  for (const dir of [".claude", ".opencode", ".kilo"]) assert.ok(fs.existsSync(h.at(`code/my shop/${dir}/agents/e2e.md`)));
  for (const dir of Object.values(DIRS)) assert.ok(!fs.existsSync(h.at(dir)));
  h.go("claude", "opencode", "kilo", "--project", h.at("code/my shop"), "--undo");
  assert.deepEqual(h.snapshot(), before);
});

const STRICT = {
  opencode: '---\nmode: primary\npermission:\n  "*": allow\n  task:\n    "*": deny\n    reviewer: allow\n  edit: deny\n---\nBuild\n',
  "opencode v2": "---\nmode: primary\npermissions:\n  - action: subagent\n    resource: \"*\"\n    effect: deny\n  - action: subagent\n    resource: reviewer\n    effect: allow\nsteps: 5\n---\nBuild\n",
  kilo: "---\r\nmode: primary\r\npermission:\r\n  task:\r\n    \"*\": deny\r\n    reviewer: allow\r\n---\r\nBuild\r\n",
  claude: "---\nname: build\ndescription: builds\ntools: Agent(reviewer, e2e-writer), Read\n---\nBuild\n",
  "claude list": "---\nname: build\ndescription: builds\ntools:\n  - Read\n  - Agent(reviewer)\n---\nBuild\n",
};

test("a strict agent of yours is reported, and left alone without --allow-from", () => {
  for (const [kind, text] of Object.entries(STRICT)) {
    const app = kind.split(" ")[0], h = setup(), file = `${DIRS[app]}/build.md`;
    h.put(file, text);
    const r = h.go(app);
    assert.match(r.out, /note: your agent .*build\.md only calls the agents it lists/, kind);
    assert.match(r.out, app === "claude" ? /Agent\(reviewer, e2e\)/ : /e2e/);
    assert.equal(h.get(file), text);
  }
});

test("--allow-from adds only e2e, keeps a backup, and undo puts every byte back", () => {
  for (const [kind, text] of Object.entries(STRICT)) {
    const app = kind.split(" ")[0], h = setup(), file = `${DIRS[app]}/build.md`;
    h.put(file, text);
    const before = h.snapshot();
    assert.equal(h.go(app, "--allow-from", "build").code, 0, kind);
    const now = h.get(file);
    assert.equal(strict(app, now), false, kind);
    assert.ok(now.includes("e2e"));
    if (app !== "claude") {
      const { rules } = taskRules(frontmatter(now).block);
      assert.equal(effectFor(rules, ["task", "subagent"], "e2e"), "allow", kind);
      assert.equal(effectFor(rules, ["task", "subagent"], "other"), "deny", kind);
    }
    assert.ok(now.endsWith(text.slice(frontmatter(text).end)));
    assert.deepEqual(h.backups(), [text]);
    h.go(app, "--allow-from", "build");
    assert.equal(h.get(file), now, "a second run changes nothing");
    assert.equal(h.go(app, "--undo").code, 0);
    assert.deepEqual(h.snapshot(), before, kind);
  }
});

test("undo keeps an allowed agent that you changed afterwards", () => {
  const h = setup(), file = `${DIRS.claude}/build.md`;
  h.put(file, STRICT.claude);
  h.go("claude", "--allow-from", "build");
  const mine = `${h.get(file)}mine\n`;
  h.put(file, mine);
  assert.match(h.go("claude", "--undo").out, /kept .*build\.md/);
  assert.equal(h.get(file), mine);
});

test("damaged or unknown frontmatter is not changed", () => {
  const damaged = "---\nmode: primary\npermission:\n  task:\n    \"*\": deny\nBuild\n";
  for (const app of Object.keys(DIRS)) {
    const h = setup(), file = `${DIRS[app]}/build.md`;
    h.put(file, damaged);
    const r = h.go(app, "--allow-from", "build");
    assert.equal(r.code, 1);
    assert.match(r.out, /damaged frontmatter/);
    assert.match(r.out, /not changed/);
    assert.equal(h.get(file), damaged);
  }
  assert.throws(() => allowE2e("kilo", "no frontmatter"));
  assert.throws(() => allowE2e("kilo", "---\npermission: {task: deny}\n---\n"));
  assert.throws(() => allowE2e("kilo", '---\npermission:\n  task:\n    "*": deny\n  "*": deny\n---\n'), /another rule/);
});

test("a strict agent in a settings file is reported with what to add, and the file is left alone", () => {
  const h = setup(), config = '{ "agent": { "lead": { "permission": { "task": { "*": "deny", "reviewer": "allow" } } } } }\n';
  h.put(".config/kilo/kilo.jsonc", config);
  assert.match(h.go("kilo").out, /your agent "lead"[\s\S]*e2e/);
  assert.equal(h.get(".config/kilo/kilo.jsonc"), config);
});

test("an unknown tool, option or agent is refused", () => {
  const h = setup(), before = h.snapshot();
  assert.equal(h.go("vim").code, 2);
  assert.equal(h.go("claude", "--frce").code, 2);
  assert.deepEqual(h.snapshot(), before);
  assert.equal(h.go("claude", "--allow-from", "nobody").code, 1);
});

test("renamed to workdeck-tests, the texts, permissions and installer still agree", () => {
  const from = path.dirname(HERE), name = path.basename(from);
  // In two pieces, so that renaming the mod in all files leaves these two names alone.
  const MINE = ["my", "tests"].join("-"), SHARED = ["workdeck", "tests"].join("-"), other = name === SHARED ? MINE : SHARED;
  const root = tmp("renamed "), to = path.join(root, other);
  fs.cpSync(from, to, { recursive: true });
  for (const f of fs.readdirSync(to, { recursive: true }).map(String)) {
    const p = path.join(to, f);
    if (!/\.(md|mjs|js|json|sh)$/.test(f) || !fs.statSync(p).isFile()) continue;
    fs.writeFileSync(p, fs.readFileSync(p, "utf8").replaceAll(name, other));
  }
  const agents = path.join(to, "agents");
  assert.equal(spawnSync(process.execPath, [path.join(agents, "build.mjs"), "--check"]).status, 0, "the renamed files are what the renamed roles make");
  const h = setup(agents);
  assert.equal(h.go("claude", "opencode", "kilo").code, 0);
  for (const dir of Object.values(DIRS)) for (const n of NAMES) assert.ok(!h.get(`${dir}/${n}.md`).includes(name), `${dir}/${n} still says ${name}`);
  assert.match(h.get(`${DIRS.kilo}/e2e.md`), new RegExp(`mods/${other}/tests\\.sh`));
  h.go("claude", "opencode", "kilo", "--undo");
});

test("an older installed version is backed up and updated, and undo leaves nothing", () => {
  // The older version: these agents without any line about startup, installed by the same installer.
  const root = tmp("older "), mod = path.join(root, path.basename(path.dirname(HERE)));
  fs.cpSync(HERE, path.join(mod, "agents"), { recursive: true });
  const old = [];
  for (const app of Object.keys(DIRS)) for (const n of NAMES) {
    old.push(made(app, n).split("\n").filter((l) => !/startup/i.test(l)).join("\n"));
    fs.writeFileSync(path.join(mod, "agents", app, `${n}.md`), old.at(-1));
  }
  const h = setup(path.join(mod, "agents")), before = h.snapshot();
  assert.equal(h.go("claude", "opencode", "kilo").code, 0);
  const env = { ...process.env, CONNECT_HOME: h.home };
  const now = (...args) => spawnSync(process.execPath, [path.join(HERE, "connect.mjs"), "claude", "opencode", "kilo", ...args], { env, encoding: "utf8" });
  const update = now();
  assert.equal(update.status, 0, update.stdout);
  assert.equal(update.stdout.match(/ updated /g).length, 9);
  for (const [app, dir] of Object.entries(DIRS)) for (const n of NAMES) assert.equal(h.get(`${dir}/${n}.md`), made(app, n));
  assert.deepEqual(h.backups().sort(), old.sort());
  assert.equal(now("--undo").status, 0);
  assert.deepEqual(h.snapshot(), before);
});
