// A changed copy of herdbook-agents: it also lists the subagents OpenCode and Kilo Code run inside
// themselves (own.js), below their agent. A click shows one as a terminal in its agent's window (view.js),
// a right-click its history (workdeck-subagents).
// It is the tab list ("Tabs"): "+" opens a tab, "×" on a row closes one; the top bar has no tabs (workdeck-topbar).
// It lists only the selected workspace (and pinned agents); workdeck-spaces shows how the others are doing.
// Sidebar "Agents" panel (`herdbook-agents`):
// - "Grouped by workspace": full Workspace -> Tab -> Pane graphical tree (including shells,
//   editors, mod panes, agents, and sub-agents) in fixed structural/split order so drag-and-drop
//   placements stay put, with hover `+` quick-actions on Workspace headers and Tab frames.
// - "Priority": status-reporting agents ordered by urgency (Needs you -> Done -> Working -> Idle).
// Supports both Native Herdr drag (Route 1) and Pure-JS shared-state drag on official Herdr (Route 2),
// and reads custom pane names from `labels["pane-name"] || pane.name || agent.pane_name`.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, appHome, readTextFile } from "herdr";
import * as herdrAll from "herdr";
import { askOwn, ownRows } from "./own.js";
import { WORD } from "./own-rows.js";
import { designOf, diagramOf, drawingOf } from "./design.js";
import { openBeside } from "./beside.js";
import { Motion, TIME } from "./motion.js";
import { PINS, pinsOf, toggled, pinnedFirst } from "./pins.js";
import { view, viewed, leave, tidy, history, LABEL as VIEW } from "./view.js";
import {
  frameName,
  tabPaneNames,
  cleanTitle,
  stepTabGroupCounts,
  createTreeOrderState,
  stepWorkspaceTree,
  applyManualDropToTreeOrder,
  effectivePaneStatus,
} from "./groups.js";
import {
  pointInBounds,
  activeDrag,
  startModDrag,
  cancelModDrag,
  clearJsDrag,
  reportDragTarget,
  trackDragMove,
  isJsTarget,
  finishJsDrag,
  recentlyDragged,
  createScrollState,
  recordDragAnchor,
  recordHoverIndex,
  resetScrollAnchor,
  autoScrollOnDrag,
} from "./drag.js";

const installed = (name) => readTextFile(`${appHome()}/mods/${name}/mod.json`).then((s) => s !== null, () => false);

const LABEL = "pane-name";
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Never narrower than its minimum: dragged past it, the size goes on while the sidebar stops there.
const ownWindow = () => Boolean(shared("space.windows")?.only);
// Over a space's page (workdeck-space-page) a click here opens the terminal, also of the tab that is in front already. Of a
// space with a window of its own, it opens there.
function leavePage() {
  if (!shared("space.page")) return;
  setShared("space.page", null);
  run("layout.show", { id: "work-body" }); run("layout.hide", { id: "space-page" });
}
function show(pane) {
  const page = shared("space.page");
  if (page && (shared("space.windows")?.ids ?? []).includes(page.space)) return run(`workdeck-spaces.go:${page.space}:${pane}`);
  leavePage();
  run("pane.focus", { pane });
}
const narrow = () => { const bar = find(layout(), "sidebar"); return Math.max(bar?.min ?? 0, bar?.size?.px ?? Infinity) < 160; };

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

function title(tab, l) {
  const prog = l?.program?.name;
  const live = cleanTitle(l?.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};

const SORTS = [
  { id: "grouped", label: "Grouped by workspace", icon: "layers" },
  { id: "priority", label: "Priority", icon: "clock" },
];
// Always the tabs: "Priority" leaves out windows without an agent, and the tabs are listed nowhere else.
const sortOf = () => SORTS[0];
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Agents extends View {
  motion = new Motion();
  init(_props, cx) {
    if (props()?.sortMenu) return;
    this.scroll = ScrollHandle.new();
    this.scrollState = createScrollState();
    this.lastSelfActionAt = 0;
    this.folded = new Set();
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    try { this.groupsFolded = new Set(JSON.parse(localStorage.getItem("groupsFolded") ?? "[]")); } catch { this.groupsFolded = new Set(); }
    try { this.spacesFolded = new Set(JSON.parse(localStorage.getItem("spacesFolded") ?? "[]")); } catch { this.spacesFolded = new Set(); }
    // Pane count per tab (a group that shrinks to one pane dissolves) and the order the grouped
    // view shows (status changes lift pane -> group -> workspace).
    try { this.tabPaneCounts = JSON.parse(localStorage.getItem("tabPaneCounts") ?? "{}"); } catch { this.tabPaneCounts = {}; }
    if (!this.tabPaneCounts || typeof this.tabPaneCounts !== "object" || Array.isArray(this.tabPaneCounts)) this.tabPaneCounts = {};
    this.dissolvingTabs = new Set();
    try { this.treeOrder = createTreeOrderState(JSON.parse(localStorage.getItem("treeOrder") ?? "null")); } catch { this.treeOrder = createTreeOrderState(); }
    this.observedDrag = null;
    this.lastSidebarTarget = null;
    this.lastPointerPos = null;
    this.hasMenu = false;
    this.hasRename = false;
    this.hasLaunchMenu = false;
    if (typeof herdrAll.checking === "function" && herdrAll.checking()) return;
    clearJsDrag(herdrAll);
    cx.timer.after(4000, () => tidy());
    cx.spawn(async (cx) => {
      const [menu, rename, launch] = await Promise.all([
        installed("workdeck-menu"),
        installed("workdeck-rename"),
        installed("launch-menu"),
      ]);
      this.hasMenu = menu;
      this.hasRename = rename;
      this.hasLaunchMenu = launch;
      cx.notify();
    });
    cx.timer.every(30000, (cx) => cx.notify());
    cx.timer.every(1000, (cx) => { if (!narrow()) askOwn(cx, () => cx.notify()); });
  }

  notePress(e, rowIndex, now = Date.now()) {
    this.lastSelfActionAt = now;
    recordDragAnchor(this.scrollState, e, rowIndex, now);
  }

  // Reports a drop target and remembers it, so a drop in this list can fix the order shown.
  noteDragTarget(e, target, now = Date.now()) {
    this.lastPointerPos = e?.position ?? this.lastPointerPos;
    if (e?.bounds && target && activeDrag(herdrAll, now)) {
      this.lastSidebarTarget = { target, bounds: { x: e.bounds.x, y: e.bounds.y, width: e.bounds.width, height: e.bounds.height }, at: now };
    }
    reportDragTarget(herdrAll, e, target, now);
  }

  menu(tab, target, event) {
    this.lastSelfActionAt = Date.now();
    if (this.hasMenu) openBeside({ mod: "workdeck-menu", kind: "popup", width: 228, height: 320, props: { tab, target } }, event);
  }

  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
    setShared("agents.since", Object.fromEntries(list.map((a) => [a.address, this.changed[a.address]]))); // workdeck-space-page shows the times
  }

  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(addr) {
    return (addr && this.changed[addr]?.at) ?? 0;
  }

  rank(a) {
    return RANK[a.status] ?? 0;
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex()
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("View"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .hover((el) => el.bg(t.hover))
        .on_click(() => {
          setShared("agents.sort", s.id);
          closeOverlay(props().overlay);
        })
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents without their own pane (kept sub-agents already appear as real panes in their tab).
  tree(all, addr, panesByAddr, keepKept = false, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live" && (keepKept || !panesByAddr.has(k.address)));
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, panesByAddr, keepKept, [...lead, last ? "" : "│"]),
      ];
    });
  }

  // Herdr's sub-agents, then the ones the agent runs inside itself.
  kids(all, addr, panesByAddr, keepKept) {
    const own = ownRows(addr).map((s) => ({ ...s, parent: addr, pane: panesByAddr.get(addr)?.pane ?? null }));
    // The terminal that shows one of them isn't another sub-agent.
    const subs = this.tree(all.filter((k) => !k.labels?.[VIEW]), addr, panesByAddr, keepKept);
    if (!own.length) return subs;
    return [...subs.map((s) => (s.lines[0] === "└" ? { ...s, lines: ["├", ...s.lines.slice(1)] } : s.lines[0] === "" ? { ...s, lines: ["│", ...s.lines.slice(1)] } : s)), ...own];
  }

  // One card per subagent: its task, then its mode, how it is doing and how long it took.
  ownRow(t, s) {
    const on = !s.more && viewed()?.id === s.open.pick;
    const card = v_flex().id(`own-${s.t.address}`).ml(6).mr(2).mt(4).mb(1).px(9).rounded(8).flex_none()
      .bg(t.chrome) // solid: cards pass each other when their order changes
      .border_1().border_color(on ? t.accent : t.border).cursor_pointer().tooltip(s.tip)
      .when(on, (el) => el.bg(t.raised)).hover((el) => el.bg(t.hover))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); history(s.open); })
      .on_mouse_down("left", (_e, cx) => { this.lastSelfActionAt = Date.now(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.lastSelfActionAt = Date.now();
        leavePage();
        cx.spawn((cx) => view(cx, s, s.pane, s.parent));
      });
    if (s.more) return card.h(26).items_center().justify_center().text_size(11.5).text_color(t.muted).child(s.title);
    const doing = (state) => {
      const color = { running: t.working, completed: t.done, failed: t.blocked }[state] ?? t.dim;
      const mark = state === "running" ? svg("mods/workspace-chrome/spinner.svg").spin(900)
        : svg(`mods/workspace-chrome/${{ completed: "circle-check", failed: "x" }[state] ?? "minus"}.svg`);
      return h_flex().gap(5).items_center().child(mark.size(12).flex_none().text_color(color)).child(div().text_color(color).child(WORD[state] ?? ""));
    };
    return card.py(7).gap(5)
      .child(h_flex().w_full().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(s.title))
        .child(div().flex_none().max_w(76).truncate().px(5).rounded(4).bg(t.foreground + "14").text_size(10.5).text_color(t.muted).child(s.mode)))
      .child(h_flex().w_full().gap(5).items_center().text_size(11)
        .child(div().flex_1().min_w(0).overflow_hidden().child(this.motion.slide(`doing-${s.t.address}`, s.state, 16, doing)))
        .child(div().flex_none().text_color(t.dim).child(s.took)));
  }

  subRow(t, s, shown, compact, dragNow, panesNow, agentByAddr, rowIndex) {
    if (s.open) return this.ownRow(t, s);
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    const ownPaneObj = panesNow.find((p) => p.terminal === k.address) ?? null;
    const ownPane = ownPaneObj?.pane ?? null;
    const subAg = agentByAddr.get(k.address);
    const name = k.labels?.[LABEL] || ownPaneObj?.name || subAg?.pane_name || k.name || k.template || k.program?.name || k.address;
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(39)
      .pr(8)
      .rounded(8)
      .h(26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .when(dragNow?.terminal === k.address, (el) => el.opacity(0.55))
      .hover((el) => el.bg(t.hover))
      .on_mouse_down("left", (e) => {
        this.notePress(e, rowIndex);
        startModDrag(herdrAll, { kind: "agent", pane: ownPane, terminal: k.address, label: name, x: e.position.x, y: e.position.y });
      })
      .on_mouse_move((e) => {
        recordHoverIndex(this.scrollState, rowIndex);
        trackDragMove(herdrAll, e);
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.menu("agent", { pane: ownPane, terminal: k.address, space: null, sub: true, isAgent: true }, _e);
      })
      .on_click(() => {
        this.lastSelfActionAt = Date.now();
        if (recentlyDragged()) return;
        if (ownPane) show(ownPane);
        else this.peek(k.address);
      })
      .children(s.lines.map((l) => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), (el) => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(name))
      .child(this.status(t, { status: st }, compact));
  }

  status(t, a, compact = false) {
    // A space's own window (workdeck-spaces/own.sh) has a dot for each.
    if (ownWindow()) return div().size(8).flex_none().rounded(4).bg({ blocked: t.blocked, working: t.working, done: t.done }[a?.status] ?? t.dim);
    if (!a?.status) return div().size(7).mx(3).flex_none();
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  foldBadge(t, addr, subs) {
    const sts = subs.map((s) => kidStatus(s.t, this.listed));
    const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
    const open = !this.folded.has(addr);
    return div()
      .id(`fold-${addr}`)
      .h(18)
      .px(3)
      .gap(3)
      .flex()
      .items_center()
      .rounded(4)
      .text_size(11)
      .text_color(open ? t.dim : (t[top] ?? t.dim))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        open ? this.folded.add(addr) : this.folded.delete(addr);
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
      .when(!open, (el) => el.child(String(subs.reduce((n, s) => n + (s.more ?? 1), 0))));
  }

  pinButton(t, addr, isPinned) {
    return div()
      .id(`pin-${addr}`)
      .flex_none()
      .p(2)
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(isPinned ? "Unpin" : "Pin to the top")
      .on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("terminal.pin", { terminal: addr, pinned: !isPinned });
        this.hovered = null;
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
  }

  // Pins a whole tab, whatever is in it (pins.js).
  tabPin(t, id, on) {
    return div().id(`tab-pin-${id}`).size(17).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim).cursor_pointer()
      .tooltip(on ? "Unpin tab" : "Pin tab to the top").hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.lastSelfActionAt = Date.now(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.lastSelfActionAt = Date.now();
        this.hovered = null;
        setShared(PINS, toggled(shared(PINS), id, spaces()));
        cx.notify();
      })
      .child(svg(`mods/workspace-chrome/${on ? "pin-off" : "pin"}.svg`).size(12));
  }
  pinMark(t, id) {
    return div().id(`tab-pinned-${id}`).flex_none().text_color(t.accent).tooltip("Pinned").child(svg("mods/workspace-chrome/pin.svg").size(11));
  }

  closeButton(t, id, tip, action) {
    return div().id(id).size(17).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim).tooltip(tip)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.lastSelfActionAt = Date.now(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => { cx.stop_propagation(); this.lastSelfActionAt = Date.now(); action(); })
      .child(svg("mods/workspace-chrome/x.svg").size(12));
  }

  // The menu for a new terminal, agent or DB Explorer tab.
  newTab(t, id) {
    return div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.muted).tooltip("New tab")
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (e, cx) => { this.plusAt = e.bounds ? { position: { x: e.bounds.x, y: e.bounds.y + e.bounds.height + 4 } } : e; cancelModDrag(herdrAll, cx); }) // under the button, not at the pointer
      .on_click(() => { this.lastSelfActionAt = Date.now(); openBeside({ mod: "workdeck-new-menu", kind: "popup", width: 240, height: 512 }, this.plusAt); })
      .child(svg("mods/workspace-chrome/plus.svg").size(14));
  }

  plusButton(t, id, tip, action, size = 18) {
    return div()
      .id(id)
      .flex_none()
      .size(size)
      .rounded(4)
      .flex()
      .items_center()
      .justify_center()
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.raised).text_color(t.foreground))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => { this.lastSelfActionAt = Date.now(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.lastSelfActionAt = Date.now();
        if (!recentlyDragged()) action();
      })
      .child(svg("mods/workspace-chrome/plus.svg").size(11));
  }

  render(cx) {
    this.motion.begin(typeof herdrAll.checking === "function" && herdrAll.checking());
    const drawn = this.draw();
    this.motion.end(cx);
    return drawn;
  }
  draw() {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    const collapsed = narrow();
    const sort = sortOf();
    const byPriority = sort.id === "priority";
    const now = Date.now();
    const dragNow = activeDrag(herdrAll, now);
    const hasPaneRename = (herdrAll.commands?.() ?? []).some((c) => c.name === "pane.rename");

    const rawAgents = agents();
    this.listed = new Map(rawAgents.map((a) => [a.address, a.status]));
    const agentByAddr = new Map(rawAgents.map((a) => [a.address, a]));
    const agentByPane = new Map(rawAgents.map((a) => [a.pane, a]));
    const all = terminals();
    this.migratePins(all);
    this.track(rawAgents, now);
    const shown = focused()?.agent;
    const focusedPane = focused()?.pane ?? null;
    let focusedRowAt = -1, nothing = false;
    const panesNow = panes().map((p) => {
      const ag = (p.terminal && agentByAddr.get(p.terminal)) || agentByPane.get(p.pane);
      return ag?.pane_name && !p.pane_name ? { ...p, pane_name: ag.pane_name } : p;
    });
    const panesById = new Map(panesNow.map((p) => [p.pane, p]));
    const panesByAddr = new Map(panesNow.filter((p) => p.terminal).map((p) => [p.terminal, p]));
    const spacesNow = spaces();
    const named = new Map(all.filter((k) => k.labels?.[LABEL]).map((k) => [k.address, k.labels[LABEL]]));
    const isChecking = typeof herdrAll.checking === "function" && herdrAll.checking();

    // A group that shrank from several panes to one is a group no more: unfold it and clear its name.
    const grpStep = stepTabGroupCounts(this.tabPaneCounts, spacesNow, panesNow);
    this.tabPaneCounts = grpStep.nextCounts;
    if (!isChecking && grpStep.changed) localStorage.setItem("tabPaneCounts", JSON.stringify(this.tabPaneCounts));
    const liveTabs = new Map(spacesNow.flatMap((s) => s.tabs ?? []).map((tb) => [tb.id, tb]));
    for (const id of [...this.dissolvingTabs]) {
      const tb = liveTabs.get(id);
      if (!tb || !frameName(tb, panesNow)) this.dissolvingTabs.delete(id);
    }
    const unfold = new Set(grpStep.unfoldTabIds);
    const staleFolds = [...this.groupsFolded].filter((id) => unfold.has(id) || (liveTabs.size && !liveTabs.has(id) && !String(id).includes("/")));
    if (staleFolds.length) {
      for (const id of staleFolds) this.groupsFolded.delete(id);
      if (!isChecking) localStorage.setItem("groupsFolded", JSON.stringify([...this.groupsFolded]));
    }
    if (!isChecking) {
      for (const id of grpStep.dissolveTabIds) {
        if (this.dissolvingTabs.has(id)) continue;
        // One window does it: a space's own (workdeck-spaces/own.sh), else the main one. Both at once would collide.
        const at = shared("space.windows"), home = spacesNow.find((x) => (x.tabs ?? []).some((y) => y.id === id))?.id;
        if (at?.only ? at.only !== home : at?.ids?.includes(home)) continue;
        this.dissolvingTabs.add(id);
        run("tab.rename", { id, name: "" });
      }
    }

    // A drop made in this list puts the item where it was dropped in the order shown.
    if (dragNow) {
      this.observedDrag = { kind: dragNow.kind, space: dragNow.space, tab: dragNow.tab, pane: dragNow.pane, terminal: dragNow.terminal };
    } else if (this.observedDrag) {
      const last = this.lastSidebarTarget;
      if (last && now - last.at < 800 && (!this.lastPointerPos || pointInBounds(this.lastPointerPos, last.bounds))) {
        applyManualDropToTreeOrder(this.treeOrder, this.observedDrag, last.target, panesNow);
      }
      this.observedDrag = null;
      this.lastSidebarTarget = null;
    }

    const spaceColors = shared("space.colors") ?? {};
    const spaceFill = (id) => {
      const c = spaceColors[id] ?? "ansi6";
      return c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
    };

    let rows = [];
    // Only the selected workspace. The keyboard order (setAgentOrder) and the saved order keep them all.
    const here = spacesNow.find((s) => s.active)?.id ?? null;
    const isHere = (id) => here === null || id === here;

    if (byPriority) {
      // --- Priority View: status-reporting agents by urgency ---
      const nested = new Set(collapsed ? [] : rawAgents.flatMap((a) => this.tree(all, a.address, panesByAddr, true).map((s) => s.t.address)));
      let list = rawAgents.filter((a) => a.pinned || !nested.has(a.address));
      const tabCounts = new Map();
      for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
      const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address, panesByAddr, true).map((s) => RANK[kidStatus(s.t, this.listed)] ?? 0))]));
      const rankOf = (a) => urgency.get(a.address);
      list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y.address) - this.since(x.address) || y.seq - x.seq);
      const pinned = list.filter((a) => a.pinned);
      let rest = list.filter((a) => !a.pinned);
      setAgentOrder([...pinned, ...rest].map((a) => a.address));
      rest = rest.filter((a) => isHere(a.space));
      list = [...pinned, ...rest];
      nothing = !list.length;

      const leads = leadPanes(panesNow);
      const tabs = new Map(spacesNow.flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
      const labels = new Map(list.map((a) => {
        const paneObj = panesById.get(a.pane) ?? panesByAddr.get(a.address);
        const custom = named.get(a.address) || paneObj?.name || a.pane_name;
        if (custom) return [a.address, custom];
        const tab = tabs.get(a.tab);
        const many = tabCounts.get(a.tab) > 1 || tab?.panes > 1 || Boolean(tab && frameName(tab, panesNow));
        return [a.address, tab ? title(many ? { ...tab, named: false, name: a.program?.name || tab.name } : tab, many ? a : leads.get(a.tab)) : (a.title || a.program?.name || "")];
      }));
      const label = (a) => labels.get(a.address);
      const detail = new Map(list.map((a) => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
      const seen = {};
      for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
      for (const a of list) if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));

      const prioRow = (a, i, subs, rIdx) => {
        if (a.pane === focusedPane) focusedRowAt = rIdx;
        const pic = icon(a.program, 16, t.foreground);
        const more = detail.get(a.address);
        const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
        const isDragging = dragNow?.terminal === a.address || dragNow?.pane === a.pane;
        const targetKey = `row-${a.pane}`;
        const targeted = isJsTarget(herdrAll, targetKey, now);
        const start = (e) => {
          this.notePress(e, rIdx, now);
          startModDrag(herdrAll, { kind: "agent", pane: a.pane, terminal: a.address, label: `${a.program?.name || "Agent"} · ${label(a) || a.address}`, x: e.position.x, y: e.position.y }, now);
        };
        const move = (e) => {
          recordHoverIndex(this.scrollState, rIdx, now);
          if (a.pane) reportDragTarget(herdrAll, e, { type: "group", key: targetKey, tab: a.tab, pane: a.pane, name: label(a) || a.program?.name || "pane" }, now);
        };
        const openMenu = (_e, cx) => {
          cx.stop_propagation();
          this.menu("agent", { pane: a.pane, terminal: a.address, space: a.space, pinned: a.pinned, isAgent: true }, _e);
        };
        if (collapsed) {
          return h_flex().id(`ag-${a.address}`).h(26).px(8).flex_none().items_center().gap(4)
            .tooltip(`${a.space_name || "Space"} · ${label(a) || a.program?.name || a.address}`)
            .when(isDragging, (el) => el.opacity(0.55))
            .when(targeted, (el) => el.border_1().border_color(t.accent))
            .hover((s) => s.bg(t.hover))
            .on_mouse_down("left", start).on_mouse_move(move).on_mouse_down("right", openMenu)
            .on_click(() => { this.lastSelfActionAt = Date.now(); if (!recentlyDragged()) show(a.pane); })
            .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(t.muted).child(String(i + 1)))
            .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));
        }
        const when = this.since(a.address);
        const idle = a.status === "idle" && !a.focused;
        const isPinned = a.pinned;
        return h_flex().id(`ag-${a.address}`).px(8).h(30).flex_none().rounded(8).items_center().gap(9)
          .when(a.focused, (el) => el.bg(t.selected))
          .when(targeted, (el) => el.border_1().border_color(t.accent).bg(t.hover))
          .cursor_pointer().hover((s) => s.bg(t.hover))
          .on_hover((on, cx) => {
            if (on) { this.hovered = a.address; recordHoverIndex(this.scrollState, rIdx); }
            else if (this.hovered === a.address) this.hovered = null;
            cx.notify();
          })
          .when(isDragging, (el) => el.opacity(0.55))
          .on_mouse_down("left", start).on_mouse_move(move).on_mouse_down("right", openMenu)
          .on_click((e) => {
            this.lastSelfActionAt = Date.now();
            if (recentlyDragged()) return;
            leave(a.pane);
            if (e.click_count === 2) {
              if (this.hasRename) openOverlay({ mod: "workdeck-rename", kind: "dialog", width: 380, props: { target: { pane: a.pane, terminal: a.address } } });
              else if (hasPaneRename && a.pane) run("pane.rename", { pane: a.pane });
              else show(a.pane);
            } else {
              show(a.pane);
            }
          })
          .when(Boolean(pic), (el) => el.child(div().id(`agent-fold-${a.address}`)
            .when(subs.length > 0, (el) => el.on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx)).on_click((_e, cx) => {
              cx.stop_propagation();
              this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
              cx.notify();
            })).child(pic)))
          .child(h_flex().flex_1().min_w(0).gap(5).items_center()
            .child(div().min_w(0).max_w(more ? 120 : 200).truncate().text_color(idle ? t.muted : t.foreground).child(a.space_name || label(a)))
            .when(Boolean(more), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`\u00b7 ${more}`))))
          .when(Boolean(machine), (el) => el.child(div().text_size(10).text_color(t.dim).child(machine)))
          .when(subs.length > 0, (el) => el.child(this.foldBadge(t, a.address, subs)))
          .when(!dragNow && this.hovered === a.address, (el) => el.child(this.pinButton(t, a.address, isPinned)))
          .when(this.hovered !== a.address && Boolean(when), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
          .child(this.status(t, a, !isPinned));
      };

      const withKids = (a, i) => {
        const subs = collapsed ? [] : this.kids(all, a.address, panesByAddr, true);
        const rIdx = rows.length;
        const r = prioRow(a, i, subs, rIdx);
        if (this.folded.has(a.address)) return [r];
        return [r, ...subs.map((s, si) => this.subRow(t, s, shown, true, dragNow, panesNow, agentByAddr, rIdx + 1 + si))];
      };

      const sections = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
      for (const a of rest) {
        const r = rankOf(a) || RANK.idle;
        const id = `sec-${r}`;
        if (sections.at(-1)?.id === id) sections.at(-1).members.push(a);
        else sections.push({ id, label: SECTION[r], status: SECTION_STATUS[r], members: [a] });
      }
      const secHeader = (g) => {
        const open = !this.folded.has(g.id);
        return h_flex().id(g.id).px(8).pt(8).h(30).flex_none().gap(6).items_center().text_size(11).font_medium().cursor_pointer()
          .hover((s) => s.text_color(t.foreground))
          .on_click((_e, cx) => { open ? this.folded.add(g.id) : this.folded.delete(g.id); cx.notify(); })
          .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
          .child(div().text_color(t.dim).child(String(g.members.length)))
          .child(div().flex_1())
          .when(!open, (el) => el.child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
      };

      if (collapsed) {
        rows = list.flatMap(withKids);
      } else {
        for (const g of sections) {
          rows.push(secHeader(g));
          if (!this.folded.has(g.id)) g.members.forEach((a, i) => rows.push(...withKids(a, i)));
        }
      }
    } else {
      // --- Grouped by workspace: Full Workspace -> Tab -> Pane graphical tree ---
      // Status changes lift the pane in its group, the group in its workspace, the workspace in the list.
      const getPaneStatus = (p) => {
        if (!p.terminal) return p.status ?? null;
        const subs = collapsed ? [] : this.tree(all, p.terminal, panesByAddr, false).map((s) => kidStatus(s.t, this.listed));
        return effectivePaneStatus(p, this.listed, subs);
      };
      const treeStep = stepWorkspaceTree(this.treeOrder, spacesNow, panesNow, getPaneStatus);
      this.treeOrder = treeStep.state;
      if (!isChecking && treeStep.dirty) localStorage.setItem("treeOrder", JSON.stringify(this.treeOrder));
      const pins = pinsOf(shared(PINS));
      const treeData = treeStep.tree.map((ws) => ({ ...ws, tabs: pinnedFirst(ws.tabs, pins) }));
      const orderedAgentAddrs = [];
      const pinnedAgents = rawAgents.filter((a) => a.pinned);
      for (const a of pinnedAgents) orderedAgentAddrs.push(a.address);
      for (const ws of treeData) {
        for (const tb of ws.tabs) {
          for (const p of tb.panes) {
            if (p.terminal && this.listed.has(p.terminal) && !orderedAgentAddrs.includes(p.terminal)) {
              orderedAgentAddrs.push(p.terminal);
            }
          }
        }
      }
      setAgentOrder(orderedAgentAddrs);

      const toggleGroup = (id, cx) => {
        this.groupsFolded.has(id) ? this.groupsFolded.delete(id) : this.groupsFolded.add(id);
        localStorage.setItem("groupsFolded", JSON.stringify([...this.groupsFolded]));
        cx.notify();
      };

      const toggleSpace = (id, cx) => {
        this.spacesFolded.has(id) ? this.spacesFolded.delete(id) : this.spacesFolded.add(id);
        localStorage.setItem("spacesFolded", JSON.stringify([...this.spacesFolded]));
        cx.notify();
      };

      let compactIndex = 0;

      const paneRow = (p, tab, space, nameMap, rIdx, headed = false) => {
        if (p.pane === focusedPane) focusedRowAt = rIdx;
        const asks = (shared("workdeck-asks.list") ?? []).some((a) => a.pane === p.pane && !(shared("workdeck-asks.gone") ?? []).includes(a.id));
        const tabPinned = pins.includes(tab.id);
        const addr = p.terminal ?? null;
        const ag = (addr && agentByAddr.get(addr)) || agentByPane.get(p.pane) || null;
        const subs = !collapsed && addr ? this.kids(all, addr, panesByAddr, false) : [];
        const web = p.mod === "cockpit-browser" ? shared("cockpit.web.titles")?.[p.pane] ?? {} : null; // a page of the browser
        const fig = web?.url ? designOf(web) : null, drawn = web?.url ? drawingOf(web) : null, plan = web?.url ? diagramOf(web) : null; // a design in FigCraft, a drawing, a diagram
        const db = p.mod === "workdeck-db-explorer" ? shared("workdeck-db-explorer.top")?.[p.pane] ?? {} : null;
        const kube = p.mod === "kube" ? shared("kube.top")?.[p.pane] ?? {} : null;
        const tests = p.mod === "workdeck-tests";
        const diff = p.mod === "git-diff" ? shared("git-diff.shown")?.[tab.id]?.path : p.mod === "better-changes" ? shared("better-changes.diff-tabs")?.[space.id]?.selection?.path : null;
        const noFile = p.mod === "file-editor" && !shared("file-editor.shown")?.[tab.id];
        const rowName = tests ? "Tests" : p.mod === "workdeck-setup-check" ? "Setup check" : noFile ? "Files" : diff ? `${diff.split("/").pop()} (diff)` : kube ? (kube.logs ? `Logs ${kube.logs}` : kube.cluster || "Kubernetes") : db ? db.table || db.path?.at(-1) || "DB Explorer" : fig ? fig.name : drawn ? drawn.name : plan ? plan.name : web ? web.title || web.url || "New page" : nameMap.get(p.pane) ?? (p.title || p.program?.name || p.mod || "Pane");
        const pic = icon(p.program, 15, ag || p.focused ? t.foreground : t.muted)
          ?? (p.mod ? svg(p.mod === "workdeck-setup-check" ? "mods/workspace-chrome/circle-check.svg" : kube ? "mods/kube/icons/kube.svg" : db ? "mods/workdeck-db-explorer/icons-database.svg" : tests ? "mods/workdeck-tests/icons/tests.svg" : fig ? "mods/workdeck-agents/design.svg" : drawn ? "mods/workdeck-agents/drawing.svg" : plan ? "mods/workdeck-agents/diagram.svg" : web ? "mods/cockpit-browser/icons/globe.svg" : noFile ? "mods/workspace-chrome/folder.svg" : p.mod === "file-editor" ? "mods/workspace-chrome/file-text.svg" : p.mod === "git-diff" || p.mod === "better-changes" ? "mods/workspace-chrome/git-compare.svg" : "mods/workspace-chrome/square.svg").size(14).flex_none().text_color(t.muted) : null);
        const machine = !space.machine && addr && addr.includes("/") ? addr.split("/")[0] : null;
        const isDragging = (addr && dragNow?.terminal === addr) || dragNow?.pane === p.pane;
        const targetKey = `row-${p.pane}`;
        const targeted = isJsTarget(herdrAll, targetKey, now);
        const start = (e) => {
          this.notePress(e, rIdx, now);
          startModDrag(herdrAll, {
            kind: ag ? "agent" : "pane",
            pane: p.pane,
            terminal: addr,
            label: `${p.program?.name || p.mod || "Pane"} · ${rowName}`,
            x: e.position.x,
            y: e.position.y,
          }, now);
        };
        const move = (e) => {
          recordHoverIndex(this.scrollState, rIdx, now);
          this.noteDragTarget(e, { type: "group", key: targetKey, tab: tab.id, pane: p.pane, name: rowName }, now);
        };
        const openMenu = (_e, cx) => {
          cx.stop_propagation();
          const pinTab = { id: tab.id, on: tabPinned };
          if (addr) this.menu("agent", { pane: p.pane, terminal: addr, space: space.id, pinned: Boolean(ag?.pinned), isAgent: Boolean(ag), pinTab }, _e);
          else this.menu("pane", { pane: p.pane, terminal: null, pinTab }, _e);
        };

        if (collapsed) {
          const n = ++compactIndex;
          return [
            h_flex().id(`pn-${p.pane}`).h(26).px(8).flex_none().items_center().gap(4)
              .tooltip(`${space.name || "Space"} · ${rowName}`)
              .when(p.focused, (el) => el.bg(t.selected))
              .when(isDragging, (el) => el.opacity(0.55))
              .when(targeted, (el) => el.border_1().border_color(t.accent))
              .hover((s) => s.bg(t.hover))
              .on_mouse_down("left", start).on_mouse_move(move).on_mouse_down("right", openMenu)
              .on_click(() => { this.lastSelfActionAt = Date.now(); if (!recentlyDragged()) show(p.pane); })
              .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(p.focused ? t.foreground : t.muted).child(String(n)))
              .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, ag ?? { status: p.status }, true))),
          ];
        }

        const when = this.since(addr);
        const dimText = !p.focused && (!ag || ag.status === "idle");
        const hoverId = `pn:${p.pane}`;
        const rowHovered = !dragNow && this.hovered === hoverId;
        const mainRow = h_flex()
          .id(`pn-${p.pane}`)
          .px(ownWindow() ? 10 : 8)
          .h(ownWindow() ? 38 : 29)
          .flex_none()
          .rounded(8)
          .items_center()
          .gap(8)
          .relative()
          .child(div().id(`pn-mark-${p.pane}`).absolute().inset_0().rounded(8).bg(t.selected).opacity(p.focused ? 1 : 0).transition("opacity", { duration: TIME, easing: "ease-out" }))
          .when(targeted, (el) => el.border_1().border_color(t.accent).bg(t.hover))
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_hover((on, cx) => {
            if (on) { this.hovered = hoverId; recordHoverIndex(this.scrollState, rIdx); }
            else if (this.hovered === hoverId) this.hovered = null;
            cx.notify();
          })
          .when(isDragging, (el) => el.opacity(0.55))
          .on_mouse_down("left", start)
          .on_mouse_move(move)
          .on_mouse_down("right", openMenu)
          .on_click((e) => {
            this.lastSelfActionAt = Date.now();
            if (recentlyDragged()) return;
            leave(p.pane);
            if (e.click_count === 2) {
              if ((addr || hasPaneRename) && this.hasRename) {
                openOverlay({ mod: "workdeck-rename", kind: "dialog", width: 380, props: { target: { pane: p.pane, terminal: addr } } });
              } else if (hasPaneRename) {
                run("pane.rename", { pane: p.pane });
              } else {
                show(p.pane);
              }
            } else {
              show(p.pane);
            }
          })
          .when(Boolean(pic), (el) => el.child(div().id(`pane-icon-${p.pane}`)
            .when(subs.length > 0 && Boolean(addr), (el) => el.on_mouse_down("left", (_e, cx) => { this.lastSelfActionAt = Date.now(); cancelModDrag(herdrAll, cx); }).on_click((_e, cx) => {
              cx.stop_propagation();
              this.lastSelfActionAt = Date.now();
              this.folded.has(addr) ? this.folded.delete(addr) : this.folded.add(addr);
              cx.notify();
            })).child(ownWindow() ? h_flex().size(20).items_center().justify_center().rounded(6).bg(t.foreground.slice(0, 7) + "1f").child(pic) : pic)))
          .child(div().flex_1().min_w(0).truncate().when(ownWindow() && p.focused, (el) => el.font_semibold()).text_color(dimText ? t.muted : t.foreground).child(rowName))
          .when(Boolean(machine), (el) => el.child(div().text_size(10).text_color(t.dim).child(machine)))
          .when(subs.length > 0 && Boolean(addr), (el) => el.child(this.foldBadge(t, addr, subs)))
          
          .when(!headed && rowHovered, (el) => el.child(this.tabPin(t, tab.id, tabPinned)))
          .when(!headed && !rowHovered && tabPinned, (el) => el.child(this.pinMark(t, tab.id)))
          .when(Boolean(ag) && !rowHovered && Boolean(when) && !ownWindow(), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
          .when(Boolean(ag || p.status || asks || ownWindow()), (el) => el.child(this.motion.slide(`status-${p.pane}`, asks ? "blocked" : (ag ?? p).status ?? "", 18, (status) => this.status(t, { status }, false), true)))
          .when(rowHovered && (headed || !tabPinned), (el) => el.child(headed ? this.closeButton(t, `pn-x-${p.pane}`, "Close window", () => run("pane.close", { pane: p.pane }))
            : this.closeButton(t, `pn-x-${p.pane}`, "Close tab", () => run("tab.close", { id: tab.id }))));

        if (!addr) return [mainRow];
        const kids = this.motion.fold(`subs-${addr}`, subs.length > 0 && !this.folded.has(addr), !this.motion.items.has(`card-${tab.id}`), () => {
          const keyOf = (s) => `sub-${addr}-${s.t.address}`;
          this.motion.column(`subs-of-${addr}`, subs.map(keyOf));
          return v_flex().children(subs.map((s) => {
            const row = this.subRow(t, s, shown, false, dragNow, panesNow, agentByAddr, rIdx);
            return s.open ? this.motion.place(keyOf(s), row) : row;
          }));
        });
        return kids ? [mainRow, kids] : [mainRow];
      };

      const tabFrame = (tab, space, inTab, splitInTab, rIdx) => {
        const tabPinned = pins.includes(tab.id);
        const name = frameName(tab, panesNow);
        const first = inTab[0] ?? null;
        // Only several panes make a group; one pane is a plain card even if its tab still has a name.
        const headed = inTab.length > 1;
        const shut = headed && this.groupsFolded.has(tab.id);
        const top = inTab.reduce((m, p) => {
          const st = (p.terminal && this.listed.get(p.terminal)) || p.status;
          return (RANK[st] ?? 0) > (RANK[m] ?? 0) ? st : m;
        }, null);
        const pics = inTab.map((p) => icon(p.program, 13, t.foreground)).filter(Boolean);
        const grpKey = `grp-${tab.id}`;
        const grpTargeted = isJsTarget(herdrAll, grpKey, now);
        const nameMap = tabPaneNames(splitInTab, named);
        if (shut && inTab.some((p) => p.pane === focusedPane)) focusedRowAt = rIdx;
        const body = shut ? [] : inTab.flatMap((p) => paneRow(p, tab, space, nameMap, rIdx, headed));
        const grpHoverKey = `grp:${tab.id}`;
        const grpHovered = !dragNow && this.hovered === grpHoverKey;

        const chevron = div().id(`grp-f-${tab.id}`).flex_none().p(1).rounded(4).text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(shut ? "Show panes" : "Fold panes")
          .on_mouse_down("left", (_e, cx) => { this.lastSelfActionAt = Date.now(); cancelModDrag(herdrAll, cx); })
          .on_click((_e, cx) => { cx.stop_propagation(); this.lastSelfActionAt = Date.now(); toggleGroup(tab.id, cx); })
          .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(11));

        return v_flex()
          .id(`grp-${tab.id}`)
          .flex_none()
          .p(2)
          .rounded(10)
          .bg(t.chrome)
          .border(grpTargeted ? 2 : 1)
          .border_color(grpTargeted ? t.accent : (ownWindow() ? (tab.active ? t.ansi6 : t.border) : tab.active && space.active ? spaceFill(space.id) + "a6" : spaceFill(space.id) + "59"))
          .when(grpTargeted, (el) => el.bg(t.accent + "14"))
          .when(headed, (el) => el.child(h_flex()
            .id(`grp-h-${tab.id}`)
            .h(shut ? 26 : 22)
            .px(6)
            .gap(5)
            .items_center()
            .rounded(6)
            .text_size(shut ? 12 : 10.8)
            .cursor_pointer()
            .when(shut && inTab.some((p) => p.focused), (el) => el.bg(t.selected))
            .text_color(name || shut ? t.foreground : t.dim)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_hover((on, cx) => {
              if (on) { this.hovered = grpHoverKey; recordHoverIndex(this.scrollState, rIdx); }
              else if (this.hovered === grpHoverKey) this.hovered = null;
              cx.notify();
            })
            .tooltip(name ? "Double-click to rename tab" : "Double-click to name this tab")
            .when(dragNow?.tab === tab.id, (el) => el.opacity(0.55))
            .on_mouse_down("left", (e) => {
              this.notePress(e, rIdx, now);
              startModDrag(herdrAll, { kind: "tab", tab: tab.id, label: name ?? `${inTab.length} panes`, x: e.position.x, y: e.position.y }, now);
            })
            .on_mouse_move((e) => {
              recordHoverIndex(this.scrollState, rIdx, now);
              this.noteDragTarget(e, { type: "group", key: grpKey, tab: tab.id, name: name ?? `${inTab.length} panes` }, now);
            })
            .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu("tab", { id: tab.id, space: space.id, pinTab: { id: tab.id, on: tabPinned } }, _e); })
            .on_click((e) => {
              this.lastSelfActionAt = Date.now();
              if (recentlyDragged()) return;
              if (e.click_count === 2) run("tab.rename", { id: tab.id });
              else if (first) show(first.pane);
              else { leavePage(); run("tab.select", { id: tab.id }); }
            })
            .child(chevron)
            .when(!shut, (el) => el.child(svg("mods/workspace-chrome/layers.svg").size(11).flex_none()))
            .when(shut, (el) => el.child(h_flex().flex_none().gap(3).items_center().children(pics)))
            .child(div().flex_1().min_w(0).truncate().when(Boolean(name), (el) => el.font_medium()).child(name ?? `${inTab.length} panes`))
            .when(grpHovered, (el) => el.child(this.plusButton(
              t,
              `grp-add-${tab.id}`,
              first ? "Split pane right" : "New pane",
              () => {
                if (first) run("pane.split", { direction: "right", pane: first.pane });
                else run("tab.new", { space: space.id });
              },
              16,
            )))
            .when(grpHovered, (el) => el.child(this.tabPin(t, tab.id, tabPinned)))
            .when(!grpHovered && tabPinned, (el) => el.child(this.pinMark(t, tab.id)))
            .when(grpHovered && !tabPinned, (el) => el.child(this.closeButton(t, `grp-x-${tab.id}`, "Close tab", () => run("tab.close", { id: tab.id }))))
            .when(!grpHovered && shut && inTab.length > 1, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(String(inTab.length))))
            .when(shut && Boolean(top), (el) => el.child(this.status(t, { status: top }, true)))))
          .when(!shut, (el) => el.children(body));
      };

      const gapRow = (spaceId, place, baseH, rIdx) => {
        const key = `gap-${spaceId}-${place.before ?? ""}-${place.after ?? ""}`;
        const targeted = isJsTarget(herdrAll, key, now);
        return h_flex()
          .id(key)
          .h(baseH)
          .flex_none()
          .items_center()
          .px(4)
          .on_mouse_move((e) => {
            recordHoverIndex(this.scrollState, rIdx, now);
            this.noteDragTarget(e, { type: "gap", key, space: spaceId, ...place }, now);
          })
          .when(targeted, (el) => el.child(div().w_full().h(3).rounded(2).bg(t.accent)));
      };

      // The file list beside an editor (workdeck-topbar/file-tab.js) is no window of its own: the tab is the file's.
      const alone = (list) => {
        const tree = list?.find((p) => p.mod === "file-explorer");
        if (!tree || !list.some((p) => p.mod === "file-editor")) return list;
        return list.filter((p) => p.mod !== "file-explorer").map((p) => (p.mod === "file-editor" && tree.focused ? { ...p, focused: true } : p));
      };
      const shownSpaces = treeData.filter((ws) => isHere(ws.space.id)).map((ws) => ({ ...ws, tabs: ws.tabs.map((tb) => ({ ...tb, panes: alone(tb.panes), splitPanes: alone(tb.splitPanes) })) }));
      if (collapsed) {
        for (const ws of shownSpaces) {
          for (const tb of ws.tabs) {
            const nameMap = tabPaneNames(tb.splitPanes, named);
            for (const p of tb.panes) {
              rows.push(...paneRow(p, tb.tab, ws.space, nameMap, rows.length, false));
            }
          }
        }
      } else {
        // Optional Pinned shortcut strip at the very top when agents are pinned.
        if (pinnedAgents.length > 0) {
          const pinOpen = !this.folded.has("pinned");
          rows.push(
            h_flex().id("pinned").px(8).pt(6).h(26).flex_none().gap(6).items_center().text_size(11).font_medium().cursor_pointer()
              .text_color(t.dim).hover((s) => s.text_color(t.foreground))
              .on_click((_e, cx) => { pinOpen ? this.folded.add("pinned") : this.folded.delete("pinned"); cx.notify(); })
              .child(div().child("Pinned"))
              .child(div().child(String(pinnedAgents.length)))
              .child(div().flex_1())
              .when(!pinOpen, (el) => el.child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim))),
          );
          if (pinOpen) {
            for (const a of pinnedAgents) {
              const p = panesById.get(a.pane);
              if (!p) continue;
              const nm = named.get(a.address) || p.name || a.pane_name || cleanTitle(a.title) || a.program?.name || a.address;
              rows.push(
                h_flex().id(`pin-row-${a.address}`).px(8).h(28).flex_none().rounded(8).items_center().gap(8)
                  .when(a.focused, (el) => el.bg(t.selected))
                  .cursor_pointer().hover((s) => s.bg(t.hover))
                  .on_click(() => show(a.pane))
                  .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu("agent", { pane: a.pane, terminal: a.address, space: a.space, pinned: true, isAgent: true }, _e); })
                  .when(Boolean(icon(a.program, 15, t.foreground)), (el) => el.child(icon(a.program, 15, t.foreground)))
                  .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(`${a.space_name} · ${nm}`))
                  .child(this.pinButton(t, a.address, true))
                  .child(this.status(t, a, false)),
              );
            }
          }
        }

        // No row for the workspace itself: the Spaces dropdown above names it.
        this.motion.scene(shownSpaces.map((ws) => ws.space.id).join());
        for (const ws of shownSpaces) {
          if (ws.tabs.length === 0) {
            rows.push(gapRow(ws.space.id, {}, 8, rows.length));
            continue;
          }
          this.motion.column(`cards-${ws.space.id}`, ws.tabs.map((tb) => `card-${tb.tab.id}`), 8);
          ws.tabs.forEach((tb, ti) => {
            if (ti === 0) rows.push(gapRow(ws.space.id, { before: tb.tab.id }, 6, rows.length));
            rows.push(this.motion.place(`card-${tb.tab.id}`, tabFrame(tb.tab, ws.space, tb.panes, tb.splitPanes, rows.length), ti));
            rows.push(gapRow(ws.space.id, { after: tb.tab.id }, ti < ws.tabs.length - 1 ? 8 : 6, rows.length));
          });
        }
      }
    }

    // Only auto-scroll to reveal `focusedPane` when focus changed externally (e.g. from the tab bar,
    // Spaces list, or keyboard), never when clicking, selecting, folding, or dragging inside this panel.
    if (dragNow) this.lastDragSeenAt = now;
    if (!dragNow && focusedPane && focusedPane !== this.revealedPane) {
      const selfInitiated =
        now - (this.lastSelfActionAt ?? 0) < 1500 ||
        now - (this.lastDragSeenAt ?? 0) < 800 ||
        recentlyDragged(now);
      this.revealedPane = focusedPane;
      if (!selfInitiated && focusedRowAt >= 0) this.scroll.scroll_to_item(focusedRowAt);
    }

    const emptyPriority = byPriority && nothing && !collapsed;
    const emptyTree = !byPriority && spacesNow.length === 0 && !collapsed;

    return v_flex()
      .id("agents-root")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(ownWindow() ? 0 : 1)
      .border_color(t.border)
      .text_size(13)
      .on_mouse_down_out(() => clearJsDrag(herdrAll))
      .on_mouse_move((e) => {
        this.lastPointerPos = e?.position ?? null;
        if (this.lastSidebarTarget?.bounds && e?.position && !pointInBounds(e.position, this.lastSidebarTarget.bounds)) this.lastSidebarTarget = null;
        trackDragMove(herdrAll, e, now);
      })
      .on_mouse_up("left", (e, cx) => {
        this.lastSelfActionAt = Date.now();
        if (finishJsDrag(herdrAll, cx, null, Date.now(), e?.position)) cx.notify();
      })
      .when(!collapsed, (el) =>
        el.child(
          h_flex()
            .pl(16)
            .pr(12)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().flex_1().text_size(11.5).font_medium().text_color(t.dim).child("Tabs"))
            .child(this.newTab(t, "tab-new")),
        ),
      )
      .when(emptyPriority, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No agents in this workspace. Switch view (top right) to see its tabs and panes.")),
      )
      .when(emptyTree, (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child("No workspaces open yet.")),
      )
      .child(
        v_flex()
          .id("ag-viewport")
          .flex_1()
          .min_h(0)
          .on_scroll_wheel(() => resetScrollAnchor(this.scrollState))
          .on_mouse_move((e) => autoScrollOnDrag(herdrAll, this.scroll, this.scrollState, e, rows.length, false, Date.now()))
          .child(
            v_flex()
              .id("ag-list")
              .size_full()
              .min_h(0)
              .pl(collapsed ? 0 : ownWindow() ? 14 : 8)
              .pr(collapsed ? 0 : 14)
              .overflow_y_scrollbar()
              .mode("always")
              .track_scroll(this.scroll)
              .children(rows),
          ),
      )
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .gap(4)
            .child(this.newTab(t, "tab-new-small"))
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
