// When the popup of subagents is open: one per bar (the top bar's, or a split window's). The bar's copy decides
// (usage-logic.js `step`), the popup (usage-popup.js) draws what is in shared `my-usage.popup` and reports what
// happens on it in shared `my-usage.signal`.
import { closeOverlay, exec, openOverlay, setShared, shared } from "herdr";
import { closed, place, popupData, popupWidth, step } from "./usage-logic.js";

export const KEY = "my-usage.popup", SIGNAL = "my-usage.signal";

// macOS "Reduce motion", read once. A failure means off.
let asked = false, reduce = false;
export function readMotion() {
  if (asked) return;
  asked = true;
  exec("defaults", ["read", "com.apple.universalaccess", "reduceMotion"], { timeout: 3000 }).then((r) => { reduce = r.code === 0 && r.stdout.trim() === "1"; }, () => {});
}

export class Popups {
  constructor(key, seeAll) { this.key = key; this.seeAll = seeAll; this.m = closed(); this.id = null; this.all = false; this.now = null; this.heard = shared(SIGNAL)?.n; } // what was said before this bar existed is old
  get open() { return this.m.phase === "open" || this.m.phase === "closing"; }
  get pinned() { return this.m.pinned; }
  send(cx, event) {
    const [m, out] = step(this.m, event);
    const changed = m.phase !== this.m.phase || m.pinned !== this.m.pinned;
    this.m = m;
    for (const o of out) {
      if (o.timer) cx.spawn(async (cx) => { await cx.sleep(o.ms); this.send(cx, { type: o.timer, n: o.n }); });
      else if (o.do === "remove") this.remove();
      else this.publish();
    }
    if (changed) cx.notify(); // the bar's own edge
  }
  // The pointer over the bar: where the bar is, for the popup's place.
  hover(cx, on) {
    if (on && !this.now?.subs) return;
    this.send(cx, { type: on ? "enter" : "leave", where: "bar" });
  }
  publish() {
    const now = this.now;
    if (!now?.subs || !this.box) return;
    const data = popupData(now.c, { all: this.all, viewing: now.viewing });
    const state = { owner: this.key, phase: this.m.phase, pinned: this.m.pinned, pane: now.pane, parent: now.terminal, tab: now.tab, box: this.box, reduce, data };
    const old = shared(KEY);
    if (old?.id && old.owner !== this.key) closeOverlay(old.id); // one popup at a time
    if (!this.id) {
      if (this.m.phase !== "open") return;
      setShared(KEY, { ...state, id: null });
      const win = window.viewport_size().width, width = popupWidth(win);
      this.id = openOverlay({ mod: "workdeck-topbar", kind: "window", frame: "none", at: place(this.box, width, win), props: { usagePopup: true, key: this.key } });
      this.shown = null;
    }
    const text = JSON.stringify({ ...state, id: this.id });
    if (text !== this.shown) { this.shown = text; setShared(KEY, JSON.parse(text)); }
  }
  /** A reading asked for by the popup: it gets it now, without waiting for the bar's next drawing. */
  fresh(c, terminal) {
    if (!c || this.now?.terminal !== terminal || this.m.phase !== "open") return;
    this.now = { ...this.now, c };
    this.publish();
  }
  remove() {
    if (this.id) closeOverlay(this.id);
    this.id = null; this.shown = null;
    if (this.all) { this.all = false; this.seeAll(null); }
    if (shared(KEY)?.owner === this.key) setShared(KEY, null);
  }
  /** After each drawing of the bar. now: what the bar is about, or null without one. */
  sync(cx, now) {
    this.now = now;
    const said = shared(SIGNAL), fresh = said && said.key === this.key && said.n !== this.heard;
    if (this.m.phase === "closed" && !fresh) return;
    cx.spawn(async (cx) => {
      await cx.sleep(1); // a task starts inside the drawing that made it, where nothing may be changed
      if (fresh && said.n !== this.heard) {
        this.heard = said.n;
        if (said.type === "all") { this.all = true; this.seeAll(this.now?.terminal ?? null, cx); this.publish(); }
        else if (said.type === "enter" || said.type === "leave") this.send(cx, { type: said.type, where: "popup" });
        else this.send(cx, { type: said.type });
      }
      if (this.m.phase === "closed") return;
      const it = this.now, state = shared(KEY);
      // Another tab or space, the terminal gone, no subagents left, or the popup closed itself: it goes at once.
      if (!it?.subs || (this.id && (state?.owner !== this.key || state.parent !== it.terminal || state.tab !== it.tab))) this.send(cx, { type: "drop" });
      else this.publish();
    });
  }
}
