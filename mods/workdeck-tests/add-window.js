// The window that adds Playwright to a project or downloads its browser: it shows the command and why, and runs it in a
// new terminal tab only on the person's press. Opened from the space's page and from the Tests tab, as a dialog of this
// mod with props {add: {root, space, kind: "add" | "download", own}}. The words are in add-model.js.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, nextCommand, props, run, setShared, theme } from "herdr";
import * as api from "./api.js";
import { others, windowOf } from "./add-model.js";

/** {root, file, at}: the command that runs now. The space's page looks for its end there. */
export const INSTALL = "tests.install";

export class AddWindow {
  constructor(view, cx) {
    Object.assign(this, props().add, { overlay: props().overlay, info: null, chosen: null, choosing: false, copied: false, error: null });
    if (checking()) return;
    cx.spawn(async (cx) => {
      try { this.info = await api.command(this.root, "playwright", null, ["--project", this.root]); } catch (e) { this.error = String(e?.message ?? e); }
      cx.notify();
    });
    // From a key or the shell: workdeck-tests.add:run, .add:close, .add:choose, .add:use:<manager>
    cx.spawn(async (cx) => {
      for (;;) {
        const [what, act, value] = String(await nextCommand()).split(":");
        if (what !== "add") continue;
        if (act === "run") this.run();
        else if (act === "close") closeOverlay(this.overlay);
        else if (act === "choose") this.choosing = true;
        else if (act === "use") { this.choosing = true; this.chosen = value; }
        cx.notify();
      }
    });
  }

  /** What there is to do now, or null (still reading, or nothing left to do). */
  words() {
    const i = this.info;
    if (!i?.show || (this.kind === "download" ? !i.download : i.state === "project" || i.state === "global")) return null;
    return windowOf(i, this.kind, this.chosen);
  }

  run() {
    const w = this.words();
    if (!w) return;
    const dir = `${appHome()}/data/my-tests-install`, file = `${dir}/${Date.now().toString(36)}`;
    setShared(INSTALL, { root: this.root, file, at: Date.now() });
    // The setup check's way of running a shown command in a terminal tab.
    run("tab.new", { space: this.space, name: this.kind === "add" ? "Add Playwright" : "Download Chromium", folder: this.root, focus: !this.own,
      argv: ["/bin/sh", "-c", 'cd "$1" || exit 1; shift; exec /bin/sh "$@"', "sh", this.root, `${appHome()}/mods/workdeck-setup-check/run.sh`, file, w.command, "Finished. Tests looks again now."] });
    if (this.own) run(`workdeck-spaces.window:${this.space}`);
    closeOverlay(this.overlay);
  }

  render() {
    const t = theme(), ink = t.foreground.slice(0, 7), w = this.words(), close = () => closeOverlay(this.overlay);
    const button = (id, label, act, main) => h_flex().id(id).h(30).px(12).flex_none().items_center().rounded(8).cursor_pointer().text_size(12).font_medium()
      .bg(main ? t.accent : ink + "14").text_color(main ? t.accent_foreground : t.foreground).hover((s) => s.opacity(0.85)).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
    const root = v_flex().id("add-playwright").w_full().p(18).gap(12).rounded(12).bg(t.popover).border(1).border_color(t.border).text_size(12).text_color(t.muted);
    const head = (title) => h_flex().gap(10).items_center().child(div().flex_1().min_w(0).whitespace_normal().text_size(15).font_semibold().text_color(t.foreground).child(title))
      .child(h_flex().id("add-x").size(24).flex_none().items_center().justify_center().rounded(6).cursor_pointer().bg(ink + "0f").hover((s) => s.bg(t.hover)).on_click(close).child("✕"));
    if (!w) {
      const done = this.info && !this.error;
      return root.child(head(done ? "Nothing to add" : "Looking at this project…"))
        .when(Boolean(this.error), (e) => e.child(div().whitespace_normal().text_color(t.ansi1).child(this.error)))
        .when(Boolean(done), (e) => e.child(div().whitespace_normal().child("Playwright is ready for this project.")))
        .child(h_flex().child(div().flex_1()).child(button("add-close", "Close", close)));
    }
    return root.child(head(w.title))
      .child(div().whitespace_normal().child(w.intro))
      .child(h_flex().gap(10).pl(12).pr(6).py(6).items_center().rounded(8).bg(t.background).border(1).border_color(t.border)
        .child(div().flex_none().font_family("JetBrains Mono").text_color(t.dim).child("$"))
        .child(div().flex_1().min_w(0).whitespace_normal().font_family("JetBrains Mono").text_color(t.foreground).child(w.command))
        .child(button("add-copy", this.copied ? "Copied" : "Copy", (cx) => { cx.write_to_clipboard(w.command); this.copied = true; cx.notify(); })))
      .child(v_flex().rounded(8).border(1).border_color(t.border).overflow_hidden().children(w.rows.map(([label, text], i) =>
        h_flex().px(11).py(7).gap(14).items_start().when(i > 0, (e) => e.border_t(1).border_color(t.border))
          .child(div().flex_none().child(label))
          .child(div().flex_1().min_w(0).text_right().whitespace_normal().text_color(t.foreground).child(text)))))
      .when(this.choosing && this.kind === "add", (e) => e.child(h_flex().gap(6).items_center().flex_wrap().child("Use")
        .children([this.info.manager.name, ...others(this.info)].map((name) => button(`add-use-${name}`, name, (cx) => { this.chosen = name; this.copied = false; cx.notify(); }, name === (this.chosen ?? this.info.manager.name))))))
      .child(h_flex().gap(8).items_center().flex_wrap()
        .when(!this.choosing && this.kind === "add", (e) => { const [a, b, c] = others(this.info); return e.child(button("add-choose", `${a}, ${b} or ${c} instead`, (cx) => { this.choosing = true; cx.notify(); })); })
        .child(div().flex_1())
        .child(button("add-no", "Not now", close))
        .child(button("add-run", "Run in a terminal tab", () => this.run(), true)));
  }
}
