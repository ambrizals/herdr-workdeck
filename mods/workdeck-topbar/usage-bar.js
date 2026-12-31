// The usage bar at rest: the agent's own context in one color, what is left, the cost, the model, and the sign
// of its subagents. The top bar draws one, and in a split each window's header its own.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { fit, reading, sign, tooltip } from "./usage-logic.js";

/** o: { c, id, room, bar, pane, open, onClick, onSign, onHover, onBox, onPress } */
export function usageBar(t, o) {
  const { c, id } = o, r = reading(c), s = sign(c.subs), ink = t.foreground.slice(0, 7), violet = t.ansi5.slice(0, 7);
  const show = fit({ r, s, room: o.room, bar: o.bar, pane: o.pane });
  const color = t[r.tone], filled = r.pct === null ? 0 : Math.max(r.pct ? 8 : 0, (show.bar * r.pct) / 100);
  const rest = t.foreground.slice(0, 7) + "a6";
  const cost = show.cost && r.cost, model = show.model && r.model;
  return h_flex().id(`pane-context-${id}`).flex_none().h(28).pl(9).pr(s ? 4 : 10).gap(8).items_center().rounded(9).text_size(12.5)
    .bg(ink + "0a").border(1).border_color(o.open ? t.accent : ink + "1f").hover((x) => x.border_color(t.accent))
    // With subagents the popup answers the pointer, without them the tooltip.
    .when(!s, (el) => el.tooltip(tooltip(c)))
    .on_hover((on, cx) => o.onHover(on, cx))
    .on_mouse_move((e) => o.onBox(e.bounds))
    .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); o.onPress(cx); })
    .on_click((_e, cx) => { cx.stop_propagation(); o.onClick(cx); })
    .when(r.kind === "new", (el) => el.child(div().flex_none().font_medium().text_color(t.foreground).child("New session")))
    .when(r.kind === "tokens", (el) => el.child(div().flex_none().font_bold().text_color(t.foreground).child(r.tokens)))
    .when(r.kind === "bar", (el) => el
      .child(div().id(`pane-bar-${id}`).flex_none().w(show.bar).h(8).rounded(4).bg(ink + "1f")
        .when(filled > 0, (x) => x.child(div().w(filled).h(8).rounded(4).bg(color))))
      .child(div().flex_none().font_bold().text_color(r.tone === "accent" ? t.foreground : color).child(`${r.pct}%`))
      .when(show.left, (x) => x.child(div().flex_none().text_color(r.tone === "blocked" ? color : rest).child(r.left))))
    .when(Boolean(cost || model), (el) => el
      .child(div().flex_none().w(1).h(14).bg(ink + "26"))
      .when(Boolean(cost), (x) => x.child(div().flex_none().font_medium().text_color(t.foreground).child(r.cost)))
      .when(Boolean(model), (x) => x.child(div().flex_none().max_w(170).truncate().text_color(rest).child(r.model))))
    .when(Boolean(s), (el) => el.child(h_flex().id(`usage-sign-${id}`).flex_none().h(20).px(7).gap(5).items_center().rounded(6).cursor_pointer()
      .bg(violet + "26").hover((x) => x.bg(violet + "40")).text_size(12).font_semibold().text_color(t.ansi5)
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); o.onPress(cx); })
      .on_click((_e, cx) => { cx.stop_propagation(); o.onSign(cx); })
      .when(Boolean(s?.running), (x) => x.child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)))
      .child(svg("mods/workdeck-pane-controls/subagents.svg").size(11).flex_none().text_color(t.ansi5))
      .child(show.signShort ? String(s?.count) : s?.text ?? "")));
}
