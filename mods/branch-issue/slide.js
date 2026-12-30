// The right panel's tabs slide in: from the right when the new tab is further right, else from the left.
// The old one is pushed out beside it. Herdr shows one child of a stack at a time, so the new panel
// draws both: all mods share one script world, where each leaves how to draw it. A copy of this file is in
// every panel's mod (a mod can't import from another). Opening and closing the panel: workdeck-panel-ghost.
import { div } from "gpui-kit";
import { layout, props, shared, setShared, spaces } from "herdr";
import * as herdrAll from "herdr";

const drawn = globalThis[Symbol.for("my-panel.drawn")] ??= new Map(); // [id]: draws it as it is now
const SETTLE = 700; // ms after another space came: its own tab is there at once, without a slide
const TIME = 190, KEY = "my-panel.shown";
export function find(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const x of node.children ?? []) { const hit = find(x, id); if (hit) return hit; }
  return null;
}
// Which side it comes from: 1 right, -1 left, 0 stays (the same tab, or one that is gone).
// "closed": the panel was hidden (workdeck-topbar says so), and comes in from the window's edge.
export function side(order, from, to) {
  if (from === "closed") return 1;
  const a = order.indexOf(from), b = order.indexOf(to);
  return a < 0 || b < 0 || a === b ? 0 : b > a ? 1 : -1;
}
export function sliding(Panel, id) {
  const draw = Panel.prototype.render;
  Panel.prototype.render = function (cx) {
    const el = draw.call(this, cx);
    if (props()?.overlay || (typeof herdrAll.checking === "function" && herdrAll.checking())) return el;
    const shown = layout(), root = shown?.root ?? shown, panel = find(root, "panel"), body = find(root, "panel-body");
    if (!body || !panel) return el;
    const space = spaces().find((x) => x.active)?.id;
    if (drawn.get("space") !== space) { drawn.set("space", space); drawn.set("spaceAt", Date.now()); }
    const s = (this._slide ??= { x: 0, on: false, busy: false }), last = shared(KEY) ?? null;
    if (!panel.hidden && body.active === id && last !== id && !s.busy) {
      const from = Date.now() - drawn.get("spaceAt") < SETTLE ? 0 : side((body.children ?? []).map((c) => c.id), last, id), wide = Math.max(panel.min ?? 0, panel.size?.px ?? 400);
      Object.assign(s, { x: from * wide, on: false, busy: true, from: from * wide, old: from ? drawn.get(last) ?? null : null });
      cx.spawn(async (cx) => {
        setShared(KEY, id);
        // Drawn outside first (1 ms), then moved in: only changes made after a transition is there are animated.
        await cx.sleep(40);
        Object.assign(s, { x: 0, on: true }); cx.notify();
        await cx.sleep(TIME + 40);
        Object.assign(s, { on: false, busy: false, old: null }); cx.notify();
      });
    }
    drawn.set(id, (cx) => {
      // Drawn by another mod here: what this one still has to save waits for its own turn.
      const { pending } = this;
      if (pending) this.pending = {};
      try { return draw.call(this, cx); } catch { return null; } finally { if (pending) this.pending = pending; }
    });
    const old = s.old?.(cx) ?? null; // an element is used once, so anew each time
    const move = (box) => box.absolute().top(0).w_full().h_full().transition("left", { duration: s.on ? TIME : 1, easing: "ease-out" });
    return div().id("panel-slide").relative().size_full().min_h(0).overflow_hidden()
      .on_size_change((size) => { if (size.width > 0) drawn.set("size", { width: size.width, height: size.height }); })
      .child(move(div().id("panel-slide-in")).left(s.x).child(el))
      .when(Boolean(old), (box) => box.child(move(div().id("panel-slide-out")).left(s.on ? -s.from : 0).child(old)));
  };
  return Panel;
}
