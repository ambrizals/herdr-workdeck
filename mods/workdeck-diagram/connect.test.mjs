import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parse } from "./connect.mjs";

test("only the diagram agent gets the tools, and --undo leaves everything as it was", () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "connect-"))), dir = path.join(home, ".config/opencode"), at = (f) => path.join(dir, f), read = (f) => fs.readFileSync(at(f), "utf8");
  fs.mkdirSync(at("agents"), { recursive: true });
  const config = '{\n  // mine\n  "permission": {\n    "x_*": "deny"\n  },\n  "mcp": {\n    "y": {"type":"local","command":["y"]}\n  },\n}\n', agent = '---\nmode: primary\npermission:\n  "*": allow\n  edit: deny\n---\nHello\n';
  fs.writeFileSync(at("opencode.jsonc"), config); fs.writeFileSync(at("agents/build.md"), agent);
  const go = (...a) => execFileSync(process.execPath, [path.join(import.meta.dirname, "connect.mjs"), "opencode", ...a], { env: { ...process.env, CONNECT_HOME: home, DIAGRAM_DATA: path.join(home, "data") }, encoding: "utf8" });
  go(); const once = read("opencode.jsonc"); go(); assert.equal(read("opencode.jsonc"), once);
  assert.ok(once.includes("// mine")); assert.equal(parse(once).permission["diagrams_*"], "deny"); assert.match(parse(once).mcp.diagrams.command[1], /mcp\.sh$/);
  assert.match(read("agents/build.md"), /"\*": allow\n  "diagrams_\*": deny\n/); assert.match(read("agents/diagram.md"), /mode: subagent[\s\S]*"\*": deny[\s\S]*"diagrams_\*": allow/);
  go("--undo"); assert.equal(read("opencode.jsonc"), config); assert.equal(read("agents/build.md"), agent); assert.ok(!fs.existsSync(at("agents/diagram.md")));
});

test("in Kilo the rule is written so that the diagram agent keeps its tools", () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "connect-"))), dir = path.join(home, ".config/kilo"), agent = '---\nmode: primary\npermission:\n  "*": allow\n---\nHello\n';
  fs.mkdirSync(path.join(dir, "agents"), { recursive: true }); fs.writeFileSync(path.join(dir, "kilo.jsonc"), '{\n  "a": 1\n}\n'); fs.writeFileSync(path.join(dir, "agents/x.md"), agent);
  const go = (...a) => execFileSync(process.execPath, [path.join(import.meta.dirname, "connect.mjs"), "kilo", ...a], { env: { ...process.env, CONNECT_HOME: home, DIAGRAM_DATA: path.join(home, "data") } }), read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
  go(); assert.deepEqual(parse(read("kilo.jsonc")).permission, { "?iagrams_*": "deny" }); assert.match(read("agents/x.md"), /"\?iagrams_\*": deny/); assert.match(read("agents/diagram.md"), /"diagrams_\*": allow/);
  go("--undo"); assert.deepEqual(parse(read("kilo.jsonc")), { a: 1 }); assert.equal(read("agents/x.md"), agent);
});
