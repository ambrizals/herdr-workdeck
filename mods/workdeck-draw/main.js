// The windows of drawings that aren't a page: the list to choose from, what to export as, and which agent to tell.
// None of them has a header; the drawing's own name and buttons are in the top bar (mods/workdeck-topbar/draw-tab.js).
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { agents, appHome, closeOverlay, exec, props, run, setShared, spaces, theme } from "herdr";
import { ago, found } from "./find.mjs";

const own = (n) => svg(`mods/workdeck-draw/icons/${n}.svg`).size(14);
/** The agents to choose from, those of this space first; not those on another machine. */
const agentsNear = () => { const here = spaces().find((s) => s.active)?.id, l = agents().filter((a) => !a.address.includes("/")); return [...l.filter((a) => a.space === here), ...l.filter((a) => a.space !== here)]; };
async function call(o) {
  const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-draw/open.mjs`, JSON.stringify(o)], { timeout: 15_000 });
  let d; try { d = JSON.parse(r.stdout); } catch { throw new Error(r.stderr?.trim() || "No answer"); }
  if (d.error) throw new Error(d.error);
  return d;
}
const EXPORTS = [["png", "Save as PNG"], ["svg", "Save as SVG"], ["copy-png", "Copy as PNG"], ["copy-svg", "Copy as SVG"]];

export default class Drawings extends View {
  init(_props, cx) {
    this.menu = props()?.menu ?? null;
    this.at = 0; this.text = ""; this.info = null; this.error = null;
    this.handle = cx.focus_handle();
    if (this.menu) return this.handle.focus();
    this.input = InputState.new({ placeholder: "Search or type a new name" });
    this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.at = 0; cx.notify(); });
    this.input.focus();
    this.load(cx);
    // While it downloads, how far it is; and once it is there, the list.
    cx.timer.every(700, (cx) => { if (this.info && !this.info.ready && !this.reading) this.load(cx); });
  }
  load(cx) {
    this.reading = true;
    cx.spawn(async (cx) => {
      try { this.info = await call({ do: "info", folder: props()?.folder }); this.error = null; } catch (e) { this.error = String(e?.message ?? e); }
      this.reading = false;
      cx.notify();
    });
  }
  close() { closeOverlay(props().overlay); }
  /** The top bar does it: this window is gone by then. */
  ask(o) { this.close(); setShared("workdeck-topbar.drawing", { ...o, at: Date.now() }); run("workdeck-topbar.drawing"); }
  /** What Enter and a click choose, top to bottom. */
  rows() {
    if (this.menu === "export") return EXPORTS.map(([what, name]) => ({ id: what, name, icon: own("export"), go: () => this.ask({ do: "press", page: props().page, what }) }));
    if (this.menu === "agents") {
      const about = { do: "tell", file: props()?.file ?? null };
      return [...agentsNear().map((a) => ({ id: a.address, name: a.pane_name || (a.title !== a.address && a.title) || a.program?.name || a.address, hint: a.space_name, icon: a.program?.icon ? (a.program.tint ? svg(a.program.icon) : image(a.program.icon)).size(14) : own("send"), go: () => this.ask({ ...about, agent: a.address }) })),
        { id: "copy", name: "Copy the prompt", icon: svg("mods/workdeck-topbar/icons-external.svg").size(14), copy: true, go: () => this.ask({ ...about, agent: null }) }];
    }
    if (!this.info?.ready) return [];
    const folder = props()?.folder, name = this.text.trim(), files = found(this.info.files, name);
    return [
      ...files.map((f) => ({ id: f.file, file: f, go: () => this.ask({ do: "open", folder: this.info.root, file: f.file }) })),
      { id: "new", name: name ? `New drawing "${name}"` : "Blank drawing", plus: true, go: () => this.ask({ do: "new", folder, name }) },
      ...(name ? [] : [
        { id: "from", name: "From the database diagram", plus: true, go: () => this.ask({ do: "diagram", folder }) },
        { id: "agent", name: "Ask an agent to draw it", plus: true, go: (cx) => { if (!agentsNear().length) return this.ask({ do: "tell", file: null, agent: null }); this.menu = "agents"; this.at = 0; this.handle.focus(); cx.notify(); } }]),
    ];
  }
  key(e, cx) {
    const rows = this.rows();
    if (e.key === "escape") this.close();
    else if (e.key === "down") this.at = (this.at + 1) % (rows.length || 1);
    else if (e.key === "up") this.at = (this.at + (rows.length || 1) - 1) % (rows.length || 1);
    else if (e.key === "enter") { if (rows[this.at]) rows[this.at].go(cx); else if (this.info && !this.info.ready) this.setup(cx); }
    else return;
    cx.stop_propagation(); cx.notify();
  }
  setup(cx) {
    if (this.info?.busy) return;
    this.info = { ...this.info, busy: true, done: 0, failed: null };
    cx.spawn(async (cx) => { try { await call({ do: "setup" }); } catch (e) { this.error = String(e?.message ?? e); } this.load(cx); });
  }
  row(t, r, i) {
    const on = i === this.at, el = h_flex().id(`dr-${r.id}`).flex_none().px(9).gap(10).rounded(7).items_center().text_color(t.foreground).cursor_pointer()
      .when(on, (x) => x.bg(t.selected)).hover((s) => s.bg(t.selected)).on_click((_e, cx) => r.go(cx));
    if (r.file) return el.h(44)
      .child(div().size(26).flex_none().flex().items_center().justify_center().rounded(7).bg("#6965db").child(own("pencil").text_color("#ffffff")))
      .child(v_flex().flex_1().min_w(0).child(div().truncate().child(r.file.file.split("/").pop().replace(/\.excalidraw$/i, "")))
        .child(div().truncate().text_size(11).text_color(t.dim).child(`${r.file.file} · ${ago(r.file.at)}`)));
    return el.h(31).child(r.plus ? div().w(14).text_color(t.muted).child("+") : r.icon.flex_none().text_color(t.foreground))
      .child(div().flex_1().min_w(0).truncate().child(r.name)).when(Boolean(r.hint), (x) => x.child(div().flex_none().max_w(80).truncate().text_size(11).text_color(t.dim).child(r.hint)));
  }
  /** Excalidraw isn't there yet: what a click downloads, and how far it is. */
  first(t) {
    const { busy, done = 0, failed, version } = this.info;
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(10).px(28)
      .child(own("pencil").size(26).text_color(t.muted))
      .child(div().text_color(t.foreground).font_medium().child("Drawings need Excalidraw"))
      .child(div().text_size(12).text_color(t.dim).text_center().child(`Version ${version}, free and open source. About 32 MB is downloaded once from npm and checked. After that it works without internet.`))
      .when(Boolean(failed), (el) => el.child(div().text_size(12).text_color(t.blocked).text_center().child(`It didn't work: ${failed}`)))
      .child(busy ? v_flex().w(220).gap(6).items_center().child(div().w(220).h(4).rounded(2).bg(t.border).child(div().h(4).rounded(2).bg(t.accent).w(Math.max(4, 220 * done))))
          .child(div().text_size(11.5).text_color(t.dim).child(`Downloading, ${Math.round(done * 100)}%`))
        : div().id("dr-get").px(14).h(30).flex().items_center().rounded(7).bg(t.selected).text_color(t.foreground).font_medium().cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.setup(cx); cx.notify(); }).child(failed ? "Try again" : "Download"));
  }
  render() {
    const t = theme(), rows = this.rows();
    if (this.at >= rows.length) this.at = Math.max(0, rows.length - 1);
    const box = v_flex().id("drawings").w_full().min_h(0).bg(t.popover).p(6).text_size(12.8).track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx));
    if (props()?.menu) return box.h_full().overflow_y_scrollbar().children(rows.map((r, i) => this.row(t, r, i)));
    const files = rows.filter((r) => r.file), rest = rows.filter((r) => !r.file), line = () => div().flex_none().h(1).mx(4).my(5).bg(t.border);
    if (this.menu === "agents") return box.h(430).child(div().px(9).pt(6).pb(6).text_size(11).text_color(t.dim).child("Which agent? The prompt goes in its input, you finish it and press Enter")).child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().children(rows.map((r, i) => this.row(t, r, i))));
    const waiting = this.info && !this.info.ready;
    return box.h(430)
      .when(waiting, (el) => el.child(this.first(t)))
      .when(!waiting, (el) => el
        .child(h_flex().h(34).flex_none().px(10).gap(8).items_center().rounded(8).border(1).border_color(t.border).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(14).text_color(t.dim)).child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
        .child(v_flex().id("dr-files").flex_1().min_h(0).pt(6).overflow_y_scrollbar()
          .children(files.map((r, i) => this.row(t, r, i)))
          .when(!files.length, (x) => x.child(div().px(9).py(10).text_size(12).text_color(this.error ? t.blocked : t.dim).child(this.error ?? (!this.info ? "Looking for drawings…" : this.text.trim() ? "No drawing with that name" : `No drawings in ${this.info.name} yet`)))))
        .child(line()).children(rest.map((r, i) => this.row(t, r, files.length + i))));
  }
}
