// The right panel's tabs that don't fit in the top bar (workdeck-topbar/side-tabs.js). props { tabs: [{ id, title, icon, badge }] }.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, props, closeOverlay, theme } from "herdr";
import * as herdrAll from "herdr";

export default class SideMenu extends View {
  init(_props, cx) {
    this.at = 0;
    this.handle = cx.focus_handle();
    if (!(typeof herdrAll.checking === "function" && herdrAll.checking())) this.handle.focus();
  }
  choose(tab) {
    if (!tab) return;
    closeOverlay(props()?.overlay);
    run("layout.select", { stack: "panel-body", child: tab.id });
    run("layout.show", { id: "panel" });
  }
  render() {
    const t = theme(), tabs = props()?.tabs ?? [];
    return v_flex().id("side-menu").track_focus(this.handle).size_full().p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % Math.max(1, tabs.length);
        else if (e.key === "up") this.at = (this.at + tabs.length - 1) % Math.max(1, tabs.length);
        else if (e.key === "enter") return this.choose(tabs[this.at]);
        else if (e.key === "escape") return closeOverlay(props()?.overlay);
        else return;
        cx.notify();
      })
      .children(tabs.map((x, i) => h_flex().id(`side-item-${x.id}`).h(32).flex_none().px(9).gap(9).items_center().rounded(7).cursor_pointer().text_color(t.foreground)
        .when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click(() => this.choose(x))
        .child(svg(x.icon).size(14).flex_none().text_color(t.muted)).child(div().flex_1().min_w(0).truncate().child(x.title))
        .when(Boolean(x.badge), (el) => el.child(div().flex_none().px(5).h(16).rounded(8).flex().items_center().text_size(10.5).font_bold().bg(t.blocked + "2e").text_color(t.blocked).child(String(x.badge))))));
  }
}
