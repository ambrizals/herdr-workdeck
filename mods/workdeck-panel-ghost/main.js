// The right panel's picture, over everything while it opens or closes: the main window changes its size
// once, underneath, and is covered or uncovered smoothly (workdeck-topbar's toggleSide). props { child, open, width, time }.
import { View, div } from "gpui-kit";
import { props, theme, shared } from "herdr";

const drawn = globalThis[Symbol.for("my-panel.drawn")] ??= new Map(); // slide.js
export default class PanelGhost extends View {
  render(cx) {
    const p = props() ?? {}, t = theme(), go = shared("my-panel.ghost") === p.key;
    const away = p.open ? !go : go, picture = drawn.get(p.child)?.(cx) ?? null;
    return div().id("ghost").relative().size_full().overflow_hidden()
      .child(div().id("ghost-in").absolute().top(0).left(away ? p.width : 0).w_full().h_full().p(8).bg(t.canvas ?? t.chrome)
        .transition("left", { duration: p.time ?? 190, easing: "ease-out" }).children([picture].filter(Boolean)));
  }
}
