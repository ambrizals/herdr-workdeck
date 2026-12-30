import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, run, props, window, shared, setShared, updates, layout, appHome, checking, openOverlay, readTextFile } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
// Never narrower than its minimum: dragged past it, the size goes on while the sidebar stops there.
const narrow = () => { const bar = find(layout(), "sidebar"); return Math.max(bar?.min ?? 0, bar?.size?.px ?? Infinity) < 160; };

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// The setup check (mods/workdeck-setup-check): its row in the footer, which needs room for a third one, and one quiet look
// some seconds after a start. A reload of this file isn't a start.
const FOOTER = 97, LOOKED = Symbol.for("workdeck-setup-check.started");
async function setup(view, cx) {
  if (!(await readTextFile(`${appHome()}/mods/workdeck-setup-check/mod.json`).catch(() => null))) return;
  view.setup = true;
  const block = find(layout(), "sidebar-footer");
  if (block && (block.size?.px ?? 0) < FOOTER) run("layout.resize", { id: "sidebar-footer", px: FOOTER });
  cx.notify();
  if (globalThis[LOOKED] || shared("space.windows")?.only) return;
  globalThis[LOOKED] = true;
  await cx.sleep(8000);
  if (shared("setup-check")?.auto !== false) openOverlay({ mod: "workdeck-setup-check", props: { start: true }, kind: "window", frame: "none", at: { x: 0, y: 0 } });
}

export default class WorkspaceChrome extends View {
  init(_props, cx) { if (props()?.footer && !checking()) cx.spawn((cx) => setup(this, cx)); }
  button(id, label, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      const row = (id, icon, label, dim, action) => h_flex().id(id).h(28).px(8).gap(9).items_center().rounded(8)
        .when(collapsed, el => el.relative().w(32).px(0).justify_center().tooltip(label))
        .text_color(dim ? t.dim : t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer()
        .on_click(action).child(svg(`mods/workspace-chrome/${icon}.svg`).size(14))
        .when(!collapsed, el => el.child(label));
      const { app, mode } = updates();
      const dot = div().size(6).rounded_full().bg(t.accent);
      return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(4).pb(8).text_size(13)
        .when(collapsed, el => el.px(0).items_center())
        .child(row("settings", "settings", "Settings", false, () => run("app.settings"))
          .when(Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading))), el => el.child(collapsed ? dot.absolute().top(5).right(6) : dot)))
        .when(Boolean(this.setup), el => {
          const { count, tip } = shared("setup-check") ?? {};
          const line = row("setup", "circle-check", "Setup check", false, () => run("mod.open", { name: "workdeck-setup-check" }));
          if (count > 0) line.child(collapsed ? div().size(6).rounded_full().bg(t.working).absolute().top(5).right(6)
            : div().ml_auto().px(6).h(17).flex().items_center().rounded(5).bg(t.working.slice(0, 7) + "2e").text_color(t.working).text_size(11).font_semibold().tooltip(tip ?? "").child(String(count)));
          return el.child(line);
        })
        .child(row("machine", "plus", "Add machine", true, () => run("mod.open", { name: "machine-add" })));
    }
    // A space's own window (workdeck-spaces/own.sh): only the name.
    if (shared("space.windows")?.only) return h_flex().size_full().bg(t.chrome).pl(window()?.fullscreen ? 16 : 82).items_center().text_size(13.5).font_semibold().text_color(t.foreground).child("Herdr");
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(4).items_center().text_size(13.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().gap(8).items_center().child(image("frame/welcome/herdr.png").size(20).rounded(5)).child(div().font_semibold().text_color(t.foreground).child("Herdr"))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/workspace-chrome/search.svg").size(15), () => run("mod.open", { name: "picker" }))))
      // No button in a layout whose sidebar can't get that narrow.
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when((find(layout(), "sidebar")?.min ?? 0) < 160 && !(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(15), toggleSidebar)));
  }
}
