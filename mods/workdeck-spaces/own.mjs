// What the window of one space starts with: that space in front, its sound off (the main window has it), and the
// colors, pins and lists of the main one.
import fs from "node:fs";
const KEEP = ["layout", "space.colors", "sidebar.width", "sidebar.collapsed", "frame.welcomed", "mod-icons", "my-tabs.pinned", "better-tabs.names", "new-menu.agents", "agents.sort", "agent-usage.limits", "agent-usage.pollSources"];
export function seed(shared, settings, space) {
  return {
    shared: { ...Object.fromEntries(KEEP.filter((k) => k in shared).map((k) => [k, shared[k]])), "space.windows": { only: space, ids: [] }, "web.opens": { figcraft: "own", browser: "own", drawing: "own" } },
    settings: { ...settings, sounds: { ...(settings.sounds ?? {}), enabled: false } },
    view: { active: space, spaces: {}, tabs: {}, recent: [], attention: {} },
    only: { space },
  };
}
/** The layout of such a window, made from the main one: the space as a card, its tabs, and the balance at the bottom. */
export function layoutOf(main) {
  const l = structuredClone(main), find = (n, id) => (n.id === id ? n : (n.children ?? []).map((c) => find(c, id)).find(Boolean));
  const side = find(l, "sidebar"), lists = find(l, "sidebar-lists"), work = find(l, "work"), panel = find(l, "panel");
  const [space, tabs, balance] = ["spaces", "agents", "balance"].map((id) => find(l, id));
  if (!side || !lists || !work || !space || !tabs) return null; // another layout: it stays as it is
  lists.children = [{ ...space, size: { px: 66 }, min: 66, resizable: false }, tabs, ...(balance ? [balance] : [])];
  side.children = side.children.filter((c) => c.id === "brand" || c.id === "sidebar-lists");
  Object.assign(side, { size: { px: 270 }, min: 270 });
  work.children = work.children.filter((c) => c.id !== "status" && c.id !== "space-page");
  if (panel) panel.hidden = true;
  const pane = find(l, "main")?.content?.pane;
  if (pane?.focus) pane.focus = { ...pane.focus, color: "ansi6" };
  l.divider = { width: 1, color: "chrome" }; // no lines between its parts
  return l;
}
export function keysOf(keys, layout) {
  const own = `layout:${layout}`;
  return { ...keys, [own]: { ...(keys[own] ?? {}), "ctrl-cmd-s": "workdeck-spaces.main" } };
}
const [, me, main, own, space] = process.argv;
if (me?.endsWith("own.mjs") && space) {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(`${main}/${f}`, "utf8")); } catch { return {}; } };
  // A link of this name leads to the main window's file: it goes first, so that one is never written.
  const write = (f, value) => { fs.rmSync(`${own}/${f}`, { force: true }); fs.writeFileSync(`${own}/${f}`, JSON.stringify(value)); };
  const shared = read("shared.json"), name = /^[\w-]+$/.test(shared.layout ?? "") ? shared.layout : "main";
  for (const [f, value] of Object.entries(seed(shared, read("settings.json"), space))) write(`${f}.json`, value);
  write("keys.json", keysOf(read("keys.json"), name));
  const l = layoutOf(read(`layouts/${name}.json`)), theme = read(`layouts/.state/${name}.json`).theme;
  if (l) write(`layouts/${name}.json`, l);
  fs.rmSync(`${own}/layouts/.state`, { recursive: true, force: true });
  if (theme) { fs.mkdirSync(`${own}/layouts/.state`, { recursive: true }); write(`layouts/.state/${name}.json`, { nodes: {}, theme }); }
}
