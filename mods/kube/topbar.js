// Added for this setup: the top bar (workdeck-topbar) draws this panel's title, search and refresh.
// A copy isn't told its pane, but commands reach only the copies on screen. So a copy without a pane asks for the one
// kube pane of the shown tab that no other copy has, and the copy on screen that has none takes it.
import { layout, nextCommand, panes, run, setShared, shared, spaces } from "herdr";

export const TOP = "kube.top"; // {pane: what the top bar draws for it}
const taken = new Map(); // pane -> {bar, at}: the copies alive now

export class Bar {
  constructor(cx, act) {
    this.born = Date.now();
    this.look();
    cx.spawn(async (cx) => {
      for (;;) {
        const [what, pane, name, value] = String(await nextCommand()).split(":");
        if (what === "claim" && !this.pane && pane && this.free() === pane) { this.pane = pane; this.beat(); cx.notify(); }
        if (what === "top" && pane && pane === this.pane) { act(name, decodeURIComponent(value ?? ""), cx); cx.notify(); }
      }
    });
    cx.timer.after(60, () => this.ask());
    cx.timer.every(400, (cx) => {
      this.beat();
      this.ask();
      const was = this.on();
      this.look();
      if (was !== this.on()) cx.notify();
    });
  }
  beat() { if (this.pane) taken.set(this.pane, { bar: this, at: Date.now() }); }
  look() {
    try { this.has = JSON.stringify(layout() ?? null).includes('"workdeck-topbar"'); } catch { this.has = false; }
    this.late = Date.now() - this.born > 2000;
  }
  free() {
    const tab = spaces().find((s) => s.active)?.tabs?.find((x) => x.active)?.id;
    const open = panes().filter((p) => p.tab === tab && p.mod === "kube" && !(Date.now() - (taken.get(p.pane)?.at ?? 0) < 2000));
    return open.length === 1 ? open[0].pane : null;
  }
  ask() { const pane = this.pane ? null : this.free(); if (pane) run(`kube.claim:${pane}`); }
  /** Whether the top bar has the title, so none is drawn in the panel. */
  on() { return Boolean(this.has && (this.pane || !this.late)); }
  tell(state, cx) {
    const text = this.pane ? JSON.stringify(state) : null;
    if (!text || text === this.told) return;
    this.told = text;
    cx.timer.after(0, () => {
      const here = new Set(panes().map((p) => p.pane));
      setShared(TOP, { ...Object.fromEntries(Object.entries(shared(TOP) ?? {}).filter(([pane]) => here.has(pane))), [this.pane]: state });
    });
  }
}
