// The top bar of a Setup check tab (mods/workdeck-setup-check): its title, what needs a step, when it looked, and its buttons.
// The page tells its state in shared "setup-check.top" and takes its commands; it has no header of its own.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, shared } from "herdr";

export function checkBar(bar, t) {
  const d = shared("setup-check.top") ?? {}, ink = t.foreground.slice(0, 7), own = "mods/workdeck-setup-check/icons/", room = bar.room();
  const pill = (n, one, many, color) => div().flex_none().h(20).px(8).flex().items_center().rounded(10).bg(color.slice(0, 7) + "1f").border(1).border_color(color.slice(0, 7) + "2e").text_size(11).text_color(color).child(room > 520 ? `${n} ${n === 1 ? one : many}` : String(n)).id(`check-n-${many}`).tooltip(`${n} ${n === 1 ? one : many}`);
  const refresh = svg(own + "refresh.svg").size(14);
  return h_flex().id("check-bar").flex_1().min_w(0).h_full().gap(8).items_center()
    .child(svg("mods/workspace-chrome/circle-check.svg").size(14).flex_none().text_color(t.foreground))
    .child(div().min_w(40).truncate().text_size(12.8).font_medium().text_color(t.foreground).child("Setup check"))
    .when(d.step > 0, (el) => el.child(pill(d.step, "needs a step", "need a step", t.working)))
    .when(d.missing > 0, (el) => el.child(pill(d.missing, "is missing", "are missing", t.blocked)))
    .when(d.step === 0 && d.missing === 0 && !d.busy, (el) => el.child(pill(d.ready, "ready", "ready", t.muted)))
    .when(Boolean(d.when) && room > 620, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(d.when)))
    .child(div().flex_1())
    .child(h_flex().flex_none().gap(2).items_center()
      .child(bar.button(t, "check-report", svg(own + "copy.svg").size(14).text_color(d.copied ? t.accent : t.muted), d.copied ? "Copied" : "Copy report, without names or paths", () => run("workdeck-setup-check.report")))
      .child(bar.button(t, "check-again", d.busy ? refresh.spin(900) : refresh, "Check again", () => run("workdeck-setup-check.check"))));
}
