import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fig-"))), root = path.join(dir, "project"), backups = path.join(dir, "versions");
process.env.FIGCRAFT_DATA = path.join(dir, "data");
fs.mkdirSync(root);
const { inside, list, save, free, exported, thumbnail, hash } = await import("./files.mjs");
const { add, drop, deny, undeny, parse } = await import("./connect.mjs");
const { HERE, STATE, rootOf } = await import("./paths.mjs");
const blank = fs.readFileSync(path.join(HERE, "blank.figcraft")), other = Buffer.concat([blank, Buffer.from("x")]);
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test("only designs inside the folder are reached", () => {
  fs.writeFileSync(path.join(dir, "out.figcraft"), "x"); fs.symlinkSync(dir, path.join(root, "link"));
  for (const bad of ["../out.figcraft", "/etc/x.figcraft", ".git/x.figcraft", "a.txt", "link/out.figcraft", "", "a\0.figcraft"]) assert.throws(() => inside(root, bad), undefined, bad);
  assert.equal(inside(root, "a/b.figcraft"), path.join(root, "a/b.figcraft"));
});
test("a save over someone else's version is refused, and forcing it keeps that version", () => {
  const a = save(root, "d/a.figcraft", blank, { backups });
  assert.equal(a.hash, hash(blank));
  save(root, "d/a.figcraft", other, { base: a.hash, backups });
  assert.throws(() => save(root, "d/a.figcraft", blank, { base: a.hash, backups }), { code: 409 });
  assert.equal(hash(fs.readFileSync(path.join(root, "d/a.figcraft"))), hash(other));
  save(root, "d/a.figcraft", blank, { base: a.hash, force: true, backups });
  const kept = fs.readdirSync(backups).flatMap((d) => fs.readdirSync(path.join(backups, d)).map((f) => hash(fs.readFileSync(path.join(backups, d, f)))));
  assert.ok(kept.includes(hash(other)));
  assert.throws(() => save(root, "b.figcraft", Buffer.from("not a zip"), { backups }), { code: 400 });
});
test("listing, free names, exports and pictures", () => {
  assert.deepEqual(list(root).map((f) => f.file), ["d/a.figcraft"]);
  assert.equal(free(root, "d", "a.figcraft"), "d/a-2.figcraft");
  assert.equal(free(root, "", "../../x.figcraft"), "x.figcraft");
  assert.equal(exported(root, "d", "a.png", blank).file, "d/exports/a.png");
  assert.equal(exported(root, "d", "a.png", blank).file, "d/exports/a-2.png");
  assert.throws(() => exported(root, "", "run.sh", blank));
  assert.equal(thumbnail(Buffer.from("nothing here, just some words")), null);
});
test("the home folder's designs go to ~/Designs", () => { assert.equal(rootOf(os.homedir()), path.join(os.homedir(), "Designs")); assert.equal(rootOf(root), root); });
test("agent settings: comments stay, twice is once, and it comes out again", () => {
  const before = '{\n  // mine "mcp": {\n  "a": 1,\n  "mcp": {\n    "x": { "y": [1,], },\n  },\n}\n', v = { type: "local", command: ["/a/mcp.sh"], enabled: true };
  const after = add(before, "mcp", "figcraft", v);
  assert.deepEqual(parse(after).mcp, { figcraft: v, x: { y: [1] } });
  assert.equal(add(after, "mcp", "figcraft", v), after);
  assert.equal(drop(after, "figcraft"), before);
  assert.deepEqual(parse(add("{\n}\n", "permission", "figcraft_*", "deny")), { permission: { "figcraft_*": "deny" } });
  const agent = '---\nmode: all\npermission:\n  "*": allow\n  edit: deny\n---\nHi\n';
  assert.match(deny(agent), /"\*": allow\n  "figcraft_\*": deny\n/); assert.equal(deny(deny(agent)), deny(agent)); assert.equal(undeny(deny(agent)), agent);
  assert.equal(deny("---\nmode: all\n---\nHi"), "---\nmode: all\n---\nHi");
});
test("the server answers only with its key, and only this computer's page", async () => {
  const p = spawn(process.execPath, [path.join(HERE, "server.mjs")], { env: process.env, stdio: "ignore" });
  try {
    let s; for (let i = 0; i < 50 && !s; i++) { await new Promise((r) => setTimeout(r, 100)); try { s = JSON.parse(fs.readFileSync(STATE)); } catch {} }
    const at = `http://127.0.0.1:${s.port}/${s.token}/api`, q = `root=${encodeURIComponent(root)}`;
    assert.equal((await fetch(`${at}/health`)).status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${s.port}/${"0".repeat(32)}/api/health`)).status, 404);
    assert.equal((await fetch(`http://localhost:${s.port}/${s.token}/api/health`)).status, 403);
    assert.equal((await fetch(`${at}/new?${q}`, { method: "POST", headers: { origin: "https://example.com" } })).status, 403);
    assert.equal((await fetch(`${at}/file?${q}&file=${encodeURIComponent("../out.figcraft")}`)).status, 403);
    assert.equal((await fetch(`${at}/save?${q}&file=d/a.figcraft&base=old`, { method: "POST", body: other })).status, 409);
    assert.equal(fs.statSync(STATE).mode & 0o777, 0o600);
  } finally { p.kill(); }
});
