import test from "node:test";
import assert from "node:assert/strict";
import { others, windowOf } from "./add-model.js";

const add = Object.fromEntries(["pnpm", "yarn", "bun", "npm"].map((m) => [m, { command: `${m} add x`, undo: `${m} remove x`, changes: `${m} files` }]));
const info = { project: "payments-api", uiCases: 9, state: "missing", here: "this Mac", esm: null, downloaded: true, add, version: "1.65.2",
  manager: { name: "pnpm", lock: "pnpm-lock.yaml", where: "~/p", inProject: true }, download: { command: "npx playwright install chromium", dir: "~/b", folder: "chromium-1" } };

test("Add: the project's manager, why, what changes and how to undo", () => {
  const w = windowOf(info, "add");
  assert.equal(w.title, "Add Playwright to payments-api?");
  assert.equal(w.intro, "9 UI cases run with it. This project uses pnpm, so this will do it:");
  assert.equal(w.command, "pnpm add x");
  assert.deepEqual(w.rows.map((r) => r[0]), ["Why pnpm", "Changes", "Chromium", "Undo with"]);
  assert.equal(w.rows[0][1], "pnpm-lock.yaml is in the project");
  assert.deepEqual(others(info), ["npm", "yarn", "bun"]);
});

test("Add: a chosen manager, no lock file, a lock file above, and why the computer's one can't be used", () => {
  const chosen = windowOf(info, "add", "yarn");
  assert.deepEqual([chosen.command, chosen.rows[0]], ["yarn add x", ["Why yarn", "you chose it; this project has pnpm-lock.yaml"]]);
  const bare = windowOf({ ...info, uiCases: 1, manager: { name: "npm", lock: null } }, "add");
  assert.match(bare.intro, /^1 UI case runs with it\. This project has no lock file/);
  assert.equal(windowOf({ ...info, manager: { ...info.manager, inProject: false } }, "add").rows[0][1], "pnpm-lock.yaml is in ~/p");
  assert.match(windowOf({ ...info, state: "unusable", esm: "its test files are .mjs" }, "add").intro, /can't be used: its test files are \.mjs\./);
});

test("Download: the command, and the project stays as it is", () => {
  const w = windowOf(info, "download");
  assert.equal(w.title, "Download Chromium for payments-api?");
  assert.equal(w.command, "npx playwright install chromium");
  assert.deepEqual(w.rows, [["Changes", "adds Chromium to ~/b"], ["Your project", "nothing changes in it"], ["Undo with", "delete chromium-1 there"]]);
});
