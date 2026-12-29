// Where a pane's buttons go. Herdr tells a mod neither a pane's height nor its place, so:
// - the header is a one-pixel strip at the pane's bottom (drawn after the terminal, so what hangs
//   from it shows over the text, and still under dialogs);
// - each strip records its own box when the pointer moves;
// - a pane's top is the work area's top, or just under the lowest pane above it.
export const GAP = 8; // the layout's pane gap
const BORDER = 1;

// Pixels from the strip's bottom edge up to the pane's inner top, or null when not known yet.
// `me` and `others` are strips: { x, width, bottom }. `top`: the work area's first pane edge.
export function riseOf(me, others, top) {
  if (!me) return null;
  let edge = top;
  for (const o of others) {
    if (!o) return null;
    const overlaps = o.x < me.x + me.width - 1 && me.x < o.x + o.width - 1;
    if (overlaps && o.bottom < me.bottom - 1) edge = Math.max(edge, o.bottom + BORDER + GAP);
  }
  return Math.max(0, me.bottom - edge - BORDER);
}

// The only pane on screen fills the work area: its strip's bottom follows from the window's height.
export const loneRise = (viewport, top, below) => Math.max(0, viewport - below - top - 2 * BORDER);
