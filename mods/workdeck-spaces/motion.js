// Smooth changes for a list, shared by workdeck-spaces and workdeck-agents (a mod can't import from another: change
// both). Herdr animates natively from what an element showed before, so a change takes two draws: one where
// it starts and one where it ends; a last one drops what is no longer seen. Between them nothing is redrawn.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shifts } from "./shifts.js";

export const TIME = 240;
const EASE = { duration: TIME, easing: "ease-out" };
const START = 0, GO = 1, REST = 2;

export class Motion {
  items = new Map();
  heights = new Map();
  serial = 0;
  // Around each render. still: show everything at once (herdr-app check).
  begin(still) { this.still = still; this.quiet = false; this.drawn = new Set(); this.fresh = []; }
  end(cx) {
    for (const k of [...this.items.keys()]) if (!this.drawn.has(k)) { this.items.delete(k); this.heights.delete(k); }
    const mine = this.fresh;
    if (!mine.length) return;
    cx.spawn(async (cx) => {
      await cx.sleep(34);
      for (const m of mine) m.phase = GO;
      cx.notify();
      await cx.sleep(TIME + 180);
      for (const m of mine) m.phase = REST;
      cx.notify();
    });
  }
  // Another list than the last draw's (another space): it is there at once. Only changes within one list move.
  scene(id) { if (this.shown !== id) this.quiet = true; this.shown = id; }
  start(m) { const rest = this.still || this.quiet; m.phase = rest ? REST : START; m.n = ++this.serial; if (!rest) this.fresh.push(m); return m; }
  seen(key) { this.drawn.add(key); return this.items.get(key); }

  // One value at a time in a window h high: the next one comes from below and pushes the last one out at the top.
  slide(key, value, h, draw, right = false) {
    let m = this.seen(key);
    if (!m) this.items.set(key, m = { value, from: null, phase: REST, n: 0 });
    else if (m.value !== value) this.items.set(key, m = this.start({ value, from: m.value }));
    const cell = (v) => h_flex().h(h).flex_none().items_center().when(right, (el) => el.justify_end()).child(draw(v));
    if (m.from === null) return cell(value);
    if (m.phase === REST) { m.from = null; return cell(value); }
    return div().h(h).flex_none().overflow_hidden().child(v_flex().id(`${key}~${m.n}`).relative().top(m.phase === START ? 0 : -h).transition("top", EASE)
      .child(cell(m.from)).child(cell(value)));
  }

  // The items of one column: new ones rise into place, the others glide from where they were.
  column(key, keys, gap = 0) {
    const old = this.seen(key);
    if (!old) this.items.set(key, { keys });
    else if (old.keys.join("\n") !== keys.join("\n")) {
      for (const [k, by] of shifts(old.keys, keys, this.heights, gap)) if (this.items.has(k)) this.items.set(k, this.start({ by, fade: false }));
      old.keys = keys;
    }
  }
  place(key, el, order = 0) {
    let m = this.seen(key);
    if (!m) this.items.set(key, m = this.start({ by: 12, fade: true, delay: Math.min(order, 6) * 30 }));
    const box = v_flex().id(`${key}~${m.n}`).flex_none().on_size_change(({ height }) => { this.heights.set(key, height); }).child(el);
    if (m.phase === REST) return box;
    const ease = { ...EASE, delay: m.delay ?? 0 };
    return box.relative().top(m.phase === START ? m.by : 0).transition("top", ease)
      .when(m.fade, (x) => x.opacity(m.phase === START ? 0 : 1).transition("opacity", ease));
  }

  // Something that opens and closes in height. draw is still called while it closes. now: it came with its parent.
  fold(key, open, now, draw) {
    let m = this.items.get(key);
    if (!m && !open) return null;
    this.drawn.add(key);
    if (!m) this.items.set(key, m = now ? { open, phase: REST, n: 0 } : this.start({ open }));
    else if (m.open !== open) this.items.set(key, m = this.start({ open, id: m.id ?? m.n }));
    if (!open && m.phase === REST) { this.items.delete(key); return null; }
    const full = this.heights.get(key), h = open === (m.phase === START) ? 0 : full;
    const inner = v_flex().id(`${key}-in`).flex_none().on_size_change(({ height }) => { this.heights.set(key, height); }).child(draw());
    const box = v_flex().id(`${key}~${m.n}`).flex_none();
    if (m.phase === REST) return box.child(inner);
    return box.overflow_hidden().when(h !== undefined, (el) => el.h(h)).transition("height", EASE).child(inner);
  }
}
