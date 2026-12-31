// Every mod has a README that mentions each of its files, so that people and agents can rely on it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const top = path.join(import.meta.dirname, ".."), mods = path.join(top, "mods");
const OWN = new Set(["workdeck-diagram", "workdeck-draw", "workdeck-figcraft"]); // their READMEs explain them without a list
for (const mod of fs.readdirSync(mods).filter((d) => fs.statSync(path.join(mods, d)).isDirectory())) test(`README of ${mod}`, () => {
  const text = fs.readFileSync(path.join(mods, mod, "README.md"), "utf8");
  assert.ok(fs.readFileSync(path.join(mods, "README.md"), "utf8").includes(`(${mod}/README.md)`), "missing in mods/README.md");
  if (OWN.has(mod)) return;
  const files = fs.readdirSync(path.join(mods, mod), { recursive: true }).map((f) => f.split(path.sep).join("/")).filter((f) => /\.(js|mjs|sh|py)$/.test(f) && !f.includes(".test.") && !/(^|\/)(icons|bin|node_modules)\//.test(f));
  assert.deepEqual(files.filter((f) => !text.includes(`\`${f}\``)), [], "not mentioned");
});
test("links in the READMEs lead to a file", () => {
  const all = ["README.md", ...["mods", "layouts", "scripts", "helper", "extras", "screenshots", "licenses"].flatMap((d) => fs.readdirSync(path.join(top, d), { recursive: true }).filter((f) => path.basename(f) === "README.md").map((f) => path.join(d, f)))];
  const bad = all.flatMap((f) => [...fs.readFileSync(path.join(top, f), "utf8").matchAll(/\]\((?!https?:|#)([^)#\s]+)/g)].filter((m) => !fs.existsSync(path.join(top, path.dirname(f), m[1]))).map((m) => `${f}: ${m[1]}`));
  assert.deepEqual(bad, []);
});
