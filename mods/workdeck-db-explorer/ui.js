// The small pieces every DB Explorer screen draws with, so they all look the same.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Scrollbar } from "gpui-base";
import { settings, theme } from "herdr";

/** A theme colour with some of it showing through: `tint(t.ansi1, "22")`. */
export const tint = (color, alpha) => `${String(color).slice(0, 7)}${alpha}`;
export const mono = () => settings().font_family ?? "JetBrains Mono";

/** What a change looks like: edited, new or deleted. */
export const toneColor = (t, tone) => ({ edit: t.ansi3, warn: t.ansi3, add: t.ansi2, new: t.ansi2, ok: t.ansi2, drop: t.ansi1, delete: t.ansi1, danger: t.ansi1, dim: t.dim, muted: t.muted }[tone] ?? t.foreground);

/** Buttons. kind: plain, primary, danger, dangerSolid, link or quiet. */
export function button(t, id, label, onClick, { kind = "plain", tooltip = "", disabled = false, hint = "", height = 26 } = {}) {
  const solid = kind === "primary" ? t.accent : kind === "dangerSolid" ? t.ansi1 : null;
  const text = disabled ? t.dim : solid ? t.accent_foreground : kind === "danger" ? t.ansi1 : kind === "link" ? t.accent : kind === "quiet" ? t.muted : t.foreground;
  const bare = kind === "link" || kind === "quiet";
  return h_flex().id(id).h(height).px(bare ? 6 : 10).flex_none().gap(6).items_center().justify_center().rounded(6).text_size(12).text_color(text)
    .when(!bare, (e) => e.border_1().border_color(solid && !disabled ? solid : kind === "danger" && !disabled ? tint(t.ansi1, "88") : t.border))
    .when(!bare, (e) => e.bg(solid && !disabled ? solid : t.background))
    .when(Boolean(tooltip), (e) => e.tooltip(tooltip))
    .when(!disabled, (e) => e.cursor_pointer().hover((s) => s.bg(solid ?? t.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClick(cx); }))
    .child(label)
    .when(Boolean(hint), (e) => e.child(div().text_size(10).px(4).rounded(4).bg(tint(solid ? t.accent_foreground : t.foreground, "22")).child(hint)));
}

/** A small rounded label in the colour of what it says. */
export const tag = (text, color, { size = 9.5 } = {}) => div().flex_none().px(5).py(1).rounded(4).text_size(size).font_medium().bg(tint(color, "26")).text_color(color).child(text);

export const dot = (color, size = 7) => div().w(size).h(size).flex_none().rounded(size / 2).bg(color);

export function toggle(t, on, color = t.accent) {
  return div().w(28).h(16).flex_none().rounded(8).p(2).flex().bg(on ? color : t.border).when(on, (e) => e.justify_end())
    .child(div().w(12).h(12).rounded(6).bg(t.background));
}

export function checkbox(t, id, on, onClick, { color = t.accent, tooltip = "" } = {}) {
  return div().id(id).w(14).h(14).flex_none().rounded(4).flex().items_center().justify_center().border_1()
    .border_color(on ? color : t.muted).when(on, (e) => e.bg(color)).text_size(10).text_color(t.accent_foreground)
    .when(Boolean(tooltip), (e) => e.tooltip(tooltip))
    .when(Boolean(onClick), (e) => e.cursor_pointer().on_click((ev, cx) => { cx.stop_propagation(); onClick(cx, ev); }))
    .child(on ? "✓" : "");
}

/** The coloured square with a letter that says what kind of thing something is. */
export const letterIcon = (letter, color, size = 15) => div().w(size).h(size).flex_none().rounded(size > 20 ? 6 : 4).flex().items_center().justify_center()
  .bg(color).text_color("#ffffff").text_size(letter.length > 1 ? size * 0.5 : size * 0.62).font_semibold().child(letter);

/** A line of text on a coloured ground, with a dot: something the person should know here. */
export function notice(t, text, color, more = null) {
  return h_flex().flex_none().gap(8).px(12).py(7).rounded(7).items_center().bg(tint(color, "18")).text_size(12)
    .child(dot(color, 6))
    .child(v_flex().flex_1().min_w(0).child(div().whitespace_normal().text_color(t.foreground).child(text))
      .when(Boolean(more), (e) => e.child(div().whitespace_normal().text_size(11.5).text_color(t.muted).child(more))));
}

/** A box around an InputState. `focused` colours its edge, `tail` goes at its right end. */
export function inputBox(t, id, state, { width = 0, focused = false, tail = null, color = null, code = false, height = 28 } = {}) {
  const box = h_flex().id(`dbx-${id}`).h(height).px(8).gap(6).items_center().rounded(6).border_1().border_color(focused ? t.accent : color ?? t.border).bg(t.background).cursor_text()
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(Input.new(state).h_full().flex_1().min_w(0).text_size(12).text_color(color ?? t.foreground).when(code, (e) => e.font_family(mono())))
    .when(Boolean(tail), (e) => e.child(tail));
  return width ? box.w(width).flex_none() : box.flex_1().min_w(0);
}

/** A switch between a few choices, like the tabs of an object. */
export function segments(t, id, options, current, onPick) {
  return h_flex().flex_none().h(26).p(3).gap(2).items_center().rounded(13).bg(tint(t.foreground, "10")).border(1).border_color(tint(t.foreground, "1a"))
    .children(options.map(([key, label]) => div().id(`${id}-${key}`).h_full().px(10).flex().items_center().rounded(10).text_size(11.5).cursor_pointer()
      .text_color(current === key ? t.foreground : t.muted).when(current === key, (x) => x.bg(tint(t.foreground, "20")).font_medium())
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => onPick(key, cx)).child(label)));
}

/** Lines of SQL, each in the colour of what it does. */
export function sqlLines(t, id, lines, { maxHeight = 300 } = {}) {
  // A very long script shows its start; Copy SQL and Open in SQL tab give all of it.
  const shown = lines.slice(0, 400);
  return v_flex().id(id).max_h(maxHeight).min_h(0).p(10).rounded(8).border_1().border_color(t.border).bg(t.background).overflow_y_scrollbar()
    .font_family(mono()).text_size(11).line_height(1.5)
    .children(shown.map((l) => div().w_full().whitespace_normal().text_color(toneColor(t, l.tone)).child(l.text === "" ? " " : l.text.replace(/^ +/, (s) => "\u00a0".repeat(s.length)))))
    .when(lines.length > shown.length, (e) => e.child(div().text_color(t.dim).child(`… and ${lines.length - shown.length} more lines`)));
}

/**
 * A menu at a point of the pane. items: [{ label, hint, danger, disabled, checked, icon, run }] or null for a line.
 * It stays inside the pane.
 */
export function menu(t, id, at, items, size, onClose, { width = 210 } = {}) {
  const height = items.reduce((h, it) => h + (it ? 26 : 9), 10);
  const left = Math.max(4, Math.min(at.x, (size?.width ?? 900) - width - 6));
  const top = Math.max(4, Math.min(at.y, (size?.height ?? 600) - Math.min(height, (size?.height ?? 600) - 12) - 6));
  return v_flex().id(id).absolute().left(left).top(top).w(width).max_h(Math.max(80, (size?.height ?? 600) - 12)).overflow_y_scroll().p(4).rounded(8).border_1().border_color(t.input ?? t.border).bg(t.popover)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down("right", (_e, cx) => cx.stop_propagation())
    .on_scroll_wheel((_e, cx) => cx.stop_propagation())
    .on_mouse_down_out((_e, cx) => onClose(cx))
    .children(items.map((it, i) => (!it ? div().h(1).my(4).flex_none().bg(t.border)
      : h_flex().id(`${id}-${i}`).h(26).flex_none().px(9).gap(8).items_center().rounded(5).text_size(12)
        .text_color(it.disabled ? t.dim : it.danger ? t.ansi1 : t.foreground)
        .when(Boolean(it.tooltip), (e) => e.tooltip(it.tooltip))
        .when(!it.disabled, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); onClose(cx); it.run(cx); }))
        .when(Boolean(it.icon), (e) => e.child(it.icon())) // made anew for every drawing: an element can only be used once
        .child(div().flex_1().min_w(0).truncate().child(it.label))
        .when(Boolean(it.checked), (e) => e.child(div().flex_none().text_color(t.accent).child("✓")))
        .when(Boolean(it.hint), (e) => e.child(div().flex_none().text_size(10.5).text_color(t.dim).child(it.hint))))));
}

/** A dialog in the middle of the pane, over a shade that takes the clicks meant for what is below. */
export function dialog(t, id, size, { width = 460, height = 0, edge = null } = {}, children) {
  const w = Math.min(width, (size?.width ?? 900) - 24);
  const max = (size?.height ?? 600) - 24;
  return div().id(`${id}-shade`).absolute().inset_0().flex().items_center().justify_center().bg("#00000080")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down("right", (_e, cx) => cx.stop_propagation())
    .on_scroll_wheel((_e, cx) => cx.stop_propagation())
    .child(v_flex().id(id).w(w).max_h(max).when(Boolean(height), (e) => e.h(Math.min(height, max))).min_h(0).rounded(10).border_1().border_color(edge ?? t.input ?? t.border).bg(t.popover).overflow_hidden()
      .children(children));
}

/** A label above a field, with a quiet note at its right end. */
export function field(t, label, note, body, noteColor = null) {
  return v_flex().gap(4).min_w(0)
    .child(h_flex().gap(8).items_center().text_size(11.5).child(div().flex_1().text_color(t.muted).child(label))
      .when(Boolean(note), (e) => e.child(div().flex_none().text_size(10.5).text_color(noteColor ?? t.dim).child(note))))
    .child(body);
}

/** A rounded box with lines between its rows. */
export function box(t, rows) {
  return v_flex().flex_none().rounded(8).border_1().border_color(t.border).bg(t.surface).overflow_hidden()
    .children(rows.map((row, i) => div().w_full().when(i > 0, (e) => e.border_t(1).border_color(t.border)).child(row)));
}

export const fact = (t, label, value) => h_flex().h(26).px(10).gap(10).items_center().text_size(12)
  .child(div().flex_none().text_color(t.muted).child(label)).child(div().flex_1())
  .child(div().min_w(0).truncate().tooltip(String(value ?? "")).child(String(value ?? "")));

/** A field that opens a menu of choices. */
export function choice(t, id, value, onOpen, { width = 0, code = false, color = null, disabled = false } = {}) {
  const e = h_flex().id(id).h(28).px(8).gap(6).items_center().rounded(6).border_1().border_color(t.border).bg(t.background).text_size(12).text_color(color ?? (disabled ? t.muted : t.foreground))
    .when(code, (x) => x.font_family(mono()))
    .child(div().flex_1().min_w(0).truncate().child(value || " "))
    .when(!disabled, (x) => x.cursor_pointer().hover((s) => s.bg(t.hover)).child(div().flex_none().text_size(10).text_color(t.dim).child("▾"))
      .on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); onOpen(ev, cx); }));
  return width ? e.w(width).flex_none() : e.flex_1().min_w(0);
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export { div, svg, v_flex, h_flex, Scrollbar, theme };
