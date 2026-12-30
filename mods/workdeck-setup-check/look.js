// The pieces the setup check is drawn with. Sizes are those of the other panels: 11 to 13, titles 15.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { settings } from "herdr";

const ICON = (name) => `mods/workdeck-setup-check/icons/${name}.svg`;
export const mono = () => settings().font_family ?? "JetBrains Mono";
export const soft = (color, a = "26") => color.slice(0, 7) + a;
export const tone = (t, state) => ({ ready: t.ansi2 ?? t.done, step: t.working, old: t.working, missing: t.blocked })[state] ?? t.muted;

export function badge(t, state, size = 20) {
  const c = tone(t, state);
  return div().size(size).flex_none().flex().items_center().justify_center().rounded(size / 2).bg(soft(c, state === "off" || state === "wait" ? "1f" : "2e"))
    .child(state === "wait" ? svg("mods/workspace-chrome/spinner.svg").size(size * 0.6).text_color(t.dim).spin(900)
      : svg(ICON({ ready: "ready", step: "step", old: "step", missing: "missing" }[state] ?? "off")).size(size * 0.62).text_color(c));
}
export function button(t, id, label, act, { main = false, quiet = false, small = false, off = false } = {}) {
  return h_flex().id(id).h(small ? 22 : 28).px(small ? 9 : 12).flex_none().items_center().justify_center().rounded(small ? 5 : 7).text_size(small ? 11 : 12).whitespace_nowrap()
    .bg(main ? t.accent : soft(t.foreground, quiet ? "0d" : "1a")).text_color(main ? t.accent_foreground : quiet ? t.muted : t.foreground).when(main, (e) => e.font_medium())
    .when(off, (e) => e.opacity(0.55)).accessibility_label(label)
    .when(!off, (e) => e.cursor_pointer().hover((s) => (main ? s.opacity(0.88) : s.bg(soft(t.foreground, "29"))))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }))
    .child(label);
}
export function cross(t, id, act) {
  return div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).accessibility_label("Close")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => act(cx)).child(svg(ICON("x")).size(14));
}
/** The command as it will run, whole: a long one wraps. */
export function command(t, id, text, copied, copy) {
  return h_flex().w_full().px(10).py(7).gap(8).items_center().rounded(7).bg(t.chrome).border_1().border_color(t.border).font_family(mono()).text_size(12)
    .child(div().flex_none().self_start().text_color(t.dim).child("$")).child(div().flex_1().min_w(0).whitespace_normal().text_color(t.foreground).child(text))
    .child(button(t, `${id}-copy`, copied ? "Copied" : "Copy", copy, { small: true }).font_family(settings().ui_font_family ?? "Geist"));
}
/** From, changes, undo. */
export function facts(t, fix) {
  const list = [["From", fix.from], ["Changes", fix.changes], ["Undo with", fix.undo]].filter(([, v]) => v);
  return v_flex().w_full().rounded(8).border_1().border_color(t.border).bg(soft(t.raised, "66")).text_size(12)
    .children(list.map(([k, v], i) => h_flex().px(11).py(7).gap(16).items_center().when(i > 0, (e) => e.border_t(1).border_color(t.border))
      .child(div().flex_none().text_color(t.muted).child(k)).child(div().flex_1().min_w(0).whitespace_normal().text_right().text_color(t.foreground).child(v))));
}
export function toggle(t, id, on, act, label = "Check at every start") {
  return div().id(id).w(30).h(17).flex_none().p(2).flex().rounded(9).bg(on ? t.accent : t.input).cursor_pointer().when(on, (e) => e.justify_end())
    .role("switch").accessibility_label(label).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(div().size(13).rounded(7).bg(on ? t.accent_foreground : t.muted));
}
/** The banner and the results: an icon, two lines, buttons (under the words when narrow). */
export function strip(t, narrow, state, title, body, ...buttons) {
  const c = tone(t, state), rest = buttons.filter(Boolean);
  const words = h_flex().flex_1().min_w(0).gap(12).items_center().child(badge(t, state, 22))
    .child(v_flex().flex_1().min_w(0).gap(1).child(div().truncate().text_size(13).font_semibold().text_color(t.foreground).child(title)).child(div().truncate().text_size(12).text_color(t.muted).child(body)));
  const box = (narrow ? v_flex().py(9).gap(7) : h_flex().gap(12).items_center()).size_full().pl(13).pr(11).rounded(10).bg(t.popover).border_1().border_color(soft(c, "99")).shadow_md();
  return narrow ? box.child(words.w_full()).child(h_flex().w_full().gap(8).justify_end().items_center().children(rest)) : box.child(words).children(rest);
}
