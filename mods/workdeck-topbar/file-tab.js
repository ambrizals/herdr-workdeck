// Opens files and diffs in tabs of their own, for the Files and Git panels, the diff's edit button and links in
// terminals. They leave what they want in shared state and run the command of the same name, as they may be
// gone before the tab is there; the top bar stays.
//   workdeck-topbar.open-file { path, on, tab, cwd?, select?, temporary?, keep?, at }   a tab with the editor.
//       A preview (temporary) is used again in place; keep: the keyboard stays.
//   workdeck-topbar.open-diff { root, source, path?, group?, on, tab, cwd?, at }        one diff tab a space, and those pinned
// Kept in shared state: file-editor.own and git-diff.own { [name]: tab }, as a mod isn't told its tab (it has
// props { own: name }), and file-editor.from { [tab]: { cwd, on } }, the folder a tab was opened from.
import { panes, spaces, shared, setShared, run, notify } from "herdr";
import { PINS, pinsOf } from "./pins.js";
import { openDesigns } from "./design-tab.js";
import { openDrawing } from "./draw-tab.js";
import { openDiagram } from "./diagram-tab.js";

const EDITOR = "file-editor", TREE = "file-explorer", DIFF = "git-diff", FROM = "file-editor.from";
const SOON = 3000;
const pinned = (tab) => pinsOf(shared(PINS)).includes(tab); // it keeps what it shows
const asked = new Map(); // tab: { path, on, temporary, at }, until the editor says what it shows
let busy = false;

const alive = (map, tabOf) => { const there = new Set(panes().map((p) => p.tab)); return Object.fromEntries(Object.entries(map ?? {}).filter((e) => there.has(tabOf(e)))); };
const spaceOf = (tab) => spaces().find((s) => s.tabs.some((t) => t.id === tab)) ?? spaces().find((s) => s.active);
function folderOf(o) {
  const here = panes().filter((p) => p.tab === o.tab && p.terminal && p.cwd);
  return o.cwd ?? (here.find((p) => p.focused) ?? here[0])?.cwd ?? shared(FROM)?.[o.tab]?.cwd ?? null;
}
const remember = (tab, o, cwd) => { if (cwd) setShared(FROM, { ...alive(shared(FROM), (e) => e[0]), [tab]: { cwd, on: o.on ?? null } }); };
async function until(cx, find) { for (let i = 0; i < 100; i++) { const x = find(); if (x) return x; await cx.sleep(30); } return null; }

async function one(cx, key, work) {
  const o = shared(key);
  if (!o || Date.now() - o.at > SOON) return;
  setShared(key, null);
  while (busy) await cx.sleep(20);
  busy = true;
  try { await work(o); } catch (e) { notify({ title: "Couldn't open it in a tab", body: String(e?.message ?? e), level: "error" }); } finally { busy = false; }
}

export const openFile = (cx) => one(cx, "workdeck-topbar.open-file", async (o) => {
  const on = o.on ?? null, space = spaceOf(o.tab), cwd = folderOf(o);
  if (!space || !o.path) return;
  if (/\.figcraft$/i.test(o.path) && !on) return openDesigns(o.path); // a design opens in FigCraft
  if (/\.excalidraw$/i.test(o.path) && !on) return openDrawing({ do: "open", folder: o.path.replace(/\/[^/]*$/, "") || "/", file: o.path }).catch((e) => notify({ title: "Couldn't open the drawing", body: String(e?.message ?? e), level: "error" }));
  if (/\.drawio$/i.test(o.path) && !on) return openDiagram({ do: "open", folder: o.path.replace(/\/[^/]*$/, "") || "/", file: o.path }).catch((e) => notify({ title: "Couldn't open the diagram", body: String(e?.message ?? e), level: "error" }));
  const own = shared(`${EDITOR}.own`) ?? {}, shown = shared(`${EDITOR}.shown`) ?? {};
  const editorIn = (tab) => panes().find((p) => p.tab === tab && p.mod === EDITOR);
  const tabs = space.tabs.map((t) => t.id).filter(editorIn);
  const now = (tab) => { const a = asked.get(tab); return a && Date.now() - a.at < SOON ? a : shown[tab]; };
  const current = space.active ? space.tabs.find((t) => t.active)?.id : null, first = (list) => (list.includes(current) ? current : list[0] ?? null);
  const mine = new Set(Object.values(own));
  const blank = (x) => mine.has(x) && !pinned(x) && !now(x)?.path;
  let tab = o.path ? first(tabs.filter((x) => now(x)?.path === o.path && (now(x).on ?? null) === on)) : null;
  if (!tab && current && tabs.includes(current) && blank(current)) tab = current;
  if (!tab && o.path && o.temporary) tab = first(tabs.filter((x) => mine.has(x) && !pinned(x) && now(x)?.temporary));
  const fresh = !tab;
  if (fresh) {
    // The names are used again, so that text left unsaved in a tab that was closed comes back with the next one.
    let n = 1;
    while (own[`${space.id}|slot ${n}`] && editorIn(own[`${space.id}|slot ${n}`])) n++;
    const name = `${space.id}|slot ${n}`, before = new Set(panes().map((p) => p.pane)), made = (mod) => () => panes().find((p) => p.mod === mod && !before.has(p.pane));
    run("tab.new", { space: space.id, mod: EDITOR, props: { own: name }, focus: false });
    tab = (await until(cx, made(EDITOR)))?.tab;
    if (!tab) throw new Error(o.path);
    setShared(`${EDITOR}.own`, { ...alive(own, (e) => e[1]), [name]: tab });
    remember(tab, o, cwd);
  } else if (cwd) remember(tab, o, cwd);
  const at = Date.now();
  asked.set(tab, { path: o.path, on, temporary: o.temporary === true, at });
  setShared(`${EDITOR}.open`, { tab, path: o.path ?? null, on, temporary: o.temporary === true, ...(o.select ? { select: o.select } : {}), ...(o.keep ? { keep: true } : {}), ...(fresh ? { fresh: true } : {}), at });
  if (o.keep && tab === current) return; // shown in place: nothing moves
  if (fresh) run("tab.select", { id: tab });
  run("pane.focus", { pane: editorIn(tab).pane });
  // Herdr gives the keyboard to the window it shows: back to the list that was clicked.
  if (o.keep) cx.spawn(async (cx) => { for (const ms of [60, 200]) { await cx.sleep(ms); if (asked.get(tab)?.at === at && spaces().some((s) => s.active && s.tabs.some((t) => t.active && t.id === tab))) run(`${TREE}.focus`); } });
});

export const openDiff = (cx) => one(cx, "workdeck-topbar.open-diff", async ({ cwd: _cwd, ...o }) => {
  const space = spaceOf(o.tab), cwd = _cwd ?? folderOf(o);
  if (!space) return;
  const own = shared(`${DIFF}.own`) ?? {}, inSpace = new Set(space.tabs.map((t) => t.id)), there = (tab) => inSpace.has(tab) && panes().find((p) => p.tab === tab && p.mod === DIFF);
  // The space's diff tab, or the next one when that is pinned.
  let n = 1;
  const nameOf = () => (n === 1 ? space.id : `${space.id}|${n}`);
  while (there(own[nameOf()]) && pinned(own[nameOf()])) n++;
  const name = nameOf();
  let tab = there(own[name]) ? own[name] : null;
  const fresh = !tab;
  if (fresh) {
    const before = new Set(panes().map((p) => p.pane));
    run("tab.new", { space: space.id, mod: DIFF, props: { own: name }, focus: false });
    tab = (await until(cx, () => panes().find((p) => p.mod === DIFF && !before.has(p.pane))))?.tab;
    if (!tab) throw new Error(o.path ?? "");
    setShared(`${DIFF}.own`, { ...alive(own, (e) => e[1]), [name]: tab });
  }
  remember(tab, o, cwd);
  setShared(`${DIFF}.open`, { ...o, tab, at: Date.now() });
  if (fresh) run("tab.select", { id: tab }); else run("pane.focus", { pane: panes().find((p) => p.tab === tab && p.mod === DIFF).pane });
});
