// A space's page, in place of its terminal: what waits for you, and its tabs as cards. A click on a space (workdeck-spaces)
// opens it; a card opens its tab. Shared "space.page" is {space, tab} while it shows. The terminal behind it is hidden,
// and the keyboard is here, so nothing typed reaches it.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import * as herdrAll from "herdr";
import { spaces, panes, terminals, run, theme, shared, setShared, layout, openOverlay, home, appHome, exec, props, closeOverlay, nextCommand } from "herdr";
import { card, follow, waiting, ago, LABEL } from "./page.js";
import { Closed, menuView, readKey } from "./closed-view.js";
import { Facts, BranchMenu } from "./facts-view.js";
import { startModDrag, trackDragMove, finishJsDrag, recentlyDragged, clearJsDrag } from "./drag.js";

const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const ICONS = { "Setup check": "mods/workspace-chrome/circle-check.svg", Browser: "mods/cockpit-browser/icons/globe.svg", FigCraft: "mods/workdeck-agents/design.svg", Drawing: "mods/workdeck-agents/drawing.svg", "DB Explorer": "mods/workdeck-db-explorer/icons-database.svg", Kubernetes: "mods/kube/icons/kube.svg", Files: "mods/workspace-chrome/folder.svg", Changes: "mods/workspace-chrome/git-compare.svg" };
const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean));
const checking = () => typeof herdrAll.checking === "function" && herdrAll.checking();
const tilde = (p) => (p === home() ? "~" : p?.startsWith(`${home()}/`) ? `~${p.slice(home().length)}` : p ?? "");

export default class SpacePage extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.at = 0;
    if (props()?.menu) { if (!checking()) this.handle.focus(); return; } // the menu of a closed tab
    if (props()?.branches) { this.branches = new BranchMenu(this, cx); return; } // the menu of the branch
    this.closed = new Closed(this); this.facts = new Facts();
    if (checking()) return;
    cx.spawn(async (cx) => { for (;;) { const c = await nextCommand(); if (c === "focus") this.handle.focus(); else this.closed.act(c, this.model(shared("space.page")), cx); } });
    cx.timer.every(100, (cx) => this.tick(cx));
  }
  tick(cx) {
    const list = spaces(), front = list.find((s) => s.active), was = shared("space.page") ?? null;
    if (!list.length) return;
    const page = follow(was, { spaces: list.map((s) => s.id), space: front?.id, tab: front?.tabs?.find((x) => x.active)?.id, tabs: (front?.tabs ?? []).map((x) => x.id) }, Date.now());
    if (page !== was) setShared("space.page", page);
    const node = find(layout(), "space-page"), work = find(layout(), "work-body");
    if (!node || !work) return;
    if (Boolean(node.hidden) === Boolean(page)) run(page ? "layout.show" : "layout.hide", { id: "space-page" });
    if (Boolean(work.hidden) !== Boolean(page)) run(page ? "layout.hide" : "layout.show", { id: "work-body" });
    // Choosing the space gives its terminal the keyboard: it comes here.
    const key = page ? `${page.space} ${page.tab}` : null;
    if (key !== this.shown) { this.shown = key; this.at = 0; this.until = Date.now() + 1200; cx.notify(); }
    // At once when it opens. Later a popup may have it, and when that closes Herdr gives it to the hidden terminal: back here.
    if (page && Date.now() < this.until && !this.closed.typing) { if (!this.handle.is_focused()) this.handle.focus(); else if (page.tab !== undefined) this.until = 0; }
    else if (page && !this.closed.typing && !this.handle.is_focused() && herdrAll.window()?.active && !this.asking && Date.now() - (this.askedAt ?? 0) > 200) {
      this.asking = true;
      exec("/bin/sh", ["-c", 'HERDR_APP_HOME="$1" exec "$(command -v herdr-app || echo "$HOME/.local/bin/herdr-app")" status', "sh", appHome()], { timeout: 3000 })
        .then((r) => { if (shared("space.page") && !JSON.parse(r.stdout).overlays.some((x) => x !== "toast" && x !== "workdeck-toast")) this.handle.focus(); }, () => {}).catch(() => {})
        .finally(() => { this.asking = false; this.askedAt = Date.now(); });
    }
    // Only a change of what it shows draws it again.
    if (page) { const m = this.model(page); this.closed.tick(m, cx); if (m && !page.read) this.facts.tick(m, cx); const now = JSON.stringify(m); if (now !== this.drawn) { this.drawn = now; cx.notify(); } }
  }
  model(page) {
    const w = spaces().find((s) => s.id === page?.space);
    if (!w) return null;
    const ids = new Set((w.tabs ?? []).map((x) => x.id)), own = panes().filter((p) => ids.has(p.tab)), asks = waiting(shared("workdeck-asks.list"), shared("workdeck-asks.gone"), own);
    const labels = Object.fromEntries(terminals().filter((k) => k.labels?.["pane-name"]).map((k) => [k.address, k.labels["pane-name"]]));
    const cards = (w.tabs ?? []).map((x) => card(x, own, { asks, labels, pages: shared("cockpit.web.titles") ?? {}, since: shared("agents.since") ?? {} }));
    const at = own.find((p) => p.cwd), blocked = cards.find((c) => c.status === "blocked");
    const ask = asks[0] ? { pane: asks[0].pane, who: own.find((p) => p.pane === asks[0].pane)?.program?.name ?? "An agent", text: asks[0].text, more: asks.length - 1 } : blocked ? { pane: blocked.pane, who: blocked.kind, text: blocked.title, more: 0 } : null;
    return { id: w.id, name: w.name || "Space", folder: at?.cwd || w.folder, branch: at?.branch ?? "", cards, ask, machine: w.machine ?? null, root: w.folder || at?.cwd || "", open: own.map((p) => p.terminal).filter(Boolean), own: (shared("space.windows")?.ids ?? []).includes(w.id), minute: Math.floor(Date.now() / 60000) };
  }
  // Its terminal comes in front; for a space with a window of its own, there.
  open(m, pane) {
    if (m.own) return run(pane ? `workdeck-spaces.go:${m.id}:${pane}` : `workdeck-spaces.window:${m.id}`);
    setShared("space.page", null);
    if (pane) run("pane.focus", { pane });
    run("layout.show", { id: "work-body" }); run("layout.hide", { id: "space-page" });
  }
  leave(m) {
    const ids = shared("space.windows")?.ids ?? [], other = m.own && spaces().find((s) => !ids.includes(s.id));
    if (other) run("space.select", { id: other.id });
    this.open({ ...m, own: false }, null);
  }
  key(e, m, cols, cx) {
    if (e.key === "escape" && this.closed.escape(m, cx)) return cx.stop_propagation();
    if (this.closed.typing || readKey()) return;
    const n = m.cards.length, step = { left: -1, right: 1, up: -cols, down: cols }[e.key];
    if (step) this.at = Math.max(0, Math.min(n - 1, this.at + step));
    else if (e.key === "enter") return this.open(m, m.cards[this.at]?.pane ?? null);
    else if (e.key === "escape") return this.leave(m);
    else return;
    cx.stop_propagation(); cx.notify();
  }
  button(t, id, label, main, act) {
    return h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(7).cursor_pointer().text_size(12).font_medium()
      .bg(main ? t.ansi6 : t.foreground.slice(0, 7) + "0f").text_color(main ? t.background : t.foreground).hover((s) => (main ? s.opacity(0.88) : s.bg(t.hover)))
      .on_click((_e, cx) => { cx.stop_propagation(); act(); }).child(label);
  }
  pill(t, status) {
    const color = { blocked: t.blocked, working: t.working, done: t.done }[status] ?? t.muted;
    return h_flex().flex_none().h(18).px(7).gap(5).items_center().rounded(9).bg(color.slice(0, 7) + "1f").text_size(11).font_medium().text_color(color)
      .child(div().size(6).flex_none().rounded(3).bg(color)).child(LABEL[status] ?? "Idle");
  }
  card(t, m, c, i) {
    const p = c.program, picture = ICONS[c.kind] ?? (c.mod ? "mods/workspace-chrome/square.svg" : null);
    const icon = picture ? svg(picture).size(12).text_color(t.foreground) : p?.icon ? (p.tint ? svg(p.icon).size(12).text_color(t.foreground) : image(p.icon).size(12)) : svg("mods/workspace-chrome/terminal.svg").size(12).text_color(t.foreground);
    return v_flex().id(`card-${c.tab}`).flex_1().min_w(0).p(11).gap(6).rounded(10).bg(t.surface ?? t.raised).border(1).cursor_pointer()
      .border_color(c.status === "blocked" ? t.blocked : i === this.at ? t.ansi6 + "a6" : t.border).hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (e) => startModDrag(herdrAll, { kind: "tab", tab: c.tab, label: c.title, x: e.position.x, y: e.position.y }, Date.now()))
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); clearJsDrag(herdrAll); openOverlay({ mod: "workdeck-menu", kind: "popup", width: 228, height: 260, props: { tab: "tab", target: { id: c.tab, space: m.id } }, ...(e.position ? { at: { x: e.position.x, y: e.position.y } } : {}) }); })
      .on_click(() => { if (!recentlyDragged()) this.open(m, c.pane); })
      .child(h_flex().gap(7).items_center().text_size(11.5).text_color(t.muted)
        .child(h_flex().size(18).flex_none().items_center().justify_center().rounded(5).bg(t.foreground.slice(0, 7) + "1f").child(icon))
        .child(div().flex_1().min_w(0).truncate().child(c.kind + (c.more > 0 ? `  +${c.more}` : "")))
        .when(c.at > 0, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(Date.now() - c.at)))))
      .child(div().truncate().text_size(13).font_medium().text_color(t.foreground).child(c.title))
      .child(div().truncate().h(16).text_size(11.5).text_color(t.muted).child(c.line))
      .child(h_flex().child(this.pill(t, c.status)));
  }
  render() {
    if (this.branches) return this.branches.render();
    if (props()?.menu) return menuView(this, props().menu, () => closeOverlay(props().overlay));
    const t = theme(), page = shared("space.page"), m = checking() ? null : this.model(page), root = v_flex().id("space-page").size_full().min_h(0).bg(t.background).track_focus(this.handle)
      .on_size_change(({ width }, cx) => { if (width !== this.width) { this.width = width; cx.notify(); } });
    if (!m) return root;
    const cols = (this.width ?? 800) > 1250 ? 3 : (this.width ?? 800) > 560 ? 2 : 1, color = (shared("space.colors") ?? {})[m.id] ?? "ansi6";
    const rows = Array.from({ length: Math.ceil(m.cards.length / cols) }, (_x, r) => m.cards.slice(r * cols, r * cols + cols));
    if (page.read) return root.on_key_down((e, cx) => this.key(e, m, cols, cx)).child(v_flex().flex_1().min_h(0).p(12).child(this.closed.reader(t)));
    return root.on_key_down((e, cx) => this.key(e, m, cols, cx))
      .on_mouse_down("left", () => this.handle.focus())
      .on_mouse_move((e) => trackDragMove(herdrAll, e, Date.now()))
      .on_mouse_up("left", (e, cx) => { if (finishJsDrag(herdrAll, cx, null, Date.now(), e?.position)) cx.notify(); })
      .child(v_flex().id("space-page-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(18).py(16).gap(11)
        .child(h_flex().flex_none().gap(11).items_center()
          .child(h_flex().size(32).flex_none().items_center().justify_center().rounded(9).bg(color.startsWith("#") ? color : MARK[color] ?? t[color]).text_size(14).font_bold().text_color("#ffffff").child([...m.name][0].toUpperCase()))
          .child(v_flex().flex_1().min_w(0).gap(2).child(div().truncate().text_size(15).font_semibold().text_color(t.foreground).child(m.name))
            .child(div().truncate().text_size(11.5).text_color(t.muted).child(tilde(m.folder))))
          .children(m.own ? [this.button(t, "page-back", "Move to main window", false, () => run(`workdeck-spaces.back:${m.id}`)), this.button(t, "page-show", "Show window", true, () => this.open(m, null))]
            : [this.button(t, "page-rename", "Rename", false, () => run("space.rename", { id: m.id })), ...(/[^A-Za-z0-9]/.test(m.id) ? [] : [this.button(t, "page-window", "Open in separate window", false, () => run(`workdeck-spaces.window:${m.id}`))]), this.button(t, "page-open", "Open", true, () => this.open(m, null))]))
        .when(Boolean(m.ask), (el) => el.child(h_flex().id("page-ask").flex_none().gap(10).px(12).py(9).items_center().rounded(10).bg(t.blocked.slice(0, 7) + "17")
          .child(div().size(8).flex_none().rounded(4).bg(t.blocked))
          .child(v_flex().flex_1().min_w(0).gap(2).child(div().truncate().text_size(12.5).font_medium().text_color(t.foreground).child(`${m.ask.who} is asking you something${m.ask.more > 0 ? `, and ${m.ask.more} more` : ""}`))
            .child(div().truncate().text_size(11.5).text_color(t.muted).child((m.ask.text ?? "").split("\n")[0])))
          .child(this.button(t, "page-answer", "Answer", false, () => this.open(m, m.ask.pane)))))
        .children([this.facts.row(t, m)].filter(Boolean))
        .child(h_flex().flex_none().pt(4).px(2).items_center().child(div().flex_1().text_size(11.5).font_medium().text_color(t.dim).child("Tabs"))
          .child(div().text_size(11).text_color(t.dim).child("Drag a tab onto another space to move it")))
        .children(rows.map((r, n) => h_flex().flex_none().gap(10).items_start().children(r.map((c, k) => this.card(t, m, c, n * cols + k))).children(Array.from({ length: cols - r.length }, () => div().flex_1()))))
        .child(h_flex().id("page-new").flex_none().h(34).items_center().justify_center().rounded(10).border(1).border_color(t.border).cursor_pointer().text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => (m.own ? run("tab.new", { space: m.id, focus: false }) : run("mod.open", { name: "workdeck-new-menu" }))).child("+  New tab in this space"))
        .when(!m.machine, (el) => el.child(this.closed.list(t, m, (this.width ?? 800) > 560))));
  }
}
