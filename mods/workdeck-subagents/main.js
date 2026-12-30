// The history of an OpenCode, Kilo Code or Claude Code session's own subagents: the list at the left, what the
// chosen one was asked, thought, ran and said at the right. Opened from the subagents badge of
// workdeck-pane-controls or the list of workdeck-agents with props { agent, session, pick? }. Only reads (history.mjs).
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, TextView } from "gpui-base";
import { props, theme, settings, exec, appHome, closeOverlay } from "herdr";

const short = (n) => (n >= 999_500 ? `${(n / 1e6).toFixed(1).replace(".0", "")}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
const took = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`; };
const alpha = (c, a) => c.slice(0, 7) + a;

export default class Subagents extends View {
  init(_props, cx) {
    this.list = null; this.id = props()?.pick ?? null; this.history = null; this.error = null;
    this.open = new Set(); this.busy = false; this.scroll = ScrollHandle.new();
    this.keys = cx.focus_handle();
    if (!props()?.session) return;
    this.load(cx);
    cx.timer.every(3000, (cx) => { if (this.list?.running) this.load(cx); });
  }

  async read(what, id) {
    const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-subagents/history.mjs`, what, props().agent, id], { timeout: 20000 });
    if (r.code !== 0) throw new Error((r.stderr || "The history could not be read").trim().split("\n").find((l) => /Error/.test(l)) ?? "The history could not be read");
    return JSON.parse(r.stdout);
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        this.list = await this.read("list", props().session);
        this.id ??= this.list.list[0]?.id ?? null;
        const id = this.id;
        const history = id ? await this.read("show", id) : null;
        if (id === this.id) this.history = history;
        this.error = null;
      } catch (e) { this.error = e.message; }
      this.busy = false;
      cx.notify();
      if (this.id && !this.history && !this.error) this.load(cx); // another one was picked meanwhile
    });
  }

  pick(id, cx) {
    if (id === this.id) return;
    this.id = id; this.history = null; this.open.clear(); this.scroll = ScrollHandle.new();
    cx.notify();
    this.load(cx);
  }

  row(t, s) {
    const on = s.id === this.id;
    return v_flex().id(`sub-${s.id}`).flex_none().px(10).py(8).gap(3).rounded(7)
      .when(on, (el) => el.bg(alpha(t.foreground, "14"))).when(!on, (el) => el.hover((h) => h.bg(t.hover)))
      .on_click((_e, cx) => this.pick(s.id, cx))
      .child(div().text_size(13).text_color(t.foreground).child(s.title))
      .child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.dim)
        .when(s.running, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)).child(div().text_color(t.working).child("Running")))
        .when(!s.running, (el) => el.child({ completed: "Completed", failed: "Failed" }[s.state] ?? "Stopped"))
        .child(`· ${took(s.ms)}`)
        .when(s.used > 0, (el) => el.child(`· ${short(s.used)} context`)));
  }

  // One line that opens to more: thinking, or a tool with what went in and came out.
  fold(t, s, label, detail, color, body) {
    const open = this.open.has(s.key);
    return v_flex().flex_none().w_full().rounded(6).border_1().border_color(t.border)
      .child(h_flex().id(`fold-${s.key}`).px(10).py(5).gap(8).items_center().rounded(6).text_size(12).hover((h) => h.bg(t.hover))
        .on_click((_e, cx) => { if (open) this.open.delete(s.key); else this.open.add(s.key); cx.notify(); })
        .child(div().flex_none().w(10).text_color(t.dim).child(open ? "▾" : "▸"))
        .child(div().flex_none().font_medium().text_color(color).child(label))
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(detail)))
      .when(open, (el) => el.child(v_flex().px(12).pb(10).pt(4).gap(8).children(body())));
  }

  code(t, id, title, text) {
    let fence = "```"; while (text.includes(fence)) fence += "`";
    return v_flex().gap(3).child(div().text_size(11).text_color(t.dim).child(title))
      .child(div().w_full().text_size(12).child(TextView.markdown(id, `${fence}\n${text}\n${fence}`).selectable(true)));
  }

  // Pictures would be fetched from the web: shown as links instead.
  words(id, text) { return TextView.markdown(id, text.replace(/!\[/g, "[")).raw_html(false).selectable(true); }

  step(t, s) {
    if (s.kind === "asked") return v_flex().flex_none().w_full().p(12).gap(5).rounded(8).bg(alpha(t.accent, "1a"))
      .child(div().text_size(11.5).font_semibold().text_color(t.accent).child("Task")).child(div().text_size(13).child(this.words(`w-${s.key}`, s.text)));
    if (s.kind === "text") return div().flex_none().w_full().px(2).py(4).text_size(13).child(this.words(`w-${s.key}`, s.text));
    if (s.kind === "error") return div().flex_none().text_size(12.5).text_color(t.blocked).child(`Error: ${s.text}`);
    if (s.kind === "thinking") return this.fold(t, s, "Thinking", s.text.replace(/\s+/g, " ").slice(0, 200), t.dim,
      () => [div().text_size(12.5).text_color(t.dim).child(this.words(`w-${s.key}`, s.text))]);
    const bad = s.status === "error";
    return this.fold(t, s, s.name, `${bad ? "failed · " : s.status !== "completed" ? `${s.status} · ` : ""}${s.about}`, bad ? t.blocked : t.foreground,
      () => [this.code(t, `in-${s.key}`, "Input", s.input || "(none)"), this.code(t, `out-${s.key}`, bad ? "Error" : "Output", s.output || "(none)")]);
  }

  render() {
    const t = theme();
    const list = this.list?.list ?? [], now = list.find((s) => s.id === this.id), h = this.history;
    const say = (text, color) => div().p(20).text_size(13).text_color(color ?? t.dim).child(text);
    return v_flex().size_full().bg(t.background).text_color(t.foreground).track_focus(this.keys)
      .child(h_flex().flex_none().h(44).pl(16).pr(10).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(14).font_semibold().child("Subagents"))
        .child(div().flex_1().text_size(12.5).text_color(t.dim).child(this.list ? `${this.list.total} in this ${{ kilo: "Kilo Code", claude: "Claude Code" }[props()?.agent] ?? "OpenCode"} session` : ""))
        .child(div().id("subs-close").p(6).rounded(5).hover((x) => x.bg(t.hover)).tooltip("Close").on_click(() => closeOverlay(props().overlay))
          .child(svg("mods/workdeck-pane-controls/close.svg").size(14).text_color(t.foreground))))
      .child(h_flex().flex_1().min_h(0).w_full().items_start()
        .child(div().id("subs-list").flex_none().w(270).h_full().overflow_y_scrollbar().border_r(1).border_color(t.border)
          .child(v_flex().p(8).gap(2).children(list.map((s) => this.row(t, s)))))
        .child(v_flex().flex_1().min_w(0).h_full()
          .when(Boolean(now), (el) => el.child(v_flex().flex_none().px(18).pt(12).pb(8).gap(2)
            .child(div().text_size(15).font_semibold().child(now.title))
            .child(div().text_size(12).text_color(t.dim).child([now.agent, now.model?.split("/").pop(), new Date(now.at).toLocaleString()].filter(Boolean).join(" · ")))))
          .child(div().id(`subs-history-${this.id}`).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
            .when(Boolean(this.error), (el) => el.child(say(this.error, t.blocked)))
            .when(!this.error && !h, (el) => el.child(say(this.list && !list.length ? "This session has no subagents." : "Loading…")))
            .when(Boolean(h) && !this.error, (el) => el.child(v_flex().w_full().px(18).pt(4).pb(20).gap(8)
              .when(h.left > 0, (el) => el.child(div().text_size(12).text_color(t.dim).child(`${h.left} earlier steps aren't shown.`)))
              .when(!h.steps.length, (el) => el.child(say("Nothing recorded yet.")))
              .children(h.steps.map((s) => this.step(t, s))))))));
  }
}
