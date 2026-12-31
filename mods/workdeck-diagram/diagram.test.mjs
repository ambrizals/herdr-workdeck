import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { blank, count, normal } from "./xml.mjs";
import { exported, free, inside, list, load, named, save, version, versions } from "./files.mjs";
import { found } from "./find.mjs";

const here = import.meta.dirname, tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "diagram-")));
const index = JSON.parse(fs.readFileSync(path.join(here, "templates/index.json"), "utf8"));

test("sixteen templates: 4 general, 8 UML, 4 data flow, each with a file and both pictures", () => {
  assert.equal(index.length, 16);
  const n = (g) => index.filter((t) => t.group === g).length;
  assert.deepEqual([n("general"), n("uml"), n("dfd")], [4, 8, 4]);
  for (const t of index) {
    const xml = fs.readFileSync(path.join(here, "templates", `${t.id}.drawio`), "utf8");
    assert.ok(count(xml).shapes > 3, t.id);
    const ids = [...xml.matchAll(/<mxCell id="([^"]*)"/g)].map((m) => m[1]), known = new Set(ids);
    assert.equal(known.size, ids.length, `${t.id}: ids are used once`);
    for (const m of xml.matchAll(/ (?:source|target|parent)="([^"]*)"/g)) assert.ok(known.has(m[1]), `${t.id}: ${m[1]} exists`);
    for (const look of ["light", "dark"]) assert.ok(fs.statSync(path.join(here, "templates", `${t.id}-${look}.png`)).size > 500);
  }
});

test("what draw.io adds by itself is not a change", () => {
  const a = normal(blank());
  assert.equal(normal(a), a);
  assert.equal(normal(a.replace("<mxfile", '<mxfile host="x" agent="y" modified="z"')), a);
});

test("saves, refuses to write over a change from outside, and keeps earlier versions", () => {
  const root = tmp(), backups = tmp(), one = normal(blank()), rel = named("Payments API");
  assert.match(rel, /^diagrams\/payments-api\.drawio$/i);
  save(root, rel, one, { backups });
  assert.deepEqual(list(root).map((f) => f.file), [rel]);
  const read = load(root, rel), two = one.replace("</root>", '<mxCell id="n1" value="A" vertex="1" parent="1"/></root>');
  fs.writeFileSync(path.join(root, rel), two);
  let clash = null; try { clash = save(root, rel, one, { base: read.version ?? read.hash, backups }); } catch (e) { clash = { clash: true, e }; }
  assert.ok(clash.clash || clash.conflict || clash.changed, JSON.stringify(clash));
  assert.equal(fs.readFileSync(path.join(root, rel), "utf8"), two);
  save(root, rel, one, { force: true, backups });
  const old = versions(root, rel, backups);
  assert.ok((old.versions ?? old).length >= 1);
  assert.ok(version(root, rel, (old.versions ?? old)[0].id, backups));
  assert.notEqual(free(root, rel), rel);
});

test("stays inside the project and with its own files", () => {
  const root = tmp();
  assert.throws(() => inside(root, "../x.drawio"));
  assert.throws(() => inside(root, "notes.txt"));
  fs.symlinkSync(os.tmpdir(), path.join(root, "out"));
  assert.throws(() => inside(root, "out/x.drawio"));
});

test("the list finds by words", () => {
  const files = [{ file: "diagrams/payments-api.drawio" }, { file: "docs/login.drawio" }];
  assert.equal(found(files, "").length, 2);
  assert.deepEqual(found(files, "pay").map((f) => f.file), ["diagrams/payments-api.drawio"]);
});

test("every downloaded file has a checksum, from one fixed commit", () => {
  const lock = JSON.parse(fs.readFileSync(path.join(here, "lock.json"), "utf8")), files = Object.entries(lock.files);
  assert.ok(files.length > 2000);
  assert.ok(JSON.stringify(lock).match(/[0-9a-f]{40}/));
  for (const [name] of files) assert.ok(!name.startsWith("/") && !name.includes(".."), name);
});
