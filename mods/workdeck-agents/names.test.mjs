import test from "node:test"; import assert from "node:assert/strict"; import { basePaneName as name } from "./groups.js";
const kilo = { key: "kilo", name: "Kilo Code", agent: true }, p = (title, program = kilo, x = {}) => name({ pane: "a", terminal: "t1", title, program, ...x });
test("a tab has no agent name, the icon says it", () => {
  assert.equal(p("Kilo CLI | Add lat/lon query"), "Add lat/lon query"); assert.equal(p("OC | Agent loading"), "Agent loading"); assert.equal(p("✳ Claude Code"), "New session"); assert.equal(p("Kilo CLI"), "New session"); assert.equal(p(""), "New session");
  assert.equal(p("Claude helper page"), "Claude helper page"); assert.equal(p("Kilo-byte maths"), "Kilo-byte maths"); });
test("names people gave and other programs stay", () => {
  assert.equal(p("OC | x", kilo, { name: "Kilo CLI | mine" }), "Kilo CLI | mine"); assert.equal(p("~/x", { key: "zsh", name: "zsh", shell: true }), "zsh"); });
