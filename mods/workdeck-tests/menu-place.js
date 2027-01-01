// Where a menu of the Tests tab stands: under the control that opens it and in line with it, not where the pointer is.
// The tab draws its menus itself, in its own px (before zoom, from its top left corner). No imports: `node --test` loads it.
const GAP = 2, EDGE = 6; // GAP: between a control and its menu
const zoomOf = (zoom) => (zoom > 0 ? zoom : 1);

/** The place under a control. `bounds`: the control's, from its press; `origin`: the tab's corner; both in the window's px.
 *  → { x, y, right, above }, or null when one of them isn't known. */
export function underBox(bounds, origin, zoom = 1) {
  if (!bounds || !origin || ![bounds.x, bounds.y, bounds.width, bounds.height, origin.x, origin.y].every(Number.isFinite)) return null;
  const z = zoomOf(zoom), x = (bounds.x - origin.x) / z, top = (bounds.y - origin.y) / z;
  return { x, y: top + bounds.height / z + GAP, right: x + bounds.width / z, above: top - GAP };
}

/** The place under a button of the top bar, which is right above the tab: the button's `x` and `width` in the window's px.
 *  The bar's own padding is already between the two, so the menu starts at the tab's very top (`flush`). */
export function underBar(x, width, origin, zoom = 1) {
  if (![x, width, origin?.x].every(Number.isFinite)) return null;
  const z = zoomOf(zoom), left = (x - origin.x) / z;
  return { x: left, y: 1, right: left + width / z, flush: true };
}

/** → { left, top } of a menu `width` x `height` in a tab of `size`. Left edges in line; the right edges where it would
 *  leave the tab; above the control when there is room only there. No `at`: the top right corner. */
export function spot(at, width, height, size) {
  const wide = size?.width ?? 900, room = size?.height ?? 600, tall = Math.min(height, room - 12);
  let x = at?.x ?? wide, y = at?.y ?? EDGE;
  if (Number.isFinite(at?.right) && x + width > wide - 8) x = at.right - width;
  if (Number.isFinite(at?.above) && y + tall > room - EDGE && at.above - tall >= EDGE) y = at.above - tall;
  return { left: Math.max(EDGE, Math.min(x, wide - width - 8)), top: Math.max(at?.flush ? 0 : EDGE, Math.min(y, room - tall - EDGE)) };
}
