// The Inbox in the right panel: which agent, in which workspace, waits for an answer, and what it asks. A click
// goes there; what one key or a message can answer is answered here (answer.mjs). workdeck-topbar/asks-watch.js finds them (asks.mjs) and opens this panel for a new one.
import { sliding } from "./slide.js";
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { run, theme, panes, spaces, shared, setShared, exec, appHome } from "herdr";
import * as herdrAll from "herdr";

const WORD = { question: "Question", permission: "Permission", reply: "Waiting for your reply" };
const ago = (at) => { const m = Math.floor((Date.now() - at) / 60000); return !at ? "" : m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.floor(m / 60)}h ago` : `${Math.floor(m / 1440)}d ago`; };

class Inbox extends View {
  init(_props, cx) {
    this.sent = new Map(); // [card id]: { busy } or { why }
    this.writing = null; // { id, input }: the reply being typed
    if (typeof herdrAll.checking === "function" && herdrAll.checking()) return;
    cx.timer.every(30000, (cx) => cx.notify());
  }
  list() {
    const gone = new Set(shared("workdeck-asks.gone") ?? []), by = new Map(panes().map((p) => [p.pane, p]));
    return (shared("workdeck-asks.list") ?? []).filter((a) => !gone.has(a.id) && by.has(a.pane)).map((a) => ({ ...a, pane: by.get(a.pane) }))
      .sort((a, b) => (a.kind === "reply") - (b.kind === "reply") || (b.at ?? Infinity) - (a.at ?? Infinity));
  }
  answer(a, want, cx) {
    if (this.sent.get(a.id)?.busy) return;
    this.sent.set(a.id, { busy: true });
    cx.notify();
    const { kind, text, options } = a;
    cx.spawn(async (cx) => {
      let r = null;
      try {
        const x = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-asks/answer.mjs`, a.terminal, JSON.stringify({ ask: { kind, text, options }, ...want })], { timeout: 90000 });
        r = JSON.parse(x.stdout);
      } catch { /* below */ }
      if (r?.ok) {
        this.sent.delete(a.id);
        if (this.writing?.id === a.id) this.writing = null;
        // Answered: gone at once, not with the next reading.
        setShared("workdeck-asks.list", (shared("workdeck-asks.list") ?? []).filter((x) => x.id !== a.id));
      } else this.sent.set(a.id, { why: r?.why ?? "It couldn't be sent" });
      cx.notify();
    });
  }
  write(a, cx) {
    const input = InputState.new({ placeholder: "Your reply, then Enter" });
    input.on("submit", (_e, cx) => { const reply = input.value().trim(); if (reply) this.answer(a, { reply }, cx); });
    this.writing = { id: a.id, input };
    input.focus();
    cx.notify();
  }
  button(t, id, label, color, act) {
    return div().id(id).h(26).px(11).flex_none().flex().items_center().rounded(6).text_size(12).font_medium().cursor_pointer()
      .bg(color + "24").text_color(color).border_1().border_color(color + "4d").hover((s) => s.bg(color + "3d"))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
  }
  // What can be answered here: a choice, a permission's yes or no, or a message.
  actions(t, a) {
    const state = this.sent.get(a.id), id = a.terminal;
    if (state?.busy) return h_flex().h(26).gap(7).items_center().text_size(12).text_color(t.dim).child(svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.dim).spin(900)).child("Sending…");
    const row = h_flex().gap(7).items_center();
    if (a.can === "allow") return row.child(this.button(t, `ask-yes-${id}`, "Allow once", t.done ?? t.accent, (cx) => this.answer(a, { allow: true }, cx))).child(this.button(t, `ask-no-${id}`, "Reject", t.blocked, (cx) => this.answer(a, { allow: false }, cx)));
    if (a.can === "reply") {
      if (this.writing?.id !== a.id) return row.child(this.button(t, `ask-re-${id}`, "Reply…", t.working, (cx) => this.write(a, cx)));
      return h_flex().id(`ask-in-${id}`).h(32).px(9).gap(7).items_center().rounded(7).bg(t.chrome).border_1().border_color(t.accent)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => cx.stop_propagation())
        .child(Input.new(this.writing.input).flex_1().min_w(0).h_full().text_size(12.5).text_color(t.foreground));
    }
    return a.can === "pick" ? null : div().text_size(11.5).text_color(t.dim).child("Answer this one in its window");
  }
  icon(t, p) {
    const g = p.program;
    if (!g?.icon) return svg("mods/workspace-chrome/terminal.svg").size(15).flex_none().text_color(t.muted);
    return g.tint ? svg(g.icon).size(15).flex_none().text_color(t.foreground) : image(g.icon).w(15).h(15).flex_none();
  }
  card(t, a) {
    const space = spaces().find((s) => s.tabs.some((x) => x.id === a.pane.tab)), color = a.kind === "reply" ? t.working : t.blocked;
    return v_flex().id(`ask-${a.terminal}`).flex_none().p(12).gap(8).rounded(10).cursor_pointer().tooltip("Click to go there")
      .bg(t.raised).border_1().border_color(color + "66").hover((s) => s.bg(t.hover))
      .on_click(() => run("pane.focus", { pane: a.pane.pane }))
      .child(h_flex().gap(8).items_center().child(this.icon(t, a.pane))
        .child(div().flex_none().max_w(190).truncate().font_semibold().text_color(t.foreground).child(space?.name ?? "Workspace"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(a.pane.program?.name ?? "Agent"))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(a.at)))
        .when(a.kind === "reply", (el) => el.child(div().id(`ask-x-${a.terminal}`).size(18).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim).tooltip("Hide this one")
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); setShared("workdeck-asks.gone", [...(shared("workdeck-asks.gone") ?? []), a.id].slice(-300)); cx.notify(); })
          .child(svg("mods/workspace-chrome/x.svg").size(12)))))
      .child(div().text_size(11).font_medium().text_color(color).child(WORD[a.kind]))
      .child(div().id(`ask-text-${a.terminal}`).w_full().text_size(13).text_color(t.foreground).max_h(170).overflow_y_scrollbar().child(a.text))
      .when(a.options.length > 0, (el) => el.child(v_flex().gap(3).children(a.options.slice(0, 9).map((o, i) => h_flex().id(`ask-o-${a.terminal}-${i}`).gap(7).items_start().text_size(12).text_color(t.muted)
        .when(a.can === "pick" && !this.sent.get(a.id)?.busy, (el) => el.px(8).py(5).rounded(6).border_1().border_color(t.border).bg(t.chrome).text_color(t.foreground).tooltip("Answer with this").hover((s) => s.bg(t.accent + "2e"))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.answer(a, { pick: i + 1 }, cx); }))
        .child(div().flex_none().text_color(t.dim).child(`${i + 1}.`)).child(div().flex_1().min_w(0).max_h(36).overflow_hidden().child(o))))))
      .children([this.actions(t, a)].filter(Boolean))
      .when(Boolean(this.sent.get(a.id)?.why), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(`Not sent. ${this.sent.get(a.id)?.why}.`)));
  }
  render() {
    const t = theme(), list = this.list();
    return v_flex().id("inbox-root").size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(h_flex().h(40).px(14).flex_none().items_center().justify_between().border_b(1).border_color(t.border)
        .child(div().font_semibold().text_color(t.foreground).child("Inbox"))
        .child(div().text_size(11.5).text_color(t.dim).child(list.length ? `${list.length} waiting for you` : "")))
      .child(list.length ? v_flex().id("inbox-list").flex_1().min_h(0).p(10).gap(8).overflow_y_scrollbar().children(list.map((a) => this.card(t, a)))
        : v_flex().flex_1().items_center().justify_center().gap(6).child(div().text_color(t.muted).child("Nobody needs you right now"))
          .child(div().text_size(12).text_color(t.dim).child("Questions from Claude Code, OpenCode and Kilo Code show here.")));
  }
}

export default sliding(Inbox, "asks");
