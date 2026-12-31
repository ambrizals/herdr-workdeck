// Added for this setup: the browser in a tab of the main window instead of a side panel. The tab in front that holds
// this mod is the slot; each Browser tab shows the pages of one terminal, the one it was opened from.
import { panes, spaces, layout, run, shared, setShared, home, appHome, exec, closeOverlay, window as herdrWindow } from "herdr";
import { MOD } from "./mod.js";

const OWNERS = "cockpit.web.tabs"; // which terminal each Browser tab belongs to: {pane: terminal}
let asked = null; // the terminal the newest tab was opened from, until its pane is in front

export const openedFrom = (terminal) => { if (terminal) asked = terminal; };

/** The terminal a tab falls back on: the space's first agent, else its first terminal. */
export function firstOf(list) {
  const own = list.filter((p) => p.terminal && !p.terminal.includes("/"));
  return (own.find((p) => p.status) ?? own[0])?.terminal ?? null;
}

/** The Browser pane in front, with its terminal and that one's folder; null when another tab is in front. */
export function current() {
  const space = spaces().find((s) => s.active), tab = space?.tabs?.find((x) => x.active);
  const all = panes(), here = all.filter((p) => p.tab === tab?.id), pane = here.find((p) => p.mod === MOD);
  if (!pane || here.some((p) => p.zoomed && p.pane !== pane.pane)) return null;
  const tabs = new Set(space.tabs.map((x) => x.id)), owners = shared(OWNERS) ?? {};
  const live = (x) => x && all.some((p) => p.terminal === x);
  let terminal = live(owners[pane.pane]) ? owners[pane.pane] : null;
  if (!terminal) {
    terminal = live(asked) ? asked : firstOf(all.filter((p) => tabs.has(p.tab)));
    asked = null;
    const there = new Set(all.map((p) => p.pane));
    if (terminal) setShared(OWNERS, { ...Object.fromEntries(Object.entries(owners).filter(([k]) => there.has(k))), [pane.pane]: terminal });
  }
  return { pane: pane.pane, tab: tab.id, terminal, cwd: all.find((p) => p.terminal === terminal)?.cwd ?? null };
}

/** A Browser tab for a terminal, in front: the space's own one, else a new one. */
export function reveal(terminal) {
  const space = spaces().find((s) => s.active), tabs = new Set((space?.tabs ?? []).map((x) => x.id));
  const pane = panes().find((p) => p.mod === MOD && tabs.has(p.tab));
  if (!pane) return run("tab.new", { space: space?.id, mod: MOD, name: "Browser", props: { terminal } });
  if (terminal) setShared(OWNERS, { ...(shared(OWNERS) ?? {}), [pane.pane]: terminal });
  run("pane.focus", { pane: pane.pane });
}

const px = (v) => (Array.isArray(v) ? v : [v ?? 0, v ?? 0]); // a layout's padding: [down, across] or one number
/** A node's size as drawn: dragged past its limits the layout's number goes on while the node stops there. */
const drawn = (n) => (n.size?.px === undefined ? 0 : Math.min(n.max ?? Infinity, Math.max(n.min ?? 0, n.size.px)));
/** What lies around the main window's tabs, from the layout: panels, padding, gaps and the pane's border. */
export function edges(root) {
  const find = (n) => (n?.content?.tab === "active" ? [n] : (n?.children ?? []).map(find).filter(Boolean).map((r) => [n, ...r])[0]);
  const path = find(root), out = { left: 0, right: 0, top: 0, bottom: 0 };
  if (!path) return null;
  path.forEach((node, i) => {
    const [y, x] = px(node.padding);
    out.left += x; out.right += x; out.top += y; out.bottom += y;
    const row = node.type === "row", next = path[i + 1];
    if (!next || (!row && node.type !== "column")) return;
    const kids = node.children.filter((c) => !c.hidden), at = kids.indexOf(next);
    kids.forEach((c, j) => { if (j !== at) out[row ? (j < at ? "left" : "right") : j < at ? "top" : "bottom"] += drawn(c) + (node.gap ?? 0); });
  });
  const line = path.at(-1).content?.pane?.border?.width ?? 0;
  for (const k of Object.keys(out)) out[k] += line;
  return out;
}

const measured = new Map(); // where the pointer found the pane, by everything that can move it
const keyOf = (view, size, at) => JSON.stringify([at?.tab, view, Math.round(size?.width ?? 0), Math.round(size?.height ?? 0), edges(layout())]);
export function note(view, bounds, at) { measured.set(keyOf(view, bounds, at), { x: bounds.x, y: bounds.y }); }

/** The slot in the window: from the layout when the pane is alone in its tab, else as the pointer measured it; or null. */
export function rectOf(view, size, at) {
  if (!view || !(size?.width > 0) || !(size?.height > 0)) return null;
  const box = (x, y) => ({ x: Math.round(x), y: Math.round(y), width: Math.round(size.width), height: Math.round(size.height) });
  const e = edges(layout()), found = e && placed(view, size, e, alone(at));
  if (found) return box(...found);
  const seen = measured.get(keyOf(view, size, at)); // a split tab: only the pointer knows
  return seen ? box(seen.x, seen.y) : null;
}
const alone = (at) => Boolean(at?.tab) && panes().filter((p) => p.tab === at.tab).length === 1;
let slack = 1; // px between the panels' sizes and where the pane begins (the line beside the sidebar)
/** Its corner, or null when it can't be told. The panel on the right may be drawn narrower than the layout says, in a
 *  small window: then a pane alone in its tab is placed from the left, where the sidebar has a fixed width. */
export function placed(view, size, e, only) {
  const right = view.width - e.right - size.width, y = view.height - e.bottom - size.height;
  if (Math.abs(y - e.top) > 60) return null;
  if (Math.abs(right - e.left) <= 3) { slack = right - e.left; return [right, y]; }
  return only && e.left + slack + size.width <= view.width ? [e.left + slack, y] : null;
}

const BESIDE = "cockpit.web.beside"; // the menu that stays in the sidebar: {mod, id, at} (workdeck-agents/beside.js)
const GHOST = "workdeck-panel-ghost"; // the sliding side panel: it says itself how long it takes
const REST = 300; // ms without a change before the page comes back
/** Whether a pane that had the size `was` ({width, height, at}) is being dragged: one change is a jump, the next soon after a drag. */
export const dragging = (was, now, at) => Boolean(was) && at - was.at < 250 && (was.width !== now.width || was.height !== now.height);
/** The page's own window can't keep up with an edge that is dragged: its picture stands in for it until that rests. */
export function hold(at) { if ((shared("cockpit.web.hold") ?? 0) < at + REST) setShared("cockpit.web.hold", at + REST); }
export const sliding = () => (shared("cockpit.web.hold") ?? 0) > Date.now();
/** Whether one of the open popups may lie over the page: any but the one that stays beside it. */
export function overPage(open, now = Date.now()) {
  const beside = shared(BESIDE), at = beside ? open.indexOf(beside.mod) : -1;
  if (beside && at < 0 && now - beside.at > 1500) setShared(BESIDE, null);
  return open.some((x, i) => i !== at && x !== GHOST);
}
/** A click in the page closes that menu, as one in Herdr would: the page's window has the click, not Herdr. */
let wasActive = false;
export function leaveMenu(pressed = false) {
  const active = herdrWindow()?.active === true, left = pressed || (wasActive && !active);
  wasActive = active;
  const beside = left ? shared(BESIDE) : null;
  if (!beside) return;
  setShared(BESIDE, null);
  try { closeOverlay(beside.id); } catch { run("overlay.close"); }
}

/** Whether a popup of Herdr's is open: the browser is a window above it and has to step aside. Asked only while it shows. */
const pop = { open: false, at: 0, busy: false };
export function popupOpen(ask) {
  if (!ask) pop.open = false;
  else if (!pop.busy && Date.now() - pop.at > (pop.open ? 150 : 400)) {
    pop.busy = true;
    exec("env", [`HERDR_APP_HOME=${appHome()}`, `${home()}/.local/bin/herdr-app`, "status"], { timeout: 3000 })
      .then((r) => { pop.open = overPage(JSON.parse(r.stdout).overlays); }, () => {}).catch(() => {}).finally(() => { pop.busy = false; pop.at = Date.now(); });
  }
  return pop.open;
}
