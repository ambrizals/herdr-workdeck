// The top bar: the selected window's title, how full its agent's context is, what the session cost, its
// subagents and the window's buttons; then the tabs of the right panel (Git, Beads). The terminal
// tabs, and "+", are in the sidebar (workdeck-agents). A changed copy of herdbook-tabs and workdeck-pane-controls.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, InputState, Input } from "gpui-base";
import { spaces, panes, terminals, run, openOverlay, closeOverlay, theme, window, shared, setShared, nextCommand, layout, settings, home, appHome, readTextFile, exec } from "herdr";
import * as herdrAll from "herdr";
import { cancelModDrag, clearJsDrag, trackDragMove, finishJsDrag, recentlyDragged } from "./drag.js";
import { pieces } from "./meter.js";
import { view as show, leave } from "./view.js";
import { dbBar } from "./db-bar.js";
import { openTests, testsBar } from "./tests-bar.js";
import { ask, share } from "./helper.js";
import { isOff, openModule, tellOff } from "./modules.js"; // the parts someone turned off
const BAR = 42; // this bar's height in the layout
const SIDE_TIME = 190; // as in slide.js
import { fit as fitTabs, MORE } from "./side-tabs.js";
import { checksOf, checksMark } from "./checks-mark.js";
import { AsksWatch, INBOX, waiting as asksWaiting } from "./asks-watch.js";

const installed = (name) => readTextFile(`${appHome()}/mods/${name}/mod.json`).then((s) => s !== null, () => false);

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = find(child, id); if (found) return found; }
  return null;
}
function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

// How full the agents' contexts are (workdeck-pane-controls/context.mjs), by terminal, while the app is in front.
const context = { at: 0, busy: false, asked: "", by: {} };
const EVERY = 6000;
const REST = 8 * 60_000; // a little less than those servers wait
const AGENT = /claude|opencode|kilo/i;
const isAgent = (p) => Boolean(p.terminal) && !p.terminal.includes("/") && AGENT.test(`${p.app ?? ""} ${p.program?.key ?? ""} ${p.program?.name ?? ""}`);
async function askContext(cx, list) {
  const names = list.filter(isAgent).map((p) => p.terminal).sort();
  const asked = names.join();
  if (!names.length || context.busy || (asked === context.asked && Date.now() - context.at < EVERY)) return;
  context.busy = true;
  context.asked = asked;
  try {
    const dir = `${appHome()}/mods/workdeck-pane-controls`;
    const got = await ask(cx, "context", { names, file: "topbar" }, async () => {
      const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${dir}/context.mjs`, "--state", `${appHome()}/data/workdeck-topbar/context.json`, ...names], { timeout: 20000 });
      return r.code === 0 ? JSON.parse(r.stdout) : null;
    });
    if (got) context.by = { ...context.by, ...Object.fromEntries(names.map((x) => [x, null])), ...got };
  } catch { /* the last reading stays */ } finally {
    // Without an answer it isn't loading any more: undefined means not asked yet.
    for (const x of names) if (context.by[x] === undefined) context.by[x] = null;
    context.at = Date.now(); context.busy = false;
  }
}
const checking = () => typeof herdrAll.checking === "function" && herdrAll.checking();
const loading = (p) => isAgent(p) && context.by[p.terminal] === undefined;
const usd = (n) => (n === 0 ? "$0.00" : n < 0.01 ? "<$0.01" : n >= 1000 ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n.toFixed(2)}`);
const short = (n) => (n >= 999_500 ? `${(n / 1e6).toFixed(n % 1e6 >= 5e4 && n < 1e7 ? 1 : 0)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));


// The meter: how the tokens fade in over the bar, and how its colors grow.
const COUNT = 450; // ms the pills take to open and fill when the reading has loaded
const SMALL = 48; // px the first pill starts from, and is while loading
const BLANK = 5000; // ms the bar waits for a window before it stays empty
const FADE = { duration: 100, easing: "ease-out" }, GROW = { duration: 250, easing: "ease-out" };
const KIND_COLORS = { read: "#5b9dff", write: "#3ecf8e", run: "#f0883e" };

import { openFile, openDiff } from "./file-tab.js";
import { checkBar } from "./check-bar.js"; // the setup check
import { drawingOf, drawBar, drawCommand, watchDiagram } from "./draw-tab.js";
import { diagramOf, diagramBar, diagramCommand } from "./diagram-tab.js";
import { barAway, hasDesign } from "./design-full.js";
import { designOf, opened, openOutside, openDesigns, press, wake, promptFor } from "./design-tab.js";

// An agent's title without the agent's own name, as in the sidebar (workdeck-agents/groups.js).
const agentTitle = (p) => {
  if (!p.program?.agent) return p.title;
  const name = (p.title ?? "").replace(/^(OC|OpenCode|Kilo( CLI| Code)?|Claude( Code)?)\s+[|·—–-]\s+/i, "").trim();
  return !name || name === p.program.name || /^(OC|OpenCode|Kilo( CLI| Code)?|Claude( Code)?)$/i.test(name) ? "New session" : name;
};
const diffName = (p) => { if (p.mod === "file-editor" && !shared("file-editor.shown")?.[p.tab]) return "Files"; const f = p.mod === "git-diff" ? shared("git-diff.shown")?.[p.tab]?.path : p.mod === "better-changes" ? shared("better-changes.diff-tabs")?.[spaces().find((s) => s.tabs.some((x) => x.id === p.tab))?.id]?.selection?.path : null; return f ? `${f.split("/").pop()} (diff)` : null; };

export default class TopBar extends View {
  init(_props, cx) {
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.has = { menu: false, rename: false };
    if (typeof herdrAll.checking === "function" && herdrAll.checking()) return;
    this.address = InputState.new({ placeholder: "Search or enter an address" });
    this.kubeFind = InputState.new({ placeholder: "Search…" });
    this.kubeFind.on("change", () => {
      const text = this.kubeFind.value();
      if (!this.kubePane || text === this.kubeText) return;
      this.kubeText = text;
      run(`kube.top:${this.kubePane}:q:${encodeURIComponent(text).replace(/\./g, "%2E")}`);
    });
    this.address.on("submit", (_e, cx) => {
      const page = shared("cockpit.web.front"), url = this.address.value().trim();
      if (!page || !url) return;
      this.browse(page, { op: "tab.navigate", tab: page.id, url });
      this.typed = null;
      cx.notify();
    });
    clearJsDrag(herdrAll);
    this.asks = new AsksWatch();
    // The panel this workspace had before the Inbox opened by itself.
    const back = () => {
      const had = this.panels[this.space] ?? null;
      if (had && had !== INBOX) run("layout.select", { stack: "panel-body", child: had }); else run("layout.hide", { id: "panel" });
    };
    cx.timer.every(1500, (cx) => this.asks.look(cx, back));
    cx.timer.every(200, () => this.stepAside());
    watchDiagram(cx);
    share();
    // OpenCode's and Kilo's windows filled to the border (fill.mjs): told when one stops working, and undone once it has gone.
    this.fill = { had: new Set(), key: "", at: 0, busy: false };
    cx.timer.every(1000, (cx) => {
      const f = this.fill, agents = panes().filter((p) => p.terminal && /^(kilo|opencode)/i.test(p.program?.key ?? ""));
      const calm = new Set(agents.filter((p) => p.status !== "working").map((p) => p.terminal)), here = new Set(agents.map((p) => p.terminal));
      const list = [...new Set([...calm, ...[...f.had].filter((x) => !here.has(x))])].sort(), key = list.join(" ");
      if (!list.length || f.busy || (key === f.key && Date.now() - f.at < 20000)) return;
      Object.assign(f, { key, at: Date.now(), busy: true, had: here });
      cx.spawn(async (cx) => {
        await ask(cx, "fill", { names: list }, () => exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-topbar/fill.mjs`, `${appHome()}/data/workdeck-topbar/fill.json`, ...list], { timeout: 15000 })).catch(() => {});
        f.busy = false;
      });
    });
    cx.spawn(async (cx) => {
      const [menu, rename] = await Promise.all([installed("workdeck-menu"), installed("workdeck-rename")]);
      this.has = { menu, rename };
      cx.notify();
    });
    // A choice in the list of subagents (workdeck-sub-list): that popup is gone by now, so it opens from here.
    cx.spawn(async (cx) => {
      for (;;) {
        const asked = await nextCommand();
        // A key that opens a popup over a Browser tab: the page steps aside at once, not when it notices.
        if (asked?.startsWith("over:")) { setShared("cockpit.web.hold", Date.now() + 900); run(asked.slice(5)); continue; }
        if (asked === "side" && shared("space.page")) continue; // no panel beside a space's page
        if (asked === "side") { this.toggleSide(cx); continue; } // ⌃⌘G
        if (asked?.startsWith("module:")) { openModule(asked.slice(7)); continue; } // the shortcuts of DB Explorer and Kubernetes
        if (asked === "drawings" && isOff("draw")) { tellOff("draw"); continue; }
        if (asked === "designs" && isOff("figcraft")) { tellOff("figcraft"); continue; }
        if (asked === "diagrams" && isOff("diagram")) { tellOff("diagram"); continue; }
        if (asked === "tests") { if (isOff("tests")) tellOff("tests"); else openTests(); continue; }
        if (drawCommand(asked, cx) || diagramCommand(asked, cx)) continue;
        if (asked === "designs" || asked?.startsWith("designs:")) openDesigns(asked === "designs" ? null : decodeURIComponent(asked.slice(8))).catch((e) => herdrAll.notify({ title: "Couldn't open FigCraft", body: String(e?.message ?? e), level: "error" }));
        else if (asked === "outside") openOutside("https://www.google.com").catch((e) => herdrAll.notify({ title: "Couldn't open your browser", body: String(e?.message ?? e), level: "error" }));
        else if (asked === "address") { this.address?.focus(); cx.notify(); }
        if (asked === "kube-search") { this.kubeFind?.focus(); cx.notify(); }
        if (asked === "open-file") cx.spawn((cx) => openFile(cx));
        if (asked === "open-diff") cx.spawn((cx) => openDiff(cx));
        if (asked !== "pick") continue;
        const c = shared("workdeck-topbar.pick");
        if (!c || Date.now() - c.at > 3000) continue;
        if (c.row) cx.spawn((cx) => show(cx, c.row, c.pane, c.parent));
        else leave(c.pane);
      }
    });
    cx.timer.every(1000, (cx) => {
      this.closePages(cx);
      this.seePage();
      const p = this.current();
      // Nothing to refresh while Herdr is in the background, but a first reading is still finished.
      if (herdrAll.window?.()?.active === false && !(p && loading(p))) return;
      if (!p) { if (this.blank && Date.now() - this.blank > BLANK) cx.notify(); return; }
      // While a subagent is shown, its agent is still read: for the list of subagents.
      const parent = this.viewing(p)?.parent;
      const asking = askContext(cx, [...panes().filter((x) => x.tab === p.tab), ...(parent ? [{ terminal: parent, app: "opencode" }] : [])]);
      const draw = (cx) => {
        const now = JSON.stringify([loading(p), context.by[p.terminal] ?? null, parent ? context.by[parent] ?? null : null]);
        if (now !== this.drawn) { this.drawn = now; cx.notify(); }
      };
      draw(cx);
      cx.spawn(async (cx) => { await asking; draw(cx); });
    });
  }

  // The window the bar is about: the focused one of the selected tab, or the last one that was.
  current() {
    const tab = spaces().find((s) => s.active)?.tabs?.find((x) => x.active)?.id;
    const list = panes().filter((p) => p.tab === tab);
    const focused = list.find((p) => p.focused);
    if (focused) this.lastPane = focused.pane;
    // The file list beside an editor stands for the editor.
    if (focused?.mod === "file-explorer") return list.find((p) => p.mod === "file-editor") ?? focused;
    return focused ?? list.find((p) => p.zoomed) ?? list.find((p) => p.pane === this.lastPane) ?? list[0] ?? null;
  }
  openMore(tabs) {
    const box = this.moreBox;
    openOverlay({ mod: "workdeck-side-menu", kind: "popup", width: 190, height: 12 + tabs.length * 32, props: { tabs }, ...(box ? { at: { x: box.x, y: box.y + box.height + 6 } } : {}) });
  }
  // The width left for the title and the readings.
  room() { return this.width ?? 800; }
  // The right panel's picture slides over the main window (workdeck-panel-ghost), which changes its size once, out of
  // sight: closing, before the picture leaves; opening, after it has arrived.
  toggleSide(cx) {
    if (this.sideBusy) return;
    const root = layout(), panel = find(root, "panel"), child = find(root, "panel-body")?.active, sidebar = find(root, "sidebar");
    const open = Boolean(panel?.hidden), drawn = globalThis[Symbol.for("my-panel.drawn")], size = drawn?.get("size");
    const flip = () => run(open ? "layout.show" : "layout.hide", { id: "panel" });
    if (!drawn?.get(child) || !size || !this.barWidth) return flip(); // not drawn yet
    const width = size.width + 16, left = (sidebar?.hidden ? 0 : Math.max(sidebar?.min ?? 0, sidebar?.size?.px ?? 0)) + this.barWidth - width, key = Date.now();
    this.sideBusy = true;
    setShared("cockpit.web.hold", Date.now() + SIDE_TIME + 170); // a Browser tab waits for the slide
    const id = openOverlay({ mod: "workdeck-panel-ghost", kind: "window", frame: "none", width, height: size.height + 16, at: { x: left, y: BAR }, props: { child, open, width, key, time: SIDE_TIME } });
    cx.spawn(async (cx) => {
      try {
        await cx.sleep(50); // drawn where it starts
        if (!open) { flip(); await cx.sleep(40); }
        this.sideGoing = open ? "open" : "closed"; setShared("my-panel.ghost", key); cx.notify();
        await cx.sleep(SIDE_TIME + 30);
        if (open) { setShared("my-panel.shown", child); flip(); await cx.sleep(70); }
      } finally {
        closeOverlay(id); this.sideBusy = false; this.sideGoing = null; cx.notify();
      }
    });
  }

  syncPanel(space, panel, body, enabled) {
    // A space's own window starts without the panel, and leaves the main window's choice alone.
    if (!space || !panel || shared("space.windows")?.only) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    // The Inbox is for all workspaces: it isn't this one's choice.
    if (this.panels[space.id] === now || now === INBOX) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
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

  // Pulsing shapes where the title and the readings will be.
  ghost(t, id, w, h) {
    return div().id(`top-ghost-${id}`).flex_none().w(w).h(h).rounded(h / 2).bg(t.foreground.slice(0, 7) + "2e").loop("opacity", { from: 0.5, to: 1, period: 1600 });
  }
  // Until the window is known; after a while there is none to wait for.
  waiting(t) {
    this.blank ??= Date.now();
    return Date.now() - this.blank > BLANK ? [] : [this.ghost(t, "title", 150, 12), this.loadingMeter(t)];
  }
  // A small pill with a light gliding in it, until the reading comes and the pills open from there.
  loadingMeter(t) {
    const ink = t.foreground.slice(0, 7), bar = SMALL - 8;
    return h_flex().id("top-loading").flex_none().px(7).h(26).items_center().tooltip("Loading the usage…")
      .child(h_flex().flex_none().w(SMALL).h(24).pl(3).items_center().rounded(12).bg(ink + "14").border(1).border_color(ink + "1f")
        .child(div().relative().flex_none().w(bar).h(16).rounded(8).overflow_hidden().bg(ink + "1a")
          .child(div().id("top-loading-light").absolute().top(0).left(0).w(16).h(16).rounded(8).bg(ink + "40").loop("left", { from: 0, to: bar - 16, period: 1000 }))));
  }
  // A pill that opens to the right: its content keeps its full width and is cut off at the pill's edge.
  opening(t, id, from, far, content) {
    const ink = t.foreground.slice(0, 7), full = this.wide[id];
    return h_flex().id(id).flex_none().h(24).items_center().rounded(12).bg(ink + "14").border(1).border_color(ink + "1f")
      .when(far < 1, (el) => el.overflow_hidden().w(full ? from + Math.max(0, full + 2 - from) * far : from))
      .child(content.id(`${id}-in`).flex_none().h(22).items_center().on_size_change(({ width }) => { this.wide[id] = width; }));
  }
  // The first reading of a window, or another window: the bar grows and the numbers count up to it.
  // Only for that moment: each step redraws the window.
  wide = {}; // the pills' full widths, by id
  startCount(cx, key) {
    if (this.counted === key) return;
    this.counted = key;
    // Once for each terminal: it redraws the window some 15 times, too much for every switch.
    if (key === null || (this.countedOnce ??= new Set()).has(key)) { this.count = null; return; }
    this.countedOnce.add(key);
    const mine = this.count = { from: Date.now() };
    cx.spawn(async (cx) => {
      while (this.count === mine) {
        await cx.sleep(30);
        if (this.count === mine && Date.now() - mine.from >= COUNT) this.count = null;
        cx.notify();
      }
    });
  }
  // How far that is, 0 to 1, slowing down at the end.
  progress() {
    if (!this.count) return 1;
    const x = Math.min(1, (Date.now() - this.count.from) / COUNT);
    return 1 - (1 - x) ** 3;
  }
  // The agent in this window and how full its context is.
  usage(t, p) {
    const c = p.terminal ? context.by[p.terminal] : null;
    if (!c && loading(p)) return this.loadingMeter(t);
    if (!c) return null;
    const pct = c.max ? Math.min(100, Math.round((c.used / c.max) * 100)) : null;
    const color = pct === null ? t.dim : pct >= 90 ? t.blocked : pct >= 70 ? t.working : t.done;
    const bar = this.room() > 900 ? 180 : this.room() > 520 ? 110 : 56;
    const soft = t.foreground.slice(0, 7) + "b3";
    // What fills it: read, written, run, and the rest (talk, thinking, instructions).
    const k = c.kinds;
    const parts = k ? [["Reading files and searches", k.read, KIND_COLORS.read, "blue"], ["Writing and editing files", k.write, KIND_COLORS.write, "green"],
      ["Running commands", k.run, KIND_COLORS.run, "orange"], ["Chat, thinking and instructions", Math.max(0, c.used - k.read - k.write - k.run), t.foreground.slice(0, 7) + "80", "grey"]].filter((x) => x[1] > 0) : null;
    const filled = pct === null ? 0 : bar * pct / 100, far = this.progress(), counting = far < 1;
    const split = parts ? "\n" + parts.map(([name, v, , tint]) => `${name} (${tint}): about ${short(Math.round(v))}, ${Math.round(v / c.used * 100)}%`).join("\n") : "";
    const said = !c.used ? "No reply in this session yet"
      : c.compacts ? `Context: ${short(c.used)} of ${short(c.max)}. Claude Code last compacted by itself at ${short(c.compacts)}${c.limit ? `; the model allows ${short(c.limit)}` : ""}.`
      : c.max ? `Context: ${short(c.used)} of the ${short(c.max)} ${c.model} allows` : `Context: ${short(c.used)}; ${c.model}'s limit is unknown`;
    // The subagents, in a color of their own beside the bar: each has a context of its own, so they don't fill this one.
    const subs = c.subs?.total ? c.subs : null, violet = "#a78bfa";
    const subTip = subs ? [`${subs.total} subagent${subs.total === 1 ? "" : "s"}: ${short(subs.used ?? 0)} context together, ${usd(subs.cost)}`,
      ...subs.list.map((x) => `${x.agent || "subagent"}: ${short(x.used)}, ${usd(x.cost ?? 0)}  ${x.title}`), ...(subs.total > subs.list.length ? [`and ${subs.total - subs.list.length} more`] : [])].join("\n") : "";
    const subPill = (id, text) => h_flex().id(`${id}-${p.pane}`).flex_none().h(16).px(7).gap(4).items_center().rounded(8).bg(violet + "2e").text_size(11.5).font_medium().text_color(violet)
      .child(svg("mods/workdeck-pane-controls/subagents.svg").size(10).flex_none().text_color(violet)).child(text);
    const hasCost = Number.isFinite(c.cost) && (c.used > 0 || c.cost > 0);
    const named = c.used > 0 && this.room() > (c.subs ? 860 : 640) && Boolean(c.model);
    // A new session has no cost yet.
    const paid = !hasCost ? "" : c.agent === "claude"
      ? `This session at API prices: ${usd(c.cost)}${c.estimated ? ", the latest replies estimated" : ""}.\nOn a Claude subscription this isn't an extra charge.`
      : `Spent in this session${c.subs ? `, with its ${c.subs.total} subagent${c.subs.total === 1 ? "" : "s"}` : ""}: ${usd(c.cost)}, as ${c.agent === "kilo" ? "Kilo Code" : "OpenCode"} recorded it.\nFree models and models without a price count as $0.`;
    return h_flex().id(`pane-context-${p.pane}`).flex_none().gap(8).px(7).h(26).rounded(6).items_center().tooltip(`${said}${split}${subTip ? `\n\n${subTip}` : ""}\nClick for agent usage`)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => { cx.stop_propagation(); if (!recentlyDragged()) run("mod.open", { name: "agent-usage" }); })
      .when(!c.used, (el) => el.child(div().truncate().text_color(soft).child("New session")))
      // One pill: the bar, 3 px inside its edge and round at both ends, then the percentage; meter.js
      // divides it into colors. Corners are rounded piece by piece: a rounded parent doesn't clip.
      .when(c.used > 0 && pct !== null, (el) => {
        const drawn = pieces((parts ?? [[, c.used, color]]).map(([, v, tint]) => [v, tint]), filled);
        const hot = this.hot === p.pane; // under the pointer
        return el.child(this.opening(t, `pane-meter-${p.pane}`, SMALL, far, h_flex().pl(3)
          .child(div().relative().flex_none().w(bar).h(16)
            .child(h_flex().id(`pane-bar-${p.pane}`).w(bar).h(16).gap(2).rounded(8).overflow_hidden().bg(t.foreground.slice(0, 7) + "1a").opacity(hot ? 0.3 : 1).transition("opacity", FADE)
              .children(drawn.map((x, n) => div().id(`pane-part-${p.pane}-${x.color}`).flex_none().h(16).w(x.width * far).when(!counting, (el) => el.transition("width", GROW)).rounded(2).bg(x.color)
                .when(n === 0, (el) => el.rounded_tl(8).rounded_bl(8)).when(n === drawn.length - 1, (el) => el.rounded_tr(8).rounded_br(8)))))
            // Under the pointer the bar dims and the tokens are written over it.
            .child(h_flex().id(`pane-tokens-${p.pane}`).absolute().top(hot ? 0 : 4).left(0).w(bar).h(16).opacity(hot ? 1 : 0).transition("opacity", FADE).transition("top", FADE).items_center().justify_center().text_size(11.5).font_medium().text_color(t.foreground)
              .child(bar < 100 ? short(Math.round(c.used * far)) : `${short(Math.round(c.used * far))} of ${short(c.max)}`)))
          .child(div().flex_none().pl(8).pr(10).text_size(12).font_medium().text_color(pct >= 70 ? color : t.foreground).child(`${Math.round(pct * far)}%`))
          .when(Boolean(subs?.used) && this.room() > 520, (x) => x.child(div().flex_none().pr(4).child(subPill("sub-used", short(Math.round(subs.used * far)))))))
          .on_hover((on, cx) => { const now = on ? p.pane : null; if (this.hot !== now) { this.hot = now; cx.notify(); } }));
      })
      // Without a known limit there is no bar: then the tokens stay in sight.
      .when(c.used > 0 && pct === null, (el) => el.child(div().flex_none().text_color(t.foreground).child(short(Math.round(c.used * far)))))
      // The second pill: the cost in a pill of its own, then the model. Without room for the model, only the cost.
      .when(hasCost || named, (el) => el.child(this.opening(t, `pane-cost-${p.pane}`, 24, far, h_flex()
        .text_size(12).when(hasCost, (x) => x.pl(3)
          .child(div().flex_none().h(16).px(8).flex().items_center().rounded(8).bg(t.foreground.slice(0, 7) + "24").text_size(11.5).font_medium().text_color(t.foreground)
            .child(`${c.agent === "claude" ? "≈" : ""}${usd(counting ? Math.floor(c.cost * far * 100) / 100 : c.cost)}`))
          .when(Boolean(subs) && this.room() > 520, (y) => y.child(div().flex_none().pl(4).child(subPill("sub-cost", usd(subs.cost))))))
        .child(named ? div().flex_none().max_w(190).truncate().pl(hasCost ? 8 : 10).pr(10).text_color(soft).child(c.model.split("/").pop()) : div().w(3))).when(hasCost, (x) => x.tooltip(`${paid}${subTip ? `\n\n${subTip}` : ""}\nClick for agent usage`))));
  }

  // OpenCode's and Kilo's own subagents: how many run now, else how many there were. Hover for names.
  subagents(t, p, view) {
    const terminal = view ? view.parent : p.terminal;
    const subs = terminal ? context.by[terminal]?.subs : null;
    if (!subs) return null;
    const wide = this.room() > 520;
    const on = subs.running > 0;
    const count = on ? subs.running : subs.total;
    const label = !wide ? String(count) : `${count} subagent${count === 1 ? "" : "s"}${on ? " running" : ""}`;
    const lines = subs.list.map((x) => `${{ running: "Running", completed: "Completed", failed: "Failed" }[x.state] ?? "Stopped"}: ${x.title}${x.used ? ` (${short(x.used)}${x.max ? ` of ${short(x.max)}, ${Math.round((x.used / x.max) * 100)}%` : ""})` : ""}`);
    if (subs.total > subs.list.length) lines.push(`and ${subs.total - subs.list.length} more`);
    const soft = t.foreground.slice(0, 7) + "b3";
    return h_flex().id(`pane-subs-${p.pane}`).flex_none().gap(6).px(10).h(24).rounded(12).border(1).border_color((on ? t.working : t.foreground).slice(0, 7) + "1f").items_center().cursor_pointer()
      .bg((on ? t.working : t.foreground).slice(0, 7) + (on ? "26" : "14")).text_color(on ? t.working : soft)
      .tooltip([...lines, "Click to choose one"].join("\n"))
      .hover((s) => s.bg((on ? t.working : t.foreground).slice(0, 7) + "40"))
      .on_mouse_down("left", (e, cx) => { this.subsBox = e.bounds ?? this.subsBox; cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        const box = this.subsBox, rows = Math.min(8, subs.total);
        openOverlay({ mod: "workdeck-sub-list", kind: "popup", width: 340, height: 12 + 38 + rows * 48 + 8 + 34, props: { pane: p.pane, parent: terminal, reading: context.by[terminal] }, ...(box ? { at: { x: box.x, y: box.y + box.height + 6 } } : {}) });
      })
      .child(on ? svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900) : svg("mods/workdeck-pane-controls/subagents.svg").size(12).flex_none().text_color(soft))
      .child(label)
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(11).flex_none().text_color(on ? t.working : soft));
  }

  // A Browser tab closed takes its page along, also when it was the last one and no copy of that mod is left to do it.
  /** When a page was last in front and awake: after a while without one, its server ends (workdeck-draw, workdeck-diagram, workdeck-figcraft). */
  seePage() { const f = shared("cockpit.web.front"); if (f?.id && !f.asleep) (this.pageSeen ??= new Map()).set(f.id, Date.now()); }
  pageRested(id) { const at = this.pageSeen?.get(id); if (at === undefined || Date.now() - at < REST) return false; this.pageSeen.set(id, Date.now()); return true; }
  closePages(cx) {
    const map = shared("cockpit.web.pages") ?? {}, here = new Set(panes().map((p) => p.pane));
    this.webSeen ??= new Map();
    const gone = [];
    for (const [pane, id] of Object.entries(map)) {
      if (here.has(pane)) this.webSeen.set(pane, Date.now());
      else if (here.size && this.webSeen.has(pane) && Date.now() - this.webSeen.get(pane) > 2500) gone.push([pane, id]);
    }
    if (!gone.length) return;
    for (const [pane] of gone) this.webSeen.delete(pane);
    setShared("cockpit.web.pages", Object.fromEntries(Object.entries(map).filter(([pane]) => !gone.some(([x]) => x === pane))));
    cx.spawn(async () => {
      const state = JSON.parse(await readTextFile(`${appHome()}/data/cockpit/browser/pages.json`).catch(() => null) ?? "{}");
      for (const [owner, list] of Object.entries(state.owners ?? {}))
        for (const q of list) if (gone.some(([, id]) => id === q.id)) this.browse({ owner }, { op: "tab.close", tab: q.id });
    });
  }

  // ---- A Browser tab: its address and buttons, for cockpit's browser (mods/cockpit-browser/pages.js).
  browse(page, request) {
    exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/cockpit-browser/ctl.mjs`, JSON.stringify({ owner: page.owner, ...request })], { timeout: 10_000 }).catch(() => {});
  }
  browserBar(t) {
    const page = shared("cockpit.web.front"), ink = t.foreground.slice(0, 7), own = (n) => `mods/cockpit-browser/icons/${n}.svg`;
    // The field follows the page, not while something is typed for it.
    const at = page ? `${page.id} ${page.url}` : "";
    if (this.address && at !== this.typed) { this.typed = at; this.address.set_value(page?.url ?? ""); }
    const ui = (message) => () => page && this.browse(page, { op: "ui", message });
    const tool = (id, icon, tip, act, { on = false, off = false } = {}) => div().id(`web-${id}`).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(off ? t.dim : on ? t.accent : t.muted).when(on, (el) => el.bg(t.hover)).when(off, (el) => el.opacity(0.5))
      .tooltip(tip).when(!off, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => { cx.stop_propagation(); if (!off && !recentlyDragged()) act(); })
      .child(svg(own(icon)).size(14));
    const none = !page, wide = this.room() > 420;
    return h_flex().id("web-bar").flex_1().min_w(0).h_full().gap(2).items_center()
      .child(tool("back", "chevron-left", "Back", ui({ type: "back" }), { off: !page?.back }))
      .child(tool("forward", "chevron-right", "Forward", ui({ type: "forward" }), { off: !page?.forward }))
      .child(tool("reload", page?.loading ? "x" : "refresh-cw", page?.loading ? "Stop" : "Reload", ui({ type: page?.loading ? "stop" : "reload" }), { off: none }))
      .child(h_flex().id("web-address").flex_1().min_w(60).h(26).mx(6).px(10).gap(7).items_center().rounded(13).bg(ink + "14").border(1).border_color(ink + "1f").overflow_hidden()
        .tooltip(page?.title || "Search or enter an address")
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
        .child(page?.loading ? svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900) : svg(own("globe")).size(12).flex_none().text_color(t.dim))
        .when(Boolean(this.address), (el) => el.child(Input.new(this.address).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground))))
      .when(wide, (el) => el
        .child(tool("pick", "scan-eye", "Pick an element for the agent", ui({ type: "grab", mode: "copy" }), { off: none, on: page?.grab === "copy" }))
        .child(tool("notes", "message-square-plus", page?.notes ? `${page.notes} note${page.notes === 1 ? "" : "s"}: read or send them` : "Write notes for the agent", ui(page?.notes ? { type: "recap" } : { type: "grab", mode: "annotate" }), { off: none, on: page?.grab === "annotate" || page?.notes > 0 }))
        .child(tool("devtools", "code", "DevTools", ui({ type: "devtools" }), { off: none, on: Boolean(page?.devtools) })))
      .child(tool("more", "more", "Page size, zoom, downloads and more", ui({ type: "menu", name: "more" }), { off: none }));
  }

  // A FigCraft tab has its own header: this bar is away while one is in front (design-full.js).
  stepAside() {
    const front = shared("cockpit.web.front");
    if (designOf(front)) this.wakeDesign(front);
    const tab = spaces().find((s) => s.active)?.tabs.find((x) => x.active)?.id, shown = panes().filter((p) => p.tab === tab), web = shown.find((p) => p.mod === "cockpit-browser");
    const design = web && hasDesign({ page: shared("cockpit.web.titles")?.[web.pane], last: shared("cockpit.web.last")?.[web.pane], opened: opened.at, now: Date.now(), isDesign: designOf }), w = herdrAll.window?.();
    const away = design ? barAway({ design, pane: web.pane, shown: shown.map((p) => p.pane), page: shared("space.page"), only: shared("space.windows")?.only, buttons: w?.buttons, sidebarHidden: find(layout(), "sidebar")?.hidden }) : false;
    this.away = away;
    // Compared with the layout, not with the last look: workdeck-spaces shows the bar again when Herdr starts.
    if (Boolean(find(layout(), "tabs")?.hidden) !== away) run(away ? "layout.hide" : "layout.show", { id: "tabs" });
  }
  // After a restart of the computer the page is back before its server is.
  wakeDesign(page) {
    if (this.designPage !== page.id || this.pageRested(page.id)) { this.designPage = page.id; wake().then((had) => { if (had) this.browse(page, { op: "tab.reload", tab: page.id }); }).catch(() => {}); }
  }
  // ---- A FigCraft tab: the design's name, whether it is saved, and its buttons (mods/workdeck-figcraft).
  designBar(t) {
    const page = shared("cockpit.web.front"), d = designOf(page), own = (n) => `mods/workdeck-figcraft/icons/${n}.svg`;
    const ask = (what) => () => press(page, what).catch(() => {});
    const copy = () => exec("/bin/sh", ["-c", 'if command -v pbcopy >/dev/null; then printf "%s" "$1" | pbcopy; elif command -v wl-copy >/dev/null; then printf "%s" "$1" | wl-copy; else printf "%s" "$1" | xclip -selection clipboard; fi', "sh", promptFor(d)]).then(() => { this.designCopied = Date.now(); }).catch(() => {});
    const copied = Date.now() - (this.designCopied ?? 0) < 2500;
    return h_flex().id("design-bar").flex_1().min_w(0).h_full().gap(8).items_center()
      .child(svg(own("pen")).size(14).flex_none().text_color(t.foreground))
      .child(h_flex().id("design-where").min_w(40).gap(6).items_center().overflow_hidden().tooltip(d.file ? `${d.root}/${d.file}` : d.root)
        .when(this.room() > 460, (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(`${d.root.split("/").pop()}  ›`)))
        .child(div().min_w(0).truncate().text_size(12.8).font_medium().text_color(t.foreground).child(d.name)))
      .when(Boolean(d.file), (el) => el.child(div().flex_none().text_size(11.5).text_color(d.unsaved ? t.working : t.dim).child(d.unsaved ? "Saving…" : "Saved")))
      .child(div().flex_1())
      .child(h_flex().flex_none().gap(2).items_center()
        .when(Boolean(d.file), (el) => el.child(this.button(t, "design-all", svg(own("grid")).size(14), "All designs of this folder", ask("home"))))
        .child(this.button(t, "design-ask", svg(own("copy")).size(14).text_color(copied ? t.accent : t.foreground), copied ? "Copied: paste it to your agent" : "Copy a prompt about this design for an agent", copy))
        .child(this.button(t, "design-outside", svg("mods/workdeck-topbar/icons-external.svg").size(14), "Open in your own browser", () => {
          // A page of its own there: this tab keeps the one it has.
          openOutside(page.url.replace(/([?&]tab=)[^&]*/, `$1${Date.now().toString(16)}`)).catch((e) => herdrAll.notify({ title: "Couldn't open your browser", body: String(e?.message ?? e), level: "error" }));
        }))
        .child(this.button(t, "design-reload", "mods/cockpit-browser/icons/refresh-cw.svg", "Load again from the file", ask("reload"))));
  }

  // ---- A Kubernetes tab: the cluster, what is listed, its search and refresh (mods/kube/topbar.js).
  kubeBar(t, p, d) {
    const ink = t.foreground.slice(0, 7), icons = "mods/kube/icons/";
    // The field follows the panel in front; while it stays, it has what was typed.
    if (this.kubeFind && this.kubePane !== p.pane) { this.kubePane = p.pane; this.kubeText = d.q ?? ""; this.kubeFind.set_value(this.kubeText); }
    const refresh = svg(icons + (d.busy ? "spinner.svg" : "refresh.svg")).size(14);
    const where = d.logs ? `Logs  ${d.logs}` : d.kind;
    return h_flex().id("kube-bar").flex_1().min_w(0).h_full().gap(8).items_center()
      .child(svg(icons + "kube.svg").size(15).flex_none().text_color(d.prod ? t.ansi1 : t.foreground))
      .child(h_flex().id("kube-where").min_w(40).gap(6).items_center().overflow_hidden().tooltip(`${d.cluster}${d.prod ? " (production)" : ""}  ›  ${where}`)
        .child(div().min_w(0).truncate().text_size(12).text_color(d.prod ? t.ansi1 : t.dim).child(`${d.cluster}  ›`))
        .child(div().flex_none().max_w(320).truncate().text_size(12.8).font_medium().text_color(t.foreground).child(where)))
      .when(Boolean(d.count), (el) => el.child(div().flex_none().h(20).px(8).flex().items_center().rounded(10).bg(ink + "14").border(1).border_color(ink + "1f").text_size(11).text_color(t.muted).child(d.count)))
      .child(div().flex_1())
      .when(!d.logs && Boolean(this.kubeFind), (el) => el
        .child(h_flex().id("kube-find").flex_shrink(1).w(Math.min(230, Math.max(110, this.room() * 0.28))).h(26).px(10).gap(7).items_center().rounded(13).bg(ink + "14").border(1).border_color(ink + "1f").overflow_hidden()
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
          .child(svg(icons + "search.svg").size(12).flex_none().text_color(t.dim))
          .child(Input.new(this.kubeFind).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground)))
        .child(this.button(t, "kube-refresh", d.busy ? refresh.spin(900) : refresh, "Refresh (every 5 s while shown)", () => run(`kube.top:${p.pane}:refresh`))));
  }

  // ---- A file or a diff alone in its tab: its name, what changed and its buttons, as file-editor, git-diff and
  // better-changes describe them in shared `workdeck-topbar.bar`. With less room, words give way to icons.
  fileOf(p) {
    const d = shared("workdeck-topbar.bar")?.[p.tab];
    return d && d.mod === p.mod && panes().filter((x) => x.tab === p.tab).length === 1 ? d : null;
  }
  fileBar(t, p, d) {
    const ink = t.foreground.slice(0, 7), room = this.room(), wide = room > 720;
    const ask = (id) => () => run(`${d.mod}.top:${p.tab}:${id}`);
    const still = (el) => el.on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); });
    const chip = (x, on, el) => {
      const pic = x.icon ?? (!wide && x.short), tip = pic && x.label ? `${x.label}\n${x.tip ?? ""}` : x.tip;
      return still(el.id(`file-${x.id}`)).flex_none().h(24).px(pic ? 6 : 9).flex().items_center().rounded(12).text_size(12)
        .text_color(x.off ? t.dim : on ? t.foreground : t.muted).when(on, (e) => e.bg(ink + "24")).when(Boolean(tip), (e) => e.tooltip(tip))
        .when(Boolean(x.off), (e) => e.opacity(0.5))
        .when(!x.off, (e) => e.cursor_pointer().hover((s) => s.bg(ink + "1a").text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); if (!recentlyDragged()) ask(x.id)(); }))
        .child(pic ? svg(pic).size(14) : x.label);
    };
    return h_flex().id("file-bar").flex_1().min_w(0).h_full().gap(8).items_center()
      .when(Boolean(d.back), (el) => el.child(this.button(t, "file-back", "mods/workspace-chrome/chevron-left.svg", "Back to what was shown before (B)", ask("back"))))
      .child(still(h_flex().id("file-name")).min_w(60).flex_shrink(1).gap(7).items_center().overflow_hidden().tooltip(d.tip || d.name)
        .when(Boolean(d.pick), (el) => el.cursor_pointer())
        .on_click((e, cx) => { cx.stop_propagation(); if (recentlyDragged()) return; if (d.pick) ask(d.pick)(); else if (d.soft && e.click_count === 2) ask("keep")(); })
        .when(Boolean(d.menu), (el) => el.on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); ask("menu")(); }))
        .child(svg(d.icon).size(14).flex_none().text_color(t.foreground))
        .child(div().min_w(0).truncate().text_size(12.8).font_medium().text_color(t.foreground).when(Boolean(d.soft), (el) => el.font_family("Geist Mono").italic()).child(d.name))
        .when(Boolean(d.dirty), (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.foreground)))
        .when(Boolean(d.pick), (el) => el.child(svg("mods/workspace-chrome/chevron-down.svg").size(11).flex_none().text_color(t.dim)))
        .when(Boolean(d.text) && room > 560, (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(d.text))))
      .when(d.add > 0 || d.del > 0, (el) => el.child(h_flex().flex_none().gap(5).text_size(11.5)
        .when(d.add > 0, (x) => x.child(div().text_color(t.ansi2).child(`+${d.add}`)))
        .when(d.del > 0, (x) => x.child(div().text_color(t.ansi1).child(`−${d.del}`)))))
      .when(Boolean(d.nav), (el) => el.child(h_flex().flex_none().items_center()
        .child(this.button(t, "file-prev", "mods/workspace-chrome/chevron-left.svg", d.nav.prev, ask("prev")))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(d.nav.at))
        .child(this.button(t, "file-next", "mods/workspace-chrome/chevron-right.svg", d.nav.next, ask("next")))))
      .child(div().flex_1())
      .when(Boolean(d.group), (el) => el.child(h_flex().flex_none().h(26).p(2).gap(1).items_center().rounded(13).bg(ink + "14").border(1).border_color(ink + "1f")
        .children(d.group.items.map((x) => chip(x, d.group.on === x.id, div()).h(20).rounded(10)))))
      .child(h_flex().flex_none().gap(2).items_center().children(d.items.map((x) => chip(x, x.on, div()))));
  }

  title(t, p) {
    const label = p.terminal ? terminals().find((k) => k.address === p.terminal)?.labels?.["pane-name"] : null;
    const given = herdrAll.agents?.()?.find((a) => (p.terminal && a.address === p.terminal) || a.pane === p.pane)?.pane_name;
    const name = label || diffName(p) || (p.mod === "kube" && (!p.name || p.name === "kube") ? "Kubernetes" : p.name) || given || agentTitle(p) || p.program?.name || (p.mod === "kube" ? "Kubernetes" : p.mod) || "Terminal";
    const known = Boolean(context.by[p.terminal]) || loading(p), named = Boolean(label || p.name || given || p.title);
    const target = { pane: p.pane, terminal: p.terminal };
    const icon = p.program?.icon;
    const more = [p.program?.name !== name ? p.program?.name : "", folder(p.cwd)].filter(Boolean).join("  ");
    const beside = p.program?.agent ? folder(p.cwd) : more; // the icon says which agent it is
    return h_flex().id("top-title").min_w(40).gap(7).items_center().overflow_hidden().when(known, (el) => el.max_w(Math.max(90, this.room() * 0.34)))
      .tooltip([name, more].filter(Boolean).join("\n"))
      .on_click((e) => { if (e.click_count === 2 && this.has.rename) openOverlay({ mod: "workdeck-rename", kind: "dialog", width: 380, props: { target } }); })
      .when(this.has.menu, (el) => el.on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "workdeck-menu", kind: "popup", width: 228, height: 320, props: { tab: "pane", target } });
      }))
      .when(Boolean(icon), (el) => el.child(p.program.tint ? svg(icon).size(14).flex_none().text_color(t.foreground) : image(icon).size(14).flex_none()))
      .child(named || !loading(p) ? div().min_w(0).truncate().text_size(12.8).font_medium().text_color(t.foreground).child(name) : this.ghost(t, "title", 130, 12))
      .when(!known && Boolean(beside), (el) => el.child(div().min_w(0).truncate().text_color(t.dim).child(beside)));
  }

  // A space's own window (workdeck-spaces/own.sh): the title, how full the context is, and where this is. The buttons come
  // under the pointer.
  quiet(t, p, space, pad) {
    const c = p?.terminal ? context.by[p.terminal] : null, pct = c?.max && c.used ? Math.min(100, Math.round((c.used / c.max) * 100)) : null, color = pct >= 90 ? t.blocked : t.working;
    return h_flex().id("tabs-root").size_full().min_w(0).px(14).pl(Math.max(14, pad)).gap(12).items_center().text_size(12).bg(t.chrome)
      .on_size_change(({ width }) => { this.barWidth = this.width = width; })
      .on_hover((on, cx) => { if (on) { this.over = true; cx.notify(); } })
      .children(p ? [this.title(t, p)] : [])
      .when(pct !== null, (el) => el.child(h_flex().id("own-context").flex_none().h(22).px(9).gap(6).items_center().rounded(11).bg(color + "1f").text_color(color).font_medium()
        .child(div().size(7).rounded(4).bg(color)).child(`${pct}% of context`)))
      .child(div().flex_1())
      .child(div().flex_none().max_w(260).truncate().text_color(t.dim).child([space?.name, shared("space.branch")].filter(Boolean).join("  ·  ")));
  }

  // While the text of a closed tab is read there: its name, and what can be done with it.
  readBar(t, pad, read) {
    const space = spaces().find((s) => s.id === shared("space.page").space), m = read.at ? Math.max(0, Math.floor((Date.now() - read.at) / 60000)) : null;
    const act = (id, label, main) => h_flex().id(`read-${id}`).flex_none().h(26).px(10).items_center().rounded(7).text_size(12).font_medium().cursor_pointer().bg(main ? t.ansi6 : t.foreground.slice(0, 7) + "0f").text_color(main ? t.background : t.foreground).hover((s) => s.opacity(0.88))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run(`workdeck-space-page.${id}`)).child(label);
    const icon = read.icon ? (read.tint ? svg(read.icon).size(14).text_color(t.foreground) : image(read.icon).size(14)) : svg("mods/workspace-chrome/terminal.svg").size(14).text_color(t.muted);
    return h_flex().id("tabs-root").size_full().min_w(0).px(14).pl(Math.max(14, pad)).gap(9).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_size_change(({ width }) => { this.barWidth = this.width = width; })
      .child(act("back", `‹  ${space?.name ?? "Back"}`)).child(icon.flex_none()).child(div().min_w(0).truncate().text_size(12.8).font_medium().text_color(t.foreground).child(read.title))
      .child(div().flex_none().px(9).h(20).flex().items_center().rounded(10).bg(t.working.slice(0, 7) + "1f").text_size(11.5).text_color(t.working).child(`${read.agent ? "Last used" : "Closed"}${m === null ? (read.agent ? " earlier" : "") : m < 1 ? " just now" : m < 60 ? ` ${m}m ago` : m < 1440 ? ` ${Math.floor(m / 60)}h ago` : ` ${Math.floor(m / 1440)}d ago`}`))
      .child(div().flex_1()).child(act("find", "Find")).child(act("copy", "Copy all")).child(act("again", read.action, true));
  }

  // Over a space's page (workdeck-space-page): search, and a new space.
  pageBar(t, pad) {
    const read = shared("space.page")?.read;
    if (read) return this.readBar(t, pad, read);
    return h_flex().id("tabs-root").size_full().min_w(0).px(14).pl(Math.max(14, pad)).gap(12).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_size_change(({ width }) => { this.barWidth = this.width = width; }).child(div().flex_1())
      .child(h_flex().id("page-search").w(340).h(26).pl(10).pr(8).items_center().rounded(8).bg(t.foreground.slice(0, 7) + "0a").border(1).border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("mod.open", { name: "picker" }))
        .child(div().flex_1().text_size(12).text_color(t.dim).child("Search spaces, tabs and folders"))
        .child(div().px(7).rounded(5).bg(t.foreground.slice(0, 7) + "0f").text_size(11).text_color(t.muted).child("⌘P")))
      .child(div().flex_1());
  }

  button(t, id, icon, tip, action) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => { cx.stop_propagation(); if (!recentlyDragged()) action(); })
      .child(typeof icon === "string" && icon.endsWith(".svg") ? svg(icon).size(14) : icon);
  }

  render(cx) {
    const t = theme();
    const now = Date.now();
    const space = spaces().find((s) => s.active);
    const p = this.current();
    const stop = (_e, cx) => cancelModDrag(herdrAll, cx);
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : Math.max(sidebar?.min ?? 0, sidebar?.size?.px ?? 0)))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    // Sidebar tabs: the titled children of the right panel's stack (Git, Beads). They sit above
    // the panel, apart from the terminal tabs, and look like them.
    const sideTabs = (body?.children ?? []).filter((c) => c.title && !isOff(c.id));
    // The panel of a part that was just turned off goes back to the files.
    if (body && isOff(body.active) && this.leftOff !== body.active) { this.leftOff = body.active; cx.timer.after(0, () => run("layout.select", { stack: "panel-body", child: "files" })); } else if (!isOff(body?.active)) this.leftOff = null;
    const sideIds = sideTabs.map((c) => c.id);
    this.syncPanel(space, panel, body, [...enabled, ...sideIds]);

    const sideOpen = Boolean(panel && !panel.hidden);
    // As wide as it is drawn: dragged past its limits, the size goes on while the panel stops there.
    const panelWidth = panel?.size?.px ? Math.min(panel.max ?? Infinity, Math.max(panel.min ?? 0, panel.size.px)) : 0;
    const SIDE_ICONS = { "git-panel": "git-branch", beads: "circle-check", "branch-issue": "circle-check", "branch-pr": "mods/workdeck-topbar/pull-request.svg", files: "folder", "file-explorer": "folder", "workdeck-asks": "mods/workdeck-asks/inbox.svg", "cockpit-browser": "mods/cockpit-browser/icons/globe.svg" };
    const sideIcon = (c) => {
      const name = SIDE_ICONS[c.content?.mod] ?? "square";
      return name.endsWith(".svg") ? name : `mods/workspace-chrome/${name}.svg`;
    };
    const prChecks = checksOf(space?.id);
    const sideTab = (c) => {
      const on = (sideOpen || Boolean(this.sideBusy)) && body?.active === c.id;
      return h_flex().id(`side-${c.id}`).h(29).px(7).gap(6).rounded(7).items_center().flex_none().text_size(12.8)
        .border(1).border_color(on ? t.border : t.chrome).bg(on ? t.raised : t.chrome)
        .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.bg(t.hover))
        .tooltip(on ? `Hide ${c.title}` : `Show ${c.title}`)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          if (recentlyDragged()) return;
          if (on) this.toggleSide(cx);
          else { run("layout.select", { stack: "panel-body", child: c.id }); run("layout.show", { id: "panel" }); }
        })
        .child(svg(sideIcon(c)).size(14).flex_none().text_color(on ? t.foreground : t.muted))
        .child(c.title)
        .when(c.id === INBOX && asksWaiting().length > 0, (el) => el.child(div().flex_none().px(5).h(16).rounded(8).flex().items_center().text_size(10.5).font_bold()
          .bg(t.blocked + "2e").text_color(t.blocked).child(String(asksWaiting().length))))
        .when(c.content?.mod === "branch-pr" && Boolean(prChecks), (el) => el.child(checksMark(t, prChecks)));
    };
    // Those that don't fit go into a menu.
    const waits = asksWaiting().length, sideRoom = Math.max(120, (panelWidth || 400) - 44);
    const side = fitTabs(sideTabs.map((c) => ({ id: c.id, title: c.title, badge: c.id === INBOX ? waits : c.content?.mod === "branch-pr" ? prChecks?.failed ?? 0 : 0, mark: c.content?.mod === "branch-pr" && Boolean(prChecks), c })), sideRoom, sideOpen ? body?.active : null);
    const sideMore = () => {
      const badge = side.hidden.reduce((sum, x) => sum + x.badge, 0);
      return h_flex().id("side-more").h(29).min_w(MORE).px(8).gap(5).rounded(7).items_center().justify_center().flex_none().text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(`More: ${side.hidden.map((x) => x.title).join(", ")}`)
        .on_mouse_down("left", (e, cx) => { this.moreBox = e.bounds ?? this.moreBox; cancelModDrag(herdrAll, cx); })
        .on_click(() => this.openMore(side.hidden.map((x) => ({ id: x.id, title: x.title, badge: x.badge, icon: sideIcon(x.c) }))))
        .child(svg("mods/workspace-chrome/chevron-down.svg").size(14).flex_none())
        .when(badge > 0, (el) => el.child(div().flex_none().px(5).h(16).rounded(8).flex().items_center().text_size(10.5).font_bold().bg(t.blocked + "2e").text_color(t.blocked).child(String(badge))));
    };
    // Open: with the icon as wide as the panel (8 px beside it, 10 px here), so the icon is at its left edge and the tabs follow.
    // Closed or closing: folded away, and the icon goes to the right end.
    const unfolded = this.sideGoing ? this.sideGoing === "open" : sideOpen || Boolean(this.sideBusy && !sideOpen && this.sideWas);
    if (this.sideWas !== undefined && this.sideWas !== unfolded) this.sideUntil = now + SIDE_TIME + 80;
    this.sideWas = unfolded;
    if (panel && !sideOpen && !this.sideBusy && !checking() && shared("my-panel.shown") !== "closed") cx.spawn(async () => { setShared("my-panel.shown", "closed"); });
    const sideTime = now < (this.sideUntil ?? 0) ? SIDE_TIME : 1; // dragging the panel's edge isn't followed slowly
    const sideZone = () => h_flex().id("side-tabs").flex_none().h_full().overflow_hidden().w(unfolded ? sideRoom : 0).opacity(unfolded ? 1 : 0)
      .transition("width", { duration: sideTime, easing: "ease-out" }).transition("opacity", { duration: sideTime, easing: "ease-out" })
      .child(h_flex().w(sideRoom).h_full().flex_none().items_center().gap(3)
        .children(side.shown.map((x) => sideTab(x.c))).when(side.hidden.length > 0, (el) => el.child(sideMore())));
    const sideIconButton = () => h_flex().id("side-toggle").h(28).min_w(28).px(6).gap(5).flex_none().items_center().justify_center().rounded(7).cursor_pointer()
      .text_color(unfolded ? t.foreground : t.muted).hover((el) => el.bg(t.hover).text_color(t.foreground))
      .tooltip(`${unfolded ? "Hide" : "Show"} the right sidebar (⌃⌘G)`).on_mouse_down("left", stop)
      .on_click((_e, cx) => { if (!recentlyDragged()) this.toggleSide(cx); })
      .child(svg("mods/workdeck-topbar/sidebar-right.svg").size(15).flex_none().text_color(unfolded ? t.foreground : t.muted))
      .when(!unfolded && waits > 0, (el) => el.child(div().flex_none().px(5).h(16).rounded(8).flex().items_center().text_size(10.5).font_bold().bg(t.blocked + "2e").text_color(t.blocked).child(String(waits))));

    if (p) this.blank = null;
    if (!checking()) this.startCount(cx, p?.terminal && context.by[p.terminal] ? p.terminal : null);
    const view = p && this.viewing(p);
    const own = (name) => `mods/workdeck-pane-controls/${name}.svg`;
    const canMove = this.has.menu && p && (Boolean(p.terminal) || (herdrAll.commands?.() ?? []).some((c) => c.name === "pane.move" && (c.args ?? []).some((a) => a.name === "space")));
    const only = shared("space.windows")?.only;
    if (p?.mod === "cockpit-browser" && !this.away && !checking()) cx.spawn(async () => this.stepAside()); // at once, not at the next look
    if (shared("space.page") && !only) return this.pageBar(t, lightsPadding);
    const tools = p && (view || ["cockpit-browser", "workdeck-db-explorer", "kube", "workdeck-setup-check", "workdeck-tests"].includes(p.mod) || this.fileOf(p)); // these need their bar
    if (only && !sideOpen && !this.sideBusy && !this.over && !tools) return this.quiet(t, p, space, lightsPadding);
    return h_flex().id("tabs-root").when(Boolean(only), (el) => el.on_hover((on, cx) => { if (!on) { this.over = false; cx.notify(); } })).on_size_change(({ width }) => { this.barWidth = width; globalThis[Symbol.for("workdeck-topbar.width")] = width; }).size_full().min_w(0).px(12).pl(Math.max(14, lightsPadding)).gap(3).items_center().text_size(12)
      .bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_down_out(() => clearJsDrag(herdrAll))
      .on_mouse_move((e) => trackDragMove(herdrAll, e, now))
      .on_mouse_up("left", (e, cx) => { if (finishJsDrag(herdrAll, cx, null, Date.now(), e?.position)) cx.notify(); })
      .child(h_flex().id("top-info").flex_1().min_w(0).h_full().gap(12).items_center().overflow_hidden()
        .on_size_change(({ width }, cx) => { if (width !== this.width) { this.width = width; cx.notify(); } })
        .children(!p ? this.waiting(t) : this.fileOf(p) ? [this.fileBar(t, p, this.fileOf(p))] : p.mod === "cockpit-browser" ? [drawingOf(shared("cockpit.web.front")) ? drawBar(this, t, shared("cockpit.web.front"), drawingOf(shared("cockpit.web.front"))) : diagramOf(shared("cockpit.web.front")) ? diagramBar(this, t, shared("cockpit.web.front"), diagramOf(shared("cockpit.web.front"))) : designOf(shared("cockpit.web.front")) ? this.designBar(t) : this.browserBar(t)]
          : p.mod === "workdeck-db-explorer" && shared("workdeck-db-explorer.top")?.[p.pane] ? [dbBar(this, t, p, shared("workdeck-db-explorer.top")[p.pane])]
          : p.mod === "workdeck-setup-check" ? [checkBar(this, t)]
          : p.mod === "workdeck-tests" && shared("workdeck-tests.top")?.[space?.id] ? [testsBar(this, t, shared("workdeck-tests.top")[space.id])]
          : p.mod === "kube" && shared("kube.top")?.[p.pane] ? [this.kubeBar(t, p, shared("kube.top")[p.pane])] : view ? [this.back(t, view), this.subagents(t, p, view)].filter(Boolean) : [this.title(t, p), this.usage(t, p), this.subagents(t, p)].filter(Boolean)))
      .when(Boolean(p), (el) => el
        .when(Boolean(canMove), (el) => el.child(this.button(t, "top-move", own("move-space"), "Move to another workspace", () =>
          openOverlay({ mod: "workdeck-menu", kind: "popup", width: 228, height: 320, props: { tab: "move-space", target: { kind: "pane", pane: p.pane, terminal: p.terminal, space: space?.id ?? null } } }))))
        .child(this.button(t, "top-right", own("split-right"), "Split right", () => run("pane.split", { direction: "right", pane: p.pane })))
        .child(this.button(t, "top-down", own("split-down"), "Split down", () => run("pane.split", { direction: "down", pane: p.pane })))
        .child(this.button(t, "top-zoom", own(p.zoomed ? "unzoom" : "zoom"), p.zoomed ? "Restore window" : "Zoom window", () => run("pane.zoom", { pane: p.pane })))
        .child(this.button(t, "top-close", own("close"), "Close window", () => (p.mod === "file-editor" && panes().every((x) => x.tab !== p.tab || x.pane === p.pane || x.mod === "file-explorer") ? run("tab.close", { id: p.tab }) : run("pane.close", { pane: p.pane })))))
      .when(sideTabs.length > 0, (el) => el.child(div().w(1).h(18).mx(4).flex_none().bg(t.border)).child(sideIconButton()).child(sideZone()))
      .when(w?.buttons, (el) => el
        .child(this.button(t, "minimize", "−", "Minimize", () => run("window.minimize")))
        .child(this.button(t, "maximize", "□", "Maximize", () => run("window.maximize")))
        .child(this.button(t, "close-window", own("close"), "Close", () => run("window.close"))));
  }
}
