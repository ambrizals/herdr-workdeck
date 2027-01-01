// In a split the top bar is folded to nothing (usage-logic.js `folds`). Its window tools go into a menu in each window's
// header, with Close beside it (this mod again, props { paneMenu, pane }). The right sidebar stays on screen: its tabs get a strip of their
// own above it (this mod, props { sideHead }, the layout's "side-head"), and while it is closed each header has its button.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, layout, openOverlay, panes, props, run, setShared, settings, theme } from "herdr";
import * as herdrAll from "herdr";
import { MENU, menuHeight, menuRows } from "./usage-logic.js";
import { widthOf } from "./side-tabs.js";
import { under } from "./under.js";
import { waiting } from "./asks-watch.js";

export const find = (n, id) => !n ? null : n.id === id ? n : (n.children ?? []).reduce((hit, c) => hit ?? find(c, id), null);
export const SIDE_ICONS = { "git-panel": "git-branch", beads: "circle-check", "branch-issue": "circle-check", "branch-pr": "mods/workdeck-topbar/pull-request.svg", files: "folder", "file-explorer": "folder", "workdeck-asks": "mods/workdeck-asks/inbox.svg", "cockpit-browser": "mods/cockpit-browser/icons/globe.svg" };
const iconOf = (mod) => { const name = SIDE_ICONS[mod] ?? "square"; return name.endsWith(".svg") ? name : `mods/workspace-chrome/${name}.svg`; };
/** The top bar is folded away right now. */
export const folded = () => find(layout(), "tabs")?.size?.px === 0;

const press = (el, act) => el.on_mouse_down("left", (e, cx) => { cx.stop_propagation(); act(e, cx); }).on_click((_e, cx) => cx.stop_propagation());
const small = (t, id, tip) => div().id(id).h(20).min_w(20).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
  .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip);
const count = (t, n) => div().flex_none().px(5).h(16).rounded(8).flex().items_center().text_size(10.5).font_bold().bg(t.blocked + "2e").text_color(t.blocked).child(String(n));

function toggleSidebar() {
  const root = layout(), panel = find(root, "panel");
  if (panel?.hidden) setShared("my-panel.shown", find(root, "panel-body")?.active);
  run(panel?.hidden ? "layout.show" : "layout.hide", { id: "panel" });
}

/** The end of a window header's title row: the sidebar's button while it is closed, the "..." menu, and Close. */
export function paneTools(view, t, p) {
  const panel = find(layout(), "panel"), waits = waiting().length;
  return [
    ...(panel?.hidden ? [press(small(t, `pane-side-${p.pane}`, "Show the right sidebar (\u2303\u2318G)"), toggleSidebar).px(3).gap(4)
      .child(svg("mods/workdeck-topbar/sidebar-right.svg").size(14).flex_none().text_color(t.muted)).children(waits ? [count(t, waits)] : [])] : []),
    press(small(t, `pane-menu-${p.pane}`, "Window tools"), (e) => {
      const space = view.spaceOf?.(p) ?? null, canMove = Boolean(view.has.menu && p.terminal);
      const height = menuHeight(menuRows({ canMove }));
      // Under the button, whichever part of it was pressed. "Move to another workspace" opens its list in the same place.
      const at = under(e?.bounds, MENU.width, { height, zoom: settings()?.zoom ?? 1 });
      openOverlay({ mod: "workdeck-topbar", kind: "popup", width: MENU.width, height, ...at, props: { paneMenu: true, pane: p.pane, canMove, space, from: at.at ?? null } });
    }).child(svg("mods/workdeck-topbar/more.svg").size(14).flex_none().text_color(t.muted)),
    press(small(t, `pane-close-${p.pane}`, "Close window"), () => run("pane.close", { pane: p.pane }))
      .child(svg("mods/workdeck-pane-controls/close.svg").size(14).flex_none().text_color(t.muted)),
  ];
}

export function initPaneMenu(view, cx) {
  view.at = -1;
  view.handle = cx.focus_handle();
  if (!(typeof herdrAll.checking === "function" && herdrAll.checking())) view.handle.focus();
}

function choose(row) {
  const { pane, space, overlay, from } = props(), p = panes().find((x) => x.pane === pane);
  closeOverlay(overlay);
  if (!p || !row) return;
  if (row.id === "move") openOverlay({ mod: "workdeck-menu", kind: "popup", width: 228, height: 320, ...(from ? { at: from } : {}), props: { tab: "move-space", target: { kind: "pane", pane, terminal: p.terminal, space } } });
  else if (row.id === "right" || row.id === "down") run("pane.split", { direction: row.id, pane });
  else if (row.id === "zoom") run("pane.zoom", { pane });
}

export function renderPaneMenu(view, cx) {
  const t = theme(), p = panes().find((x) => x.pane === props().pane);
  const rows = menuRows({ zoomed: Boolean(p?.zoomed), canMove: Boolean(props().canMove) });
  return v_flex().id("pane-menu").track_focus(view.handle).size_full().p(MENU.pad).bg(t.popover).text_size(12.8)
    .on_key_down((e, cx) => {
      if (e.key === "down") view.at = (view.at + 1) % rows.length;
      else if (e.key === "up") view.at = (Math.max(0, view.at) + rows.length - 1) % rows.length;
      else if (e.key === "enter") return choose(rows[view.at]);
      else if (e.key === "escape") return closeOverlay(props().overlay);
      else return;
      cx.notify();
    })
    .children(rows.map((r, i) => h_flex().id(`menu-${r.id}`).flex_none().h(MENU.row).px(9).gap(9).items_center().rounded(7).cursor_pointer().text_color(t.foreground)
      .when(i === view.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click(() => choose(r))
      .child(svg(r.icon).size(14).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().child(r.label))));
}

/** The strip above the right sidebar while the top bar is folded: its tabs, and the button that closes it. */
export function renderSideHead(view, cx, off) {
  const t = theme(), body = find(layout(), "panel-body"), waits = waiting().length;
  const tabs = (body?.children ?? []).filter((c) => c.title && !off(c.id)).map((c) => ({ id: c.id, title: c.title, icon: iconOf(c.content?.mod), badge: c.id === "asks" ? waits : 0 }));
  // Too narrow for every title: only the shown tab keeps its own, the others are their icons.
  const full = tabs.reduce((sum, x) => sum + widthOf(x) + 3, 0) + 40 <= (view.width ?? 400);
  return h_flex().id("side-head").size_full().min_w(0).px(8).gap(3).items_center().overflow_hidden().text_size(12.8).border_b(1).border_color(t.border).bg(t.chrome)
    .on_size_change(({ width }, cx) => { if (width !== view.width) { view.width = width; cx.notify(); } })
    .children(tabs.map((x) => {
      const on = body?.active === x.id;
      return h_flex().id(`head-${x.id}`).h(28).px(7).gap(6).rounded(7).items_center().flex_none().cursor_pointer()
        .border(1).border_color(on ? t.border : t.chrome).bg(on ? t.raised : t.chrome).text_color(on ? t.foreground : t.muted).hover((s) => s.bg(t.hover)).tooltip(x.title)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => { setShared("my-panel.shown", x.id); run("layout.select", { stack: "panel-body", child: x.id }); })
        .child(svg(x.icon).size(14).flex_none().text_color(on ? t.foreground : t.muted))
        .children(full || on ? [div().flex_none().child(x.title)] : []).children(x.badge ? [count(t, x.badge)] : []);
    }))
    .child(div().flex_1())
    .child(press(small(t, "head-close", "Hide the right sidebar (\u2303\u2318G)"), toggleSidebar).size(26)
      .child(svg("mods/workdeck-topbar/sidebar-right.svg").size(15).flex_none().text_color(t.foreground)));
}
