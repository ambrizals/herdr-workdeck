// A split window's own header: its title, then its own usage bar (the layout's pane header, props { pane }).
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { panes, props, run, theme } from "herdr";
import { folded, paneTools } from "./split-menu.js";

export function renderPane(view, cx) {
  const t = theme(), p = panes().find((x) => x.pane === props().pane);
  if (!p) return div();
  const sub = p.terminal ? view.viewing(p) : null, width = view.width ?? 400;
  // A mod's window (files, a browser) has no context.
  const usage = p.terminal ? view.usage(t, p, sub, { pane: true, room: width - 24 }) : null;
  if (p.terminal) view.popups?.sync(cx, view.usageNow);
  const tools = folded() ? paneTools(view, t, p) : [];
  const title = h_flex().flex_none().w_full().h(20).gap(8).items_center().overflow_hidden().text_size(12)
    .children(sub ? [view.back(t, sub)] : [view.title(t, p, width - 30 - tools.length * 30)])
    .child(div().flex_1()).children(tools);
  // With nothing to meter (a plain shell, a mod's window) the title stands alone in the middle: it already says where this is.
  return v_flex().id(`pane-head-${p.pane}`).size_full().min_w(0).px(12).gap(6).border_b(1).border_color(t.border).overflow_hidden()
    .when(Boolean(usage), (el) => el.pt(8)).when(!usage, (el) => el.justify_center())
    .on_size_change(({ width }, cx) => { if (width !== view.width) { view.width = width; cx.notify(); } })
    .on_click(() => run("pane.focus", { pane: p.pane }))
    .child(title)
    .children(usage ? [h_flex().flex_none().h(28).items_center().text_size(12).child(usage)] : []);
}
