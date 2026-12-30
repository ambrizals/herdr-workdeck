// The list behind the top bar's subagents button: the agent itself, then its subagents with how they
// are doing and how long they took. A choice shows that one in the window, like a tab (the top bar
// opens it: workdeck-topbar/view.js). props: { pane, parent, reading }.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import * as herdrAll from "herdr";
import { appHome, exec, theme, props, run, shared, setShared, terminals, openOverlay, closeOverlay } from "herdr";
import { rowsOf, WORD } from "./own-rows.js";

export default class SubList extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.reading = p.reading ?? null;
    if (!p.parent || (typeof herdrAll.checking === "function" && herdrAll.checking())) return;
    // Read again while it is open: one may finish.
    cx.timer.every(3000, (cx) => cx.spawn(async (cx) => {
      if (this.busy) return;
      this.busy = true;
      try {
        const ask = (globalThis[Symbol.for("workdeck-topbar.ask")] ?? ((_cx, _job, _question, slow) => slow()));
        const got = await ask(cx, "context", { names: [p.parent], file: "topbar" }, async () => {
          const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-pane-controls/context.mjs`, p.parent], { timeout: 10000 });
          return r.code === 0 ? JSON.parse(r.stdout) : null;
        });
        const now = got?.[p.parent];
        if (now?.subs) { this.reading = now; cx.notify(); }
      } catch { /* the last reading stays */ } finally { this.busy = false; }
    }));
  }
  choose(row) {
    const p = props();
    setShared("workdeck-topbar.pick", { at: Date.now(), pane: p.pane, parent: p.parent, row });
    run("workdeck-topbar.pick");
    closeOverlay(p.overlay);
  }
  render() {
    const t = theme(), p = props() ?? {}, rows = rowsOf(this.reading), list = rows.filter((r) => !r.more);
    const v = shared("workdeck-subagents.view");
    const open = v && v.pane === p.pane && terminals().some((k) => k.address === v.terminal && k.state === "live") ? v.id : null;
    const item = (id, on, act) => h_flex().id(id).w_full().flex_none().px(9).gap(9).items_center().rounded(8).cursor_pointer()
      .when(on, (el) => el.bg(t.raised)).hover((s) => s.bg(t.hover)).on_click(() => act());
    const all = () => { closeOverlay(p.overlay); openOverlay({ mod: "workdeck-subagents", kind: "dialog", width: 0.8, height: 0.85, props: { agent: this.reading.agent, session: this.reading.subs.session } }); };
    return v_flex().id("sub-list").size_full().min_h(0).p(6).bg(t.popover).text_size(13)
      .child(item("sub-main", !open, () => this.choose(null)).h(36)
        .child(svg("mods/workspace-chrome/terminal.svg").size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().text_color(t.foreground).font_medium().child("Main agent"))
        .when(!open, (el) => el.child(svg("mods/workspace-chrome/circle-check.svg").size(13).flex_none().text_color(t.accent))))
      .child(div().h(1).mx(4).my(1).flex_none().bg(t.border))
      .child(v_flex().id("sub-rows").flex_1().min_h(0).gap(2).overflow_y_scrollbar().children(list.map((r) => {
        const color = { running: t.working, completed: t.done, failed: t.blocked }[r.state] ?? t.dim, on = open === r.open.pick;
        const mark = r.state === "running" ? svg("mods/workspace-chrome/spinner.svg").spin(900)
          : svg(`mods/workspace-chrome/${{ completed: "circle-check", failed: "x" }[r.state] ?? "minus"}.svg`);
        return item(`sub-${r.t.address}`, on, () => this.choose(r)).h(46).tooltip(r.tip.split("\n").slice(0, 2).join("\n"))
          .child(mark.size(14).flex_none().text_color(color))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(div().truncate().text_color(t.foreground).when(on, (el) => el.font_medium()).child(r.title))
            .child(h_flex().gap(5).text_size(11).child(div().text_color(color).child(WORD[r.state] ?? "")).child(div().min_w(0).truncate().text_color(t.dim).child(`· ${r.mode}`))))
          .child(v_flex().flex_none().items_end().gap(1).text_size(11.5).text_color(t.muted).child(r.took).when(Boolean(r.spent), (el) => el.child(div().text_size(11).text_color("#a78bfa").child(r.spent))));
      })))
      .child(h_flex().id("sub-all").h(32).flex_none().mt(2).px(9).items_center().rounded(8).cursor_pointer().text_size(12).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(all).child(rows.length > list.length ? `See all ${this.reading.subs.total} with their history…` : "See their history…"));
  }
}
