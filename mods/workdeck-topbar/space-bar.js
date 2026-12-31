// The top bar over a space's page (workdeck-space-page): the space's tile, name and folder, and what can be done with it.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { home, panes, run, shared, spaces } from "herdr";
import * as herdrAll from "herdr";
import { cancelModDrag, recentlyDragged } from "./drag.js";
import { spaceFit } from "./space-fit.js";

// The colours of the spaces' tiles, as in workdeck-spaces.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const tilde = (p) => (p === home() ? "~" : p?.startsWith(`${home()}/`) ? `~${p.slice(home().length)}` : p ?? "");

/** bar: the top bar's view. pad: the room for the window's buttons. */
export function spaceBar(bar, t, pad) {
  const root = h_flex().id("space-bar").size_full().min_w(0).px(14).pl(Math.max(14, pad)).gap(10).items_center().bg(t.chrome).border_b(1).border_color(t.border)
    .on_size_change(({ width }, cx) => { bar.barWidth = width; if (width !== bar.pageWidth) { bar.pageWidth = width; cx.notify(); } });
  const space = spaces().find((s) => s.id === shared("space.page")?.space);
  if (!space) return root;
  const tabs = new Set((space.tabs ?? []).map((x) => x.id)), folder = tilde(panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || space.folder);
  const own = (shared("space.windows")?.ids ?? []).includes(space.id), name = space.name || "Space";
  const color = (shared("space.colors") ?? {})[space.id] ?? "ansi6";
  const quiet = own ? [{ id: "page-back", label: "Move to main window", icon: "mods/workspace-chrome/chevron-left.svg", act: () => run(`workdeck-spaces.back:${space.id}`) }]
    : [{ id: "page-rename", label: "Rename", icon: "mods/workspace-chrome/square-pen.svg", act: () => run("space.rename", { id: space.id }) },
      ...(/[^A-Za-z0-9]/.test(space.id) ? [] : [{ id: "page-window", label: "Open in separate window", icon: "mods/workdeck-topbar/icons-external.svg", act: () => run(`workdeck-spaces.window:${space.id}`) }])];
  const main = { id: own ? "page-show" : "page-open", label: own ? "Show window" : "Open", act: () => run("workdeck-space-page.open") };
  const fit = spaceFit({ width: bar.pageWidth ?? bar.barWidth ?? 800, pad, name, quiet: quiet.map((x) => x.label), main: main.label, extra: herdrAll.window?.()?.buttons ? 90 : 0 });
  const button = (b, strong) => {
    const small = fit.icons && !strong;
    return h_flex().id(b.id).h(27).flex_none().items_center().justify_center().rounded(7).cursor_pointer().text_size(12).font_medium()
      .when(small, (e) => e.w(28).tooltip(b.label)).when(!small, (e) => e.px(11))
      .bg(strong ? t.accent : t.foreground.slice(0, 7) + "0f").text_color(strong ? t.accent_foreground : t.foreground).hover((s) => (strong ? s.opacity(0.88) : s.bg(t.hover)))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
      .on_click((_e, cx) => { cx.stop_propagation(); if (!recentlyDragged()) b.act(); })
      .child(small ? svg(b.icon).size(14) : b.label);
  };
  return root
    .child(h_flex().size(26).flex_none().items_center().justify_center().rounded(7).bg(color.startsWith("#") ? color : MARK[color] ?? t[color]).text_size(12.5).font_bold().text_color("#ffffff").child([...name][0].toUpperCase()))
    .child(div().flex_none().max_w(fit.name).truncate().text_size(13.5).font_semibold().text_color(t.foreground).tooltip(`${name}\n${folder}`).child(name))
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).when(fit.folder, (e) => e.child(folder)))
    .child(h_flex().flex_none().gap(8).items_center().children(quiet.map((b) => button(b, false))).child(button(main, true)))
    .when(Boolean(herdrAll.window?.()?.buttons), (el) => el
      .child(bar.button(t, "minimize", "−", "Minimize", () => run("window.minimize")))
      .child(bar.button(t, "maximize", "□", "Maximize", () => run("window.maximize")))
      .child(bar.button(t, "close-window", svg("mods/workdeck-pane-controls/close.svg").size(14), "Close", () => run("window.close"))));
}
