// Window buttons at the top right inside each pane, always shown on see-through glass over the content, without a title (the tab bar
// has it). A changed copy of herdbook-pane:
// Shows program icon, custom `pane-name` (or 0.1.17 `pane.name` / live title / program), folder,
// status, and hover actions. Supports both Native Herdr drag (Route 1) and Pure-JS header drop
// target on official Herdr (Route 2).

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { panes, props, run, shared, setShared, settings, theme, layout, terminals, spaces, openOverlay, appHome, readTextFile, exec } from "herdr";
import { under } from "./under.js";
import * as herdrAll from "herdr";
import { GAP, riseOf, loneRise } from "./place.js";
import {
  hasNativeDrag,
  activeDrag,
  startModDrag,
  cancelModDrag,
  clearJsDrag,
  reportDragTarget,
  trackDragMove,
  isJsTarget,
  finishJsDrag,
  recentlyDragged,
} from "./drag.js";

const installed = (name) => readTextFile(`${appHome()}/mods/${name}/mod.json`).then((s) => s !== null, () => false);

const LABEL = "pane-name";

// The strips' boxes by pane, shared by every copy of this mod. They count only for the arrangement
// (tab, panes on screen, window size) they were measured in.
const strips = new Map();
let arrangement = "";

function nodeOf(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = nodeOf(child, id); if (found) return found; }
  return null;
}
// How full the agents' contexts are (context.mjs), by terminal, for every copy of this mod. One copy
// at a time asks, for the agents on screen, while the app is in front.
const context = { at: 0, busy: false, asked: "", by: {} };
const EVERY = 6000;
// The strip fits in the empty margin above a terminal's first line (the layout's terminal_padding,
// [sides, top and bottom]: 26 px), so it never covers text. Mod panes have no such margin: only a small glass at the right.
const STRIP = 24;
const AGENT = /claude|opencode|kilo/i;
const isAgent = (p) => Boolean(p.terminal) && !p.terminal.includes("/") && AGENT.test(`${p.app ?? ""} ${p.program?.key ?? ""} ${p.program?.name ?? ""}`);
async function askContext(list) {
  const names = list.filter(isAgent).map((p) => p.terminal).sort();
  const asked = names.join();
  if (!names.length || context.busy || (asked === context.asked && Date.now() - context.at < EVERY)) return;
  context.busy = true;
  context.asked = asked;
  try {
    const dir = `${appHome()}/mods/workdeck-pane-controls`;
    const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${dir}/context.mjs`, "--state", `${appHome()}/data/workdeck-pane-controls/context.json`, ...names], { timeout: 20000 });
    if (r.code === 0) context.by = { ...context.by, ...Object.fromEntries(names.map((x) => [x, null])), ...JSON.parse(r.stdout) };
  } catch { /* the last reading stays */ } finally { context.at = Date.now(); context.busy = false; }
}
const usd = (n) => (n === 0 ? "$0.00" : n < 0.01 ? "<$0.01" : n >= 1000 ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n.toFixed(2)}`);
const short = (n) => (n >= 999_500 ? `${(n / 1e6).toFixed(n % 1e6 >= 5e4 && n < 1e7 ? 1 : 0)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

// A bar of the layout: its height and the line beside it.
const bar = (id) => { const px = nodeOf(layout(), id)?.size?.px; return px ? px + 1 : 0; };

function spaceOfTab(tabId) {
  return spaces().find((s) => (s.tabs ?? []).some((t) => t.id === tabId))?.id ?? null;
}

export default class Pane extends View {
  init(_props, cx) {
    this.has = { menu: false, rename: false };
    if (typeof herdrAll.checking === "function" && herdrAll.checking()) return;
    clearJsDrag(herdrAll);
    cx.timer.every(1000, (cx) => {
      const p = this.me();
      if (!p || !isAgent(p) || herdrAll.window?.()?.active === false) return;
      if (spaces().find((s) => s.active)?.tabs.find((t) => t.active)?.id !== p.tab) return;
      askContext(this.shown(p, 0).list);
      const now = JSON.stringify(context.by[p.terminal] ?? null);
      if (now !== this.drawn) { this.drawn = now; cx.notify(); }
    });
    cx.spawn(async (cx) => {
      const [menu, rename] = await Promise.all([installed("workdeck-menu"), installed("workdeck-rename")]);
      this.has = { menu, rename };
      cx.notify();
    });
  }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, iconName, action, tip) {
    return div()
      .id(id)
      .px(5).py(3)
      .rounded(4)
      .text_color(t.foreground)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", (e, cx) => { this.pressed = e.bounds ?? null; cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action();
      })
      .child(svg(`mods/workdeck-pane-controls/${iconName}.svg`).size(13));
  }

  // `box`: the button that opens it, and the menu goes under that (under.js). A right-click has none: at the pointer.
  menu(tab, target, box = null) {
    openOverlay({ mod: "workdeck-menu", kind: "popup", width: 228, height: 320, ...under(box, 228, { zoom: settings()?.zoom ?? 1 }), props: { tab, target } });
  }

  // A subagent shown in this window (workdeck-agents/view.js), and the way back to the agent itself.
  viewing(p) {
    const v = shared("workdeck-subagents.view");
    return v && v.pane === p.pane && terminals().some((k) => k.address === v.terminal && k.state === "live") ? v : null;
  }
  back(t, v) {
    return h_flex().flex_1().min_w(0).gap(8).items_center().overflow_hidden()
      .child(div().id(`pane-back-${v.pane}`).flex_none().px(7).h(18).flex().items_center().rounded(5).font_medium().text_color(t.foreground)
        .bg(t.foreground.slice(0, 7) + "1f").hover((s) => s.bg(t.foreground.slice(0, 7) + "40")).tooltip("Back to the main agent")
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.show", { pane: v.pane });
          setShared("workdeck-subagents.view", null);
          exec("hc", ["kill", v.terminal], { timeout: 5000 }).catch(() => {});
        }).child("← Back"))
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground.slice(0, 7) + "b3").child(`Subagent: ${v.title}`));
  }

  // The agent in this window and how full its context is.
  usage(t, p) {
    const c = p.terminal ? context.by[p.terminal] : null;
    if (!c) return div().flex_1();
    const pct = c.max ? Math.min(100, Math.round((c.used / c.max) * 100)) : null;
    const color = pct === null ? t.dim : pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.done;
    const wide = (this.width ?? 800) > 560;
    const soft = t.foreground.slice(0, 7) + "b3";
    const said = !c.used ? "No reply in this session yet"
      : c.compacts ? `Context: ${short(c.used)} of ${short(c.max)}. Claude Code last compacted by itself at ${short(c.compacts)}${c.limit ? `; the model allows ${short(c.limit)}` : ""}.`
      : c.max ? `Context: ${short(c.used)} of the ${short(c.max)} ${c.model} allows` : `Context: ${short(c.used)}; ${c.model}'s limit is unknown`;
    const icon = p.program?.icon;
    const hasCost = Number.isFinite(c.cost) && (c.used > 0 || c.cost > 0);
    const paid = c.agent === "claude"
      ? `This session at API prices: ${usd(c.cost)}${c.estimated ? ", the latest replies estimated" : ""}.\nOn a Claude subscription this isn't an extra charge.`
      : `Spent in this session${c.subs ? `, with its ${c.subs.total} subagent${c.subs.total === 1 ? "" : "s"}` : ""}: ${usd(c.cost)}, as ${c.agent === "kilo" ? "Kilo Code" : "OpenCode"} recorded it.\nFree models and models without a price count as $0.`;
    return h_flex().id(`pane-context-${p.pane}`).flex_1().min_w(0).gap(8).items_center().overflow_hidden().tooltip(said)
      .when(Boolean(icon), (el) => el.child(p.program.tint ? svg(icon).size(13).flex_none().text_color(t.foreground) : image(icon).w(13).h(13).flex_none()))
      .when(wide, (el) => el.child(div().flex_none().text_color(soft).child("Context")))
      .when(!c.used, (el) => el.child(div().truncate().text_color(soft).child("New session")))
      .when(c.used > 0 && pct !== null, (el) => el
        .child(div().flex_none().w(wide ? 110 : 56).h(5).rounded(3).bg(t.foreground.slice(0, 7) + "26").child(div().h(5).rounded(3).w((wide ? 110 : 56) * pct / 100).bg(color)))
        .child(div().flex_none().font_medium().text_color(pct >= 70 ? color : t.foreground).child(`${pct}%`)))
      .when(c.used > 0, (el) => el.child(div().flex_none().text_color(t.foreground).child(c.max ? `${short(c.used)} of ${short(c.max)}` : short(c.used))))
      .when(hasCost, (el) => el.child(div().id(`pane-cost-${p.pane}`).flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.foreground.slice(0, 7) + "14")
        .font_medium().text_color(t.foreground).tooltip(paid).child(`${c.agent === "claude" ? "≈" : ""}${usd(c.cost)}`)))
      .when(c.used > 0 && wide && Boolean(c.model), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(soft).child(c.model.split("/").pop())));
  }

  // OpenCode's and Kilo's own subagents: how many run now, else how many there were. Hover for names.
  subagents(t, p) {
    const subs = p.terminal ? context.by[p.terminal]?.subs : null;
    if (!subs) return null;
    const wide = (this.width ?? 800) > 560;
    const on = subs.running > 0;
    const count = on ? subs.running : subs.total;
    const label = !wide ? String(count) : `${count} subagent${count === 1 ? "" : "s"}${on ? " running" : ""}`;
    const lines = subs.list.map((x) => `${{ running: "Running", completed: "Completed", failed: "Failed" }[x.state] ?? "Stopped"}: ${x.title}${x.used ? ` (${short(x.used)}${x.max ? ` of ${short(x.max)}, ${Math.round((x.used / x.max) * 100)}%` : ""})` : ""}`);
    if (subs.total > subs.list.length) lines.push(`and ${subs.total - subs.list.length} more`);
    const soft = t.foreground.slice(0, 7) + "b3";
    return h_flex().id(`pane-subs-${p.pane}`).flex_none().gap(5).px(6).h(18).mr(4).rounded(5).items_center()
      .bg((on ? t.working : t.foreground).slice(0, 7) + (on ? "26" : "14")).text_color(on ? t.working : soft)
      .tooltip([...lines, "Click to see their history"].join("\n"))
      .hover((s) => s.bg((on ? t.working : t.foreground).slice(0, 7) + "40"))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "workdeck-subagents", kind: "dialog", width: 0.8, height: 0.85, props: { agent: context.by[p.terminal].agent, session: subs.session } });
      })
      .child(on ? svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900) : svg("mods/workdeck-pane-controls/subagents.svg").size(12).flex_none().text_color(soft))
      .child(label);
  }

  // The panes on screen in this tab, and what their arrangement is called.
  shown(p, height) {
    const inTab = panes().filter((x) => x.tab === p.tab);
    const zoomed = inTab.filter((x) => x.zoomed);
    const list = zoomed.length ? zoomed : inTab;
    return { list, name: `${p.tab}:${list.map((x) => x.pane).join()}:${height}` };
  }

  // Called on every pointer move in the window: redraws only when this pane's strip has moved.
  measure(e, name, cx) {
    if (!e.bounds) return;
    if (arrangement !== name) { arrangement = name; strips.clear(); }
    const box = { x: e.bounds.x, width: e.bounds.width, bottom: e.bounds.y + e.bounds.height };
    const old = strips.get(props()?.pane);
    if (!old || old.x !== box.x || old.width !== box.width || old.bottom !== box.bottom) {
      strips.set(props()?.pane, box);
      this.settle = 3;
    }
    // The other strips report in the same move, in any order: look again on the next ones.
    if (this.settle > 0) { this.settle--; cx.notify(); }
  }

  render() {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const now = Date.now();
    const dragNow = activeDrag(herdrAll, now);
    const cmds = herdrAll.commands?.() ?? [];
    const hasPaneRename = cmds.some((c) => c.name === "pane.rename");
    const hasNativeMove = cmds.some((c) => c.name === "pane.move" && (c.args ?? []).some((a) => a.name === "space"));

    const termLabel = p.terminal ? terminals().find((k) => k.address === p.terminal)?.labels?.[LABEL] : null;
    const agentPaneName = herdrAll.agents?.()?.find((a) => (p.terminal && a.address === p.terminal) || a.pane === p.pane)?.pane_name ?? null;
    const custom = termLabel || p.name || agentPaneName || null;
    const name = custom || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || p.mod || "shell";

    // One pane: the tab already shows its status.
    const st = panes().filter((x) => x.tab === p.tab).length > 1 ? p.status : null;
    const pane = p.pane;
    const target = { pane, terminal: p.terminal };
    const dropKeyRight = `ph-${pane}-right`;
    const dropKeyDown = `ph-${pane}-down`;
    const rightTargeted = isJsTarget(herdrAll, dropKeyRight, now);
    const downTargeted = isJsTarget(herdrAll, dropKeyDown, now);
    const targeted = rightTargeted || downTargeted;

    const glass = h_flex()
      .id(`pane-head-${pane}`)
      .h(STRIP).items_center()
      .when(Boolean(p.terminal), (el) => el.w_full().pl(12).pr(6).rounded_t(9).border_b(1))
      .when(!p.terminal, (el) => el.flex_none().px(3).rounded(7).border_1())
      .gap(2)
      .items_center()
      .bg((targeted ? t.accent : t.raised ?? t.background).slice(0, 7) + (targeted ? "66" : "e0"))
      .border_color(targeted ? t.accent : t.foreground.slice(0, 7) + "2e")
      .text_size(12)
      .when(dragNow?.pane === pane, (el) => el.opacity(0.6))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); startModDrag(herdrAll, { kind: "pane", pane, terminal: p.terminal, label: name, x: e.position.x, y: e.position.y }, now); })
      .on_mouse_move((e) => {
        if (hasNativeDrag(herdrAll)) return;
        const w = e.bounds?.width ?? 0;
        const lx = e.local_position?.x ?? 0;
        const place = w > 0 && lx > w * 0.65 ? "down" : "right";
        const key = place === "down" ? dropKeyDown : dropKeyRight;
        if (dragNow) {
          reportDragTarget(herdrAll, e, { type: "pane-head", key, tab: p.tab, pane, name, place }, now);
        } else {
          trackDragMove(herdrAll, e, now);
        }
      })
      .on_mouse_up("left", (e, cx) => {
        if (finishJsDrag(herdrAll, cx, null, Date.now(), e?.position)) cx.notify();
      })
      .on_click((e) => {
        if (recentlyDragged()) return;
        run("pane.focus", { pane });
        if (e.click_count === 2) {
          if ((p.terminal || hasPaneRename) && this.has.rename) {
            openOverlay({ mod: "workdeck-rename", kind: "dialog", width: 380, props: { target } });
          } else if (hasPaneRename) {
            run("pane.rename", { pane });
          }
        }
      })
      .when(this.has.menu, (el) => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu("pane", target); }))
      .when(Boolean(p.terminal), (el) => el.child(this.viewing(p) ? this.back(t, this.viewing(p)) : this.usage(t, p)))
      .when(Boolean(p.terminal && context.by[p.terminal]?.subs), (el) => el.child(this.subagents(t, p)))
      .when(targeted, (el) => el.child(div().flex_none().px(6).h(18).rounded(5).bg(t.accent + "26").text_size(10.5).font_medium().text_color(t.accent).flex().items_center()
        .child(downTargeted ? "↓ Split down" : "→ Split right")))
      .when(!targeted && st === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(!targeted && st === "blocked", (el) => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(!targeted && st === "done", (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      .when(!targeted, (el) => el
        .when(this.has.menu && (Boolean(p.terminal) || hasNativeMove), (el) => el.child(this.button(t, `ph-m-${pane}`, "move-space",
          () => this.menu("move-space", { kind: "pane", ...target, space: spaceOfTab(p.tab) }, this.pressed), "Move to another workspace")))
        .child(this.button(t, `ph-r-${pane}`, "split-right", () => run("pane.split", { direction: "right", pane }), "Split right"))
        .child(this.button(t, `ph-d-${pane}`, "split-down", () => run("pane.split", { direction: "down", pane }), "Split down"))
        .child(this.button(t, `ph-z-${pane}`, p.zoomed ? "unzoom" : "zoom", () => run("pane.zoom", { pane }), p.zoomed ? "Restore window" : "Zoom window"))
        .child(this.button(t, `ph-x-${pane}`, "close", () => run("pane.close", { pane }), "Close window")));

    const height = window.viewport_size().height;
    const { list, name: arranged } = this.shown(p, height);
    const top = bar("tabs") + GAP;
    const rise = list.length === 1 ? loneRise(height, top, bar("status") + GAP)
      : arrangement === arranged ? riseOf(strips.get(pane), list.filter((x) => x.pane !== pane).map((x) => strips.get(x.pane)), top) : null;
    return div().id(`pane-strip-${pane}`).size_full().relative()
      .on_size_change(({ width }, cx) => { if (width !== this.width) { this.width = width; cx.notify(); } })
      .on_window_mouse_move((e, cx) => this.measure(e, arranged, cx))
      .when(rise !== null, (el) => el.child(div().absolute()
        .when(Boolean(p.terminal), (el) => el.bottom(rise - STRIP).left(0).right(0))
        .when(!p.terminal, (el) => el.bottom(rise - STRIP - 5).right(14)).child(glass)));
  }
}
