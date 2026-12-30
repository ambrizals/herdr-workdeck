import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const H = await import("data:text/javascript," + encodeURIComponent(fs.readFileSync(new URL("./history.js", import.meta.url), "utf8")));
const pane = (tab, terminal, app, title = "") => ({ tab, terminal, app, title, cwd: "/w/app/", program: { key: app } });
const space = (id, tabs) => ({ id, name: "app", named: false, index: 2, tabs: tabs.map((t) => ({ id: t, name: t, named: t === "api" })) });
const known = { t1: { agent: "claude", id: "c1" }, t2: { agent: "opencode", id: "ses_2" } };
const ps = [pane("api", "t1", "claude-code", "✳ Fix login"), pane("b", "t2", "opencode", "OC | Add tests"), pane("b", "t3", "shell"), { tab: "b", mod: "kube", terminal: null, title: "kube" }, { tab: "b", mod: "git-diff", terminal: null }];
const s = H.snap(space("s1", ["api", "b"]), ps, known, "/w/app");
test("a workspace is remembered with its conversations and opens again", () => {
  assert.deepEqual(s.tabs.map((x) => [x.name, x.session, x.title]), [["api", "c1", "Fix login"], ["", "ses_2", "Add tests"], ["", null, ""], ["", null, ""], ["", null, ""]]);
  assert.deepEqual(H.plan(s), [{ folder: "/w/app", name: "api", argv: ["claude", "--resume", "c1"] }, { folder: "/w/app", argv: ["opencode", "--session", "ses_2"] }, { folder: "/w/app" }, { folder: "/w/app", mod: "kube" }]);
  assert.deepEqual(H.plan(s, "ses_2"), [{ folder: "/w/app", argv: ["opencode", "--session", "ses_2"] }]);
});
test("closing the tabs one by one keeps all conversations", () => {
  const two = H.snap(space("s1", ["b"]), ps, known, "/w/app");
  const a = H.step([s], [two], {});
  assert.deepEqual([a.closed.length, a.earlier.s1.map((x) => x.session)], [0, ["c1"]]);
  const b = H.step([two], [], a.earlier);
  assert.deepEqual(H.talks(b.closed[0]).map((x) => x.session), ["ses_2", "c1"]);
});
test("a tab moved to another workspace isn't closed", () => {
  const r = H.step([s], [H.snap(space("s2", ["api", "b"]), ps, known, "/w/app")], {});
  assert.deepEqual(H.talks(r.closed[0]), []);
});
test("the same workspace is listed once, at most 20 are kept", () => {
  let h = H.add([], s, 1);
  h = H.add(h, { ...s, id: "s9", tabs: [], earlier: [] }, 2);
  assert.deepEqual([h.length, h[0].id, H.talks(h[0]).length], [1, "s9", 2]);
  for (let i = 0; i < 30; i++) h = H.add(h, { ...s, id: `n${i}`, name: `n${i}` }, i);
  assert.equal(h.length, 20);
});
test("another machine's or an unknown agent has no conversation", () => {
  assert.equal(H.agentOf(pane("a", "vps/t1", "claude-code")), null);
  assert.equal(H.agentOf(pane("a", "t1", "codex")), null);
  assert.equal(H.snap(space("s", ["api"]), [pane("api", "t2", "claude-code")], known, "/w").tabs[0].session, null);
});
test("closed tabs are remembered for the page of their workspace", () => {
  const less = H.snap(space("s1", ["b"]), ps, known, "/w/app"), a = H.shut([s], [less], {}, 7);
  assert.deepEqual(a.s1.map((x) => [x.terminal, x.title, x.agent, x.session, x.at]), [["t1", "Fix login", "claude", "c1", 7]]);
  const b = H.shut([less], [H.snap(space("s1", []), ps, known, "/w/app")], a, 9);
  assert.deepEqual(b.s1.map((x) => x.terminal).sort(), ["t1", "t2", "t3", ...b.s1.map((x) => x.terminal).filter((x) => !["t1", "t2", "t3"].includes(x))].sort());
  assert.equal(H.shut([s], [H.snap(space("s2", ["api", "b"]), ps, known, "/w/app")], a, 9), a);
});
