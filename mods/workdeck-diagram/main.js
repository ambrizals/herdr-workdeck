// The windows of diagrams that aren't a page: the list to choose from, the templates, and the menus of the top bar's
// buttons (versions, export, agents, more). None of them has a header; the diagram's own name and buttons are in the
// top bar (mods/workdeck-topbar/diagram-tab.js).
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { agents, appHome, closeOverlay, exec, openOverlay, props, run, setShared, settings, spaces, theme } from "herdr";
import { ago, found } from "./find.mjs";

const light = () => settings()?.dark === false;
const ORANGE = "#d97706", own = (n) => svg(`mods/workdeck-diagram/icons/${n}.svg`).size(14), plain = (f) => f.split("/").pop().replace(/\.drawio$/i, "");
/** The agents to choose from, those of this space first; not those on another machine. */
const agentsNear = () => { const here = spaces().find((s) => s.active)?.id, l = agents().filter((a) => !a.address.includes("/")); return [...l.filter((a) => a.space === here), ...l.filter((a) => a.space !== here)]; };
async function call(o) {
  const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-diagram/open.mjs`, JSON.stringify(o)], { timeout: 15_000 });
  let d; try { d = JSON.parse(r.stdout); } catch { throw new Error(r.stderr?.trim() || "No answer"); }
  if (d.error) throw new Error(d.error);
  return d;
}
const EXPORTS = [["png", "Picture (PNG)", "export"], ["svg", "Vector (SVG)", "export"], ["copy", "Copy as picture", "grid"]];
const GROUPS = [["general", "General", "systems and processes"], ["uml", "UML", "software design"], ["dfd", "Data flow (DFD)", "where data comes from and goes"]];
const holds = (v) => `${v.pages} page${v.pages === 1 ? "" : "s"}${v.packed ? "" : ` · ${v.shapes} shape${v.shapes === 1 ? "" : "s"}`}`;

export default class Diagrams extends View {
  init(_props, cx) {
    this.menu = props()?.menu ?? null; // "templates" is a window, the others hang under the top bar
    this.at = 0; this.text = ""; this.info = null; this.error = null; this.group = "all"; this.pick = null; this.old = null;
    this.handle = cx.focus_handle();
    if (this.menu === "versions") { this.handle.focus(); return this.loadVersions(cx); }
    if (this.menu && this.menu !== "templates") return this.handle.focus();
    this.input = InputState.new({ placeholder: this.menu ? "Search templates" : "Search or type a new name" });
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
  loadVersions(cx) {
    cx.spawn(async (cx) => {
      try { this.old = await call({ do: "versions", folder: props().root, file: props().file }); } catch (e) { this.error = String(e?.message ?? e); }
      cx.notify();
    });
  }
  close() { closeOverlay(props().overlay); }
  /** The top bar does it: this window is gone by then. */
  ask(o) { this.close(); setShared("workdeck-topbar.diagram", { ...o, at: Date.now() }); run("workdeck-topbar.diagram"); }
  press(what) { this.ask({ do: "press", page: props().page, what }); }
  /** What Enter and a click choose, top to bottom. */
  rows() {
    if (this.menu === "export") return [...EXPORTS.map(([what, name, icon]) => ({ id: what, name, icon: own(icon), go: () => this.press(what) })),
      { id: "folder", name: "Show the file in its folder", icon: svg("mods/workspace-chrome/folder.svg").size(14), go: () => this.ask({ do: "folder", file: `${props().root}/${props().file}` }) }];
    if (this.menu === "more") return [
      { id: "menu", name: "draw.io's own menus", icon: own("more"), go: () => this.press("menu") },
      { id: "outside", name: "Open in your own browser", icon: svg("mods/workdeck-topbar/icons-external.svg").size(14), go: () => this.ask({ do: "outside", page: props().page }) },
      { id: "reload", name: "Load again from the file", icon: svg("mods/cockpit-browser/icons/refresh-cw.svg").size(14), go: () => this.press("reload") }];
    if (this.menu === "versions") return (this.old?.versions ?? []).map((v) => ({ id: v.id, version: v, go: () => this.press(`restore:${v.id}`) }));
    if (this.menu === "agents") {
      const about = { do: "tell", file: props()?.file ?? null };
      return [...agentsNear().map((a) => ({ id: a.address, name: a.pane_name || (a.title !== a.address && a.title) || a.program?.name || a.address, hint: a.space_name, icon: a.program?.icon ? (a.program.tint ? svg(a.program.icon) : image(a.program.icon)).size(14) : own("send"), go: () => this.ask({ ...about, agent: a.address }) })),
        { id: "copy", name: "Copy the prompt", icon: svg("mods/workdeck-topbar/icons-external.svg").size(14), go: () => this.ask({ ...about, agent: null }) }];
    }
    if (!this.info?.ready) return [];
    if (this.menu === "templates") return this.shown().map((t) => ({ id: t.id, go: (cx) => this.choose(t, cx) }));
    const folder = props()?.folder, name = this.text.trim(), files = found(this.info.files, name);
    return [
      ...files.map((f) => ({ id: f.file, file: f, go: () => this.ask({ do: "open", folder: this.info.root, file: f.file }) })),
      { id: "new", name: name ? `New diagram "${name}"` : "Blank diagram", plus: true, go: () => this.ask({ do: "new", folder, name }) },
      { id: "from", name: "From a template", plus: true, go: () => { this.close(); openOverlay({ mod: "workdeck-diagram", kind: "dialog", width: 846, height: 640, props: { menu: "templates", folder, name } }); } },
    ];
  }
  // ---- Templates
  shown() {
    const words = this.text.toLowerCase().split(/\s+/).filter(Boolean), group = (t) => GROUPS.find(([id]) => id === t.group);
    return (this.info?.templates ?? []).filter((t) => (this.group === "all" || t.group === this.group) && words.every((w) => `${t.name} ${group(t)?.[1]} ${group(t)?.[2]} ${t.file}`.toLowerCase().includes(w)));
  }
  choose(t, cx) {
    this.pick = t;
    this.name = InputState.new({ placeholder: t.file, value: props()?.name || t.file });
    this.name.focus();
    cx.notify();
  }
  back(cx) { this.pick = null; this.name = null; this.input.focus(); cx.notify(); }
  create() { this.ask({ do: "new", folder: props()?.folder, name: this.name.value().trim() || this.pick.file, template: this.pick.id }); }
  key(e, cx) {
    if (this.pick) {
      if (e.key === "escape") this.back(cx); else if (e.key === "enter") this.create(); else return;
      return cx.stop_propagation();
    }
    const rows = this.rows(), n = rows.length || 1, grid = this.menu === "templates", typing = grid && this.text;
    if (e.key === "escape") this.close();
    else if (e.key === "down") this.at = grid ? Math.min(n - 1, this.at + 4) : (this.at + 1) % n;
    else if (e.key === "up") this.at = grid ? Math.max(0, this.at - 4) : (this.at + n - 1) % n;
    else if (grid && !typing && e.key === "right") this.at = Math.min(n - 1, this.at + 1);
    else if (grid && !typing && e.key === "left") this.at = Math.max(0, this.at - 1);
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
    const on = i === this.at, el = h_flex().id(`dg-${r.id}`).flex_none().px(9).gap(10).rounded(7).items_center().text_color(t.foreground).cursor_pointer()
      .when(on, (x) => x.bg(t.selected)).hover((s) => s.bg(t.selected)).on_click((_e, cx) => r.go(cx));
    if (r.version) return el.h(44).child(v_flex().flex_1().min_w(0).child(div().truncate().child(ago(r.version.at))).child(div().truncate().text_size(11).text_color(t.dim).child(holds(r.version)))).child(div().flex_none().text_size(11.8).text_color(t.accent).child("Restore"));
    if (r.file) return el.h(44)
      .child(div().size(26).flex_none().flex().items_center().justify_center().rounded(7).bg(ORANGE).child(own("diagram").text_color("#ffffff")))
      .child(v_flex().flex_1().min_w(0).child(div().truncate().child(plain(r.file.file)))
        .child(div().truncate().text_size(11).text_color(t.dim).child(`${r.file.file} · ${ago(r.file.at)}`)));
    return el.h(31).child(r.plus ? div().w(14).text_color(t.muted).child("+") : r.icon.flex_none().text_color(t.foreground))
      .child(div().flex_1().min_w(0).truncate().child(r.name)).when(Boolean(r.hint), (x) => x.child(div().flex_none().max_w(80).truncate().text_size(11).text_color(t.dim).child(r.hint)));
  }
  button(t, id, text, act, main) {
    return div().id(id).px(14).h(30).flex().flex_none().items_center().rounded(7).bg(main ? t.accent : t.selected).text_color(main ? t.accent_foreground : t.foreground).font_medium().cursor_pointer().hover((s) => (main ? s.opacity(0.9) : s.bg(t.hover))).on_click((_e, cx) => { act(cx); cx.notify(); }).child(text);
  }
  /** draw.io isn't there yet: what a click downloads, and how far it is. */
  first(t) {
    const { busy, done = 0, failed, version, download } = this.info;
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(10).px(28)
      .child(div().size(44).flex().items_center().justify_center().rounded(11).bg(`${ORANGE}26`).child(own("diagram").size(22).text_color(failed ? t.blocked : ORANGE)))
      .child(div().text_color(t.foreground).font_medium().child(busy ? "Downloading draw.io" : failed ? "The download stopped" : "Get draw.io"))
      .child(div().text_size(12).text_color(failed && !busy ? t.blocked : t.dim).text_center().child(busy ? "You can close this and keep working." : failed ? `${failed}. Nothing was changed.` : `Version ${version}, free and open source. About ${download} MB is downloaded once from draw.io's own page on GitHub, and checked. After that it works without internet, and without an account.`))
      .child(busy ? v_flex().w(220).gap(6).items_center().child(div().w(220).h(4).rounded(2).bg(t.border).child(div().h(4).rounded(2).bg(ORANGE).w(Math.max(4, 220 * done))))
          .child(div().text_size(11.5).text_color(t.dim).child(`${Math.round(done * 100)}%`))
        : this.button(t, "dg-get", failed ? "Try again" : "Download draw.io", (cx) => this.setup(cx), true));
  }
  tile(t, x, i) {
    const on = i === this.at;
    return v_flex().id(`tp-${x.id}`).w(150).flex_none().gap(5).cursor_pointer().on_click((_e, cx) => this.choose(x, cx))
      .child(div().w(150).h(84).rounded(8).border(1).border_color(on ? ORANGE : t.border).bg(this.paper()).overflow_hidden().flex().items_center().justify_center().hover((s) => s.border_color(ORANGE)).child(this.picture(x).w(142).h(78)))
      .child(div().truncate().text_size(12).text_color(on ? t.foreground : t.muted).child(x.name));
  }
  paper() { return light() ? "#ffffff" : "#121212"; }
  picture(x) { return image(`mods/workdeck-diagram/templates/${x.id}-${light() ? "light" : "dark"}.png`); }
  templates(t) {
    const list = this.shown(), every = this.info.templates, at = new Map(list.map((x, i) => [x.id, i]));
    const group = (id, name, n) => h_flex().id(`tg-${id}`).h(31).px(10).rounded(7).items_center().cursor_pointer().when(this.group === id, (x) => x.bg(t.selected)).hover((s) => s.bg(t.selected))
      .on_click((_e, cx) => { this.group = id; this.at = 0; this.input.focus(); cx.notify(); })
      .child(div().flex_1().text_color(this.group === id ? t.foreground : t.muted).child(name)).child(div().text_size(11.5).text_color(t.dim).child(String(n)));
    return v_flex().size_full()
      .child(h_flex().h(52).flex_none().px(14).gap(12).items_center().child(div().flex_1().text_size(13.5).font_medium().text_color(t.foreground).child("Start from a template"))
        .child(h_flex().w(220).h(30).px(9).gap(7).items_center().rounded(8).border(1).border_color(t.border).bg(t.background).child(svg("mods/workspace-chrome/search.svg").size(13).text_color(t.dim)).child(Input.new(this.input).flex_1().h_full().text_size(12.5).text_color(t.foreground))))
      .child(div().h(1).flex_none().bg(t.border))
      .child(h_flex().flex_1().min_h(0).items_start()
        .child(v_flex().w(170).h_full().flex_none().p(8).gap(2).child(group("all", "All", every.length)).children(GROUPS.map(([id, name]) => group(id, name, every.filter((x) => x.group === id).length))))
        .child(div().w(1).h_full().flex_none().bg(t.border))
        .child(v_flex().id("tp-list").flex_1().min_w(0).h_full().px(14).py(12).gap(16).overflow_y_scrollbar()
          .children(GROUPS.filter(([id]) => list.some((x) => x.group === id)).map(([id, name, about]) => v_flex().flex_none().gap(9)
            .child(h_flex().gap(8).items_center().child(div().font_medium().text_color(t.foreground).child(name)).child(div().text_size(11.5).text_color(t.dim).child(about)))
            .child(h_flex().flex_wrap().gap(11).children(list.filter((x) => x.group === id).map((x) => this.tile(t, x, at.get(x.id)))))))
          .when(!list.length, (el) => el.child(div().py(20).text_color(t.dim).child("No template with that name")))));
  }
  preview(t) {
    const x = this.pick;
    return v_flex().size_full().p(14).gap(12)
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().id("tp-back").size(26).flex().items_center().justify_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.selected)).on_click((_e, cx) => this.back(cx)).child(svg("mods/workspace-chrome/chevron-left.svg").size(15).text_color(t.muted)))
        .child(div().text_size(13.5).font_medium().text_color(t.foreground).child(x.name)).child(div().text_size(11.5).text_color(t.dim).child(GROUPS.find(([id]) => id === x.group)[1])))
      .child(div().flex_1().min_h(0).rounded(9).border(1).border_color(t.border).bg(this.paper()).overflow_hidden().flex().items_center().justify_center().child(this.picture(x).w(790).h(450)))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().text_size(11.8).text_color(t.dim).child("Name"))
        .child(h_flex().w(290).h(32).px(10).items_center().rounded(8).border(1).border_color(t.border).bg(t.background).child(Input.new(this.name).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(`Saved in ${this.info.name}/diagrams`))
        .child(this.button(t, "tp-cancel", "Cancel", () => this.close())).child(this.button(t, "tp-create", "Create", () => this.create(), true)));
  }
  render() {
    const t = theme(), rows = this.rows();
    if (this.at >= rows.length) this.at = Math.max(0, rows.length - 1);
    const box = v_flex().id("diagrams").w_full().min_h(0).bg(t.popover).text_size(12.8).track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx));
    if (this.menu === "templates") return box.h(640).child(!this.info ? div().p(20).text_color(this.error ? t.blocked : t.dim).child(this.error ?? "Looking for templates…") : !this.info.ready ? this.first(t) : this.pick ? this.preview(t) : this.templates(t));
    const small = (text, color = t.dim) => div().px(9).py(6).flex_none().text_size(11.5).text_color(color).child(text), line = () => div().flex_none().h(1).mx(4).my(5).bg(t.border);
    if (this.menu === "versions") return box.p(6).h_full()
      .when(Boolean(this.old), (el) => el.child(h_flex().flex_none().h(44).px(9).gap(10).items_center().child(v_flex().flex_1().min_w(0).child(div().text_color(t.foreground).child(`Saved ${ago(this.old.now.at)}`)).child(div().text_size(11).text_color(t.dim).child(holds(this.old.now)))).child(div().text_size(11.8).text_color(t.muted).child("Now"))).child(line()))
      .child(v_flex().id("dg-old").flex_1().min_h(0).overflow_y_scrollbar().children(rows.map((r, i) => this.row(t, r, i))).when(!rows.length, (el) => el.child(small(this.error ?? (this.old ? "No earlier versions yet. One is kept every few minutes while you work." : "Looking…"), this.error ? t.blocked : t.dim))))
      .when(rows.length > 0, (el) => el.child(small("Kept on this computer, beside your Git history")));
    if (this.menu && props()?.menu) return box.p(6).h_full().overflow_y_scrollbar().children(rows.map((r, i) => this.row(t, r, i)));
    const files = rows.filter((r) => r.file), rest = rows.filter((r) => !r.file), waiting = this.info && !this.info.ready;
    return box.p(6).h(430)
      .when(waiting, (el) => el.child(this.first(t)))
      .when(!waiting, (el) => el
        .child(h_flex().h(34).flex_none().px(10).gap(8).items_center().rounded(8).border(1).border_color(t.border).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(14).text_color(t.dim)).child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
        .child(v_flex().id("dg-files").flex_1().min_h(0).pt(6).overflow_y_scrollbar()
          .children(files.map((r, i) => this.row(t, r, i)))
          .when(!files.length, (x) => x.child(div().px(9).py(10).text_size(12).text_color(this.error ? t.blocked : t.dim).child(this.error ?? (!this.info ? "Looking for diagrams…" : this.text.trim() ? "No diagram with that name" : `No diagrams in ${this.info.name} yet`)))))
        .child(line()).children(rest.map((r, i) => this.row(t, r, files.length + i))));
  }
}
