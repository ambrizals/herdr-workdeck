// The YouTube Music queue, opened from the player in the sidebar (mods/yt-music). That mod's helper
// talks to Chrome: this asks it through data/yt-music/cmd.json and reads its answer in queue.json.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, InputState, Input } from "gpui-base";
import * as fs from "fs/promises";
import * as herdrAll from "herdr";
import { appHome, readTextFile, theme, props, closeOverlay } from "herdr";

const dir = () => `${appHome().replace(/\\/g, "/")}/data/yt-music`;

export default class Queue extends View {
  init(_props, cx) {
    this.items = null;
    this.text = "";
    this.scroll = ScrollHandle.new();
    this.opened = Date.now();
    this.askAt = 0; // when to ask for the list again
    this.fresh = false; // the last list shows at once; a song plays only from one read since opening
    this.at = null; // the selected row, among those shown
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Search the queue…" });
    this.input.on("change", (_e, cx) => { this.at = 0; this.scroll.scroll_to_item(0); cx.notify(); });
    this.input.on("submit", (_e, cx) => this.play(this.shown()[this.at ?? 0]?.i, cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    if (typeof herdrAll.checking === "function" && herdrAll.checking()) return;
    this.tick(cx);
    cx.timer.every(300, (cx) => this.tick(cx));
  }
  send(cmd) { return fs.writeFile(`${dir()}/cmd.json`, JSON.stringify({ ...cmd, n: Date.now() })).catch(() => {}); }
  tick(cx) {
    if (Date.now() >= this.askAt) { this.askAt = Date.now() + 3000; this.send({ action: "queue" }); }
    cx.spawn(async (cx) => {
      let d = null;
      const text = await readTextFile(`${dir()}/queue.json`).catch(() => null);
      try { d = JSON.parse(text ?? "null"); } catch { return; }
      const late = this.items === null && Date.now() - this.opened > 6000;
      if (!d || d.at < this.opened) {
        if (late && !this.late) { this.late = true; cx.notify(); }
        // Until the answer comes: the list from last time, if it is recent.
        if (!d?.items?.length || this.items || this.opened - d.at > 30 * 60e3) return;
      } else this.fresh = true;
      const now = JSON.stringify(d.items);
      if (now === this.text) return;
      this.text = now;
      const first = this.items === null;
      this.items = d.items;
      const on = d.items.findIndex((x) => x.on);
      if (first && !this.input.value()) { this.at = Math.max(0, on); this.scroll.scroll_to_item(this.at); }
      cx.notify();
    });
  }
  // The songs that match the search, with their place in the queue.
  shown() {
    const words = this.input.value().toLowerCase().split(/\s+/).filter(Boolean);
    return (this.items ?? []).map((x, i) => ({ ...x, i })).filter((x) => words.every((w) => `${x.title} ${x.artist}`.toLowerCase().includes(w)));
  }
  move(by, cx) {
    const n = this.shown().length;
    if (!n) return;
    this.at = Math.max(0, Math.min(n - 1, (this.at ?? 0) + by));
    this.scroll.scroll_to_item(this.at);
    cx.notify();
  }
  play(i, cx) {
    if (!this.fresh || !this.items?.[i]) return;
    this.items = this.items.map((x, j) => ({ ...x, on: j === i }));
    this.askAt = Date.now() + 1500; // the page needs a moment, and this must not replace the press
    this.send({ action: "play", index: i });
    cx.notify();
  }
  render() {
    const t = theme(), list = this.shown(), all = this.items?.length ?? 0;
    // A popup at the top is as tall as its content: one height, so nothing jumps when the list arrives.
    const tall = 546;
    const loading = !this.items && !this.late;
    const note = all ? "No song matches" : this.items ? "The queue is empty" : this.late ? "YouTube Music didn't answer" : "Loading…";
    return v_flex().id("yt-queue").track_focus(this.handle).w_full().h(tall).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { cx.stop_propagation(); return closeOverlay(props().overlay); }
        const by = { up: -1, down: 1, pageup: -10, pagedown: 10 }[e.key];
        if (by) { cx.stop_propagation(); this.move(by, cx); }
      })
      .child(h_flex().h(44).flex_none().px(14).gap(10).items_center().border_b(1).border_color(t.border)
        .child(svg("mods/yt-music/music.svg").size(14).flex_none().text_color(t.muted))
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(all ? (list.length < all ? `${list.length} of ${all}` : `${all} songs`) : "")))
      .when(!list.length, (el) => el.child(v_flex().flex_1().gap(10).items_center().justify_center().text_color(t.dim)
        .when(loading, (x) => x.child(svg("mods/workspace-chrome/spinner.svg").size(18).text_color(t.dim).spin(900)))
        .child(note)))
      .when(list.length > 0, (el) => el.child(v_flex().id("yt-queue-list").flex_1().min_h(0).p(6).gap(1).overflow_y_scrollbar().track_scroll(this.scroll)
        .children(list.map((x, row) => h_flex().id(`yt-song-${x.i}`).h(42).flex_none().px(8).gap(9).items_center().rounded(7).cursor_pointer()
          .when(row === this.at, (el) => el.bg(t.hover)).hover((s) => s.bg(t.hover)).tooltip(`${x.title} · ${x.artist}`)
          .on_click((_e, cx) => { this.at = row; this.play(x.i, cx); })
          .child(h_flex().w(20).flex_none().justify_center().text_size(11).text_color(t.dim)
            .child(x.on ? svg("mods/yt-music/music.svg").size(13).text_color(t.ansi1) : String(x.i + 1)))
          .child(v_flex().flex_1().min_w(0)
            .child(div().truncate().text_color(t.foreground).when(x.on, (el) => el.font_medium()).child(x.title || "Untitled"))
            .child(div().truncate().text_size(11.5).text_color(t.dim).child(x.artist)))
          .child(div().flex_none().text_size(11.5).text_color(t.dim).child(x.time))))));
  }
}
