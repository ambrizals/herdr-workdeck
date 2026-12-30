import test from "node:test";
import assert from "node:assert/strict";
import { factsOf, resumed } from "./closed.mjs";
test("facts of a closed terminal", () => {
  const t = { address: "t4", state: "finished", labels: { where: "shop / a / b" }, title: "x", cwd: "/p", finished_ms: 5, reason: "killed", exit_code: 1, argv: ["/bin/zsh", "-l"] };
  assert.deepEqual(factsOf(t), { terminal: "t4", name: "a / b", title: "x", folder: "/p", at: 5, code: 0 });
  assert.equal(factsOf({ ...t, reason: "exited" }).code, 1); assert.equal(factsOf({ ...t, state: "live" }), null); assert.equal(factsOf(null), null);
});
test("the conversation in a command", () => {
  assert.deepEqual(resumed(["/bin/zsh", "-lic", "x", "/bin/zsh", "claude", "--resume", "c1"]), { agent: "claude", session: "c1" });
  assert.deepEqual(resumed(["vim", "--session", "a"]), {}); assert.deepEqual(resumed(), {});
});
