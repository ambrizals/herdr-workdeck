// The small pieces the Tests screen draws with. Everything that can be pressed goes through `tap`, so that the same
// handler also answers the command `workdeck-tests.do:<space>:press:<id>` (for keys.json and for trying the screen out).
import { div, svg } from "gpui-kit";
import { spot } from "./menu-place.js";
import { v_flex, h_flex, Input, InputState, Textarea, TextareaState } from "gpui-base";
import { settings } from "herdr";

export const ICONS = "mods/workdeck-tests/icons/";
export const tint = (color, alpha) => `${String(color).slice(0, 7)}${alpha}`;
export const mono = () => settings().font_family ?? "JetBrains Mono";
export const icon = (name, color, size = 14) => svg(`${ICONS}${name}.svg`).size(size).flex_none().text_color(color);

/** The mark of a result: its own shape for each, so it reads without the colour. */
export function mark(t, status, size = 14) {
  const color = { passed: t.ansi2, failed: t.ansi1, blocked: t.ansi3, error: t.ansi5, running: t.accent, update: t.ansi3 }[status] ?? t.dim;
  const shape = ["passed", "failed", "blocked", "error", "running", "update"].includes(status) ? status : "none";
  return shape === "running" ? svg(`${ICONS}running.svg`).size(size).flex_none().text_color(color).spin(900) : icon(shape, color, size);
}

export const typeTag = (t, type) => {
  const color = type === "ui" ? t.ansi5 : t.ansi4;
  return div().flex_none().px(6).py(1).rounded(4).text_size(9.5).font_semibold().bg(tint(color, "26")).text_color(color).child(type === "ui" ? "UI" : "API");
};

export function button(view, t, id, label, run, { kind = "plain", disabled = false, tooltip = "", height = 28 } = {}) {
  const solid = kind === "primary" && !disabled ? t.accent : null;
  const link = kind === "link";
  const color = disabled ? t.dim : solid ? t.accent_foreground : link ? t.accent : kind === "danger" ? t.ansi1 : t.foreground;
  const e = h_flex().id(id).h(height).px(link ? 4 : 12).flex_none().gap(6).items_center().justify_center().rounded(7).text_size(12).text_color(color)
    .when(!link, (x) => x.bg(solid ?? tint(t.foreground, disabled ? "08" : "12")))
    .when(Boolean(tooltip), (x) => x.tooltip(tooltip)).child(label);
  if (!disabled) e.on_mouse_down("left", (ev) => { view.lastBox = ev.bounds ?? null; }); // where a menu it opens goes
  return disabled ? e : view.tap(id, e.cursor_pointer().hover((s) => s.bg(solid ?? t.hover)), run);
}

export function iconButton(view, t, id, name, tooltip, run, disabled = false) {
  const e = div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(5).tooltip(tooltip).child(icon(name, disabled ? tint(t.foreground, "30") : t.muted, 13));
  return disabled ? e : view.tap(id, e.cursor_pointer().hover((s) => s.bg(t.hover)), run);
}

export function choice(view, t, id, label, open, { width = 0, color = null } = {}) {
  const e = h_flex().id(id).h(28).px(8).gap(6).items_center().rounded(7).border_1().border_color(t.border).bg(t.background).text_size(12).text_color(color ?? t.foreground)
    .cursor_pointer().hover((s) => s.bg(t.hover)).child(div().flex_1().min_w(0).truncate().child(label || " ")).child(icon("down", t.dim, 11));
  view.hits.set(id, (cx) => open({ at: view.lastAt }, cx));
  e.on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); open(ev, cx); });
  return width ? e.w(width).flex_none() : e.flex_1().min_w(0);
}

export function segments(view, t, id, options, current, pick) {
  return h_flex().flex_none().h(28).p(3).gap(2).items_center().rounded(14).bg(tint(t.foreground, "0c")).border(1).border_color(t.border)
    .children(options.map(([key, label]) => view.tap(`${id}-${key}`, div().id(`${id}-${key}`).h_full().px(11).flex().items_center().rounded(11).text_size(11.5).cursor_pointer()
      .text_color(current === key ? t.foreground : t.muted).when(current === key, (x) => x.bg(tint(t.foreground, "1e")).font_medium())
      .hover((s) => s.text_color(t.foreground)).child(label), (cx) => pick(key, cx))));
}

/**
 * The text fields, made once by name and kept in step with the value they edit. A field cannot be made while the screen
 * is drawn, so a new one (or a new value) is asked for and applied just after; until then its box shows the value as text.
 * A change is only told when the text differs from what was shown.
 */
export class Fields {
  constructor(view) { this.view = view; this.all = new Map(); this.wanted = []; }

  make(name, placeholder, area = false) {
    const f = { state: area ? TextareaState.new({ placeholder, rows: 1 }) : InputState.new({ placeholder }), shown: null, value: null, focused: false, change: () => {} };
    f.changed = (cx) => {
      let v = f.state.value();
      // A field of several lines only wraps: a new line is not part of the value.
      if (area && v.includes("\n")) { v = v.replace(/\s*\n\s*/g, " "); f.state.set_value(v); }
      if (v === f.shown) return;
      f.shown = v;
      f.change(v, cx);
      cx.notify();
    };
    if (area) f.state.set_auto_grow(1, 4);
    f.state.on("change", (_e, cx) => f.changed(cx));
    f.state.on("focus", (_e, cx) => { f.focused = true; cx.notify(); });
    f.state.on("blur", (_e, cx) => { f.focused = false; cx.notify(); });
    this.all.set(name, f);
    return f;
  }

  /** Makes the fields and sets the values that the last drawing asked for. */
  apply() {
    for (const w of this.wanted.splice(0)) {
      const f = this.all.get(w.name) ?? this.make(w.name, w.placeholder, w.area);
      f.change = w.change;
      f.shown = w.value; // before set_value: its change event must not count as typing
      f.state.set_value(w.value);
      f.shown = f.state.value();
      f.value = w.value;
    }
  }

  /** A box around a field. */
  box(t, name, value, change, { placeholder = "", width = 0, code = false, height = 28, size = 12, bare = false, area = false } = {}) {
    const f = this.all.get(name);
    if (f) f.change = change;
    const stale = !f || (f.value !== value && f.shown !== value);
    if (stale) this.wanted.push({ name, value, change, placeholder, area });
    else f.value = value;
    const box = h_flex().id(`field-${name}`).min_h(height).when(!area, (x) => x.h(height).max_h(height)).px(bare ? 2 : 8).items_center().rounded(7).border_1()
      .border_color(f?.focused ? t.accent : bare ? "#00000000" : t.border).when(!bare, (x) => x.bg(t.background)).cursor_text()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(f ? (area ? Textarea.new(f.state) : Input.new(f.state).h_full()).flex_1().min_w(0).text_size(size).text_color(t.foreground).when(code, (x) => x.font_family(mono()))
        : div().flex_1().min_w(0).when(!area, (x) => x.truncate()).when(area, (x) => x.whitespace_normal()).text_size(size).text_color(value ? t.foreground : t.dim).child(value || placeholder || " "));
    return width ? box.w(width).flex_none() : box.flex_1().min_w(0);
  }

  release(name) {
    this.all.get(name)?.state.release();
    this.all.delete(name);
  }

  clear() {
    for (const name of [...this.all.keys()]) this.release(name);
    this.wanted = [];
  }
}

/** A menu at a place of the tab: under the control that opened it (menu-place.js). items: { label, hint, sub, disabled, checked, run }. */
export function menu(view, t, m, size, close) {
  const width = m.width ?? 220;
  const height = m.items.reduce((h, it) => h + (it.sub ? 40 : 27), 10);
  const room = size?.height ?? 600;
  const { left, top } = spot(m.at, width, height, size);
  return v_flex().id("tests-menu").absolute().left(left).top(top).w(width).max_h(Math.max(80, room - 12)).overflow_y_scroll().p(4).rounded(9).border_1().border_color(t.input ?? t.border).bg(t.popover)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_scroll_wheel((_e, cx) => cx.stop_propagation())
    .on_mouse_down_out((_e, cx) => close(cx))
    .children(m.items.map((it, i) => {
      const e = v_flex().id(`menu-${i}`).flex_none().px(9).py(5).rounded(6).text_size(12).text_color(it.disabled ? t.dim : t.foreground)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().child(it.label))
          .when(Boolean(it.hint), (x) => x.child(div().flex_none().text_size(10.5).text_color(t.dim).child(it.hint)))
          .when(Boolean(it.checked), (x) => x.child(div().flex_none().text_color(t.accent).child("✓"))))
        .when(Boolean(it.sub), (x) => x.child(div().text_size(10.5).text_color(it.disabled ? t.ansi3 : t.dim).whitespace_normal().child(it.sub)));
      return it.disabled ? e : view.tap(`menu-${i}`, e.cursor_pointer().hover((s) => s.bg(t.hover)), (cx) => { close(cx); it.run(cx); });
    }));
}

/** A dialog in the middle of the tab, over a shade that takes the clicks meant for what is below. */
export function dialog(t, size, width, children) {
  return div().id("tests-shade").absolute().inset_0().flex().items_center().justify_center().bg("#00000070")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_scroll_wheel((_e, cx) => cx.stop_propagation())
    .child(v_flex().id("tests-dialog").w(Math.min(width, (size?.width ?? 900) - 24)).max_h((size?.height ?? 600) - 24).min_h(0).p(16).gap(12).rounded(11).border_1().border_color(t.input ?? t.border).bg(t.popover)
      .children(children));
}

export const notice = (t, color, title, lines = [], actions = []) => v_flex().flex_none().gap(4).px(12).py(9).rounded(8).bg(tint(color, "14")).border(1).border_color(tint(color, "40")).text_size(12)
  .child(h_flex().gap(8).items_center()
    .child(div().size(7).flex_none().rounded(4).bg(color))
    .child(div().flex_1().min_w(0).whitespace_normal().font_medium().child(title))
    .children(actions))
  .children(lines.map((l) => div().pl(15).whitespace_normal().text_size(11.5).text_color(t.muted).child(l)));
