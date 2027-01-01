// Where a menu goes that a button opens: under the button and in line with it, not where the pointer happens to be.
// No imports, so `node --test` can load it. A copy is in each mod that opens such a menu: change every copy.
const EDGE = 8;

/** The window's size in the pixels of mouse events, or null (a check, a test). */
export function room() {
  try {
    const size = globalThis.window?.viewport_size?.();
    return size && Number.isFinite(size.width) && Number.isFinite(size.height) ? size : null;
  } catch { return null; }
}

/** → { at } for openOverlay(), or {} when the button's box isn't known: the menu opens at the pointer then.
 *  `box`: the `bounds` of the press on the button, in the window's pixels. `width`, `height`: the menu's, before zoom.
 *  The left edges are in line. Where the menu would leave the window, the right edges are. It opens above the button
 *  only when its exact `height` is given and there is no room below. */
export function under(box, width, { height = 0, zoom = 1, gap = 4, win = room() } = {}) {
  if (!box || ![box.x, box.y, box.width, box.height].every(Number.isFinite) || !(width > 1)) return {};
  const z = zoom > 0 ? zoom : 1, w = width * z, h = height * z, g = gap * z;
  let x = box.x, y = box.y + box.height + g;
  if (win) {
    if (x + w > win.width - EDGE) x = box.x + box.width - w;
    x = Math.max(EDGE, Math.min(x, win.width - w - EDGE));
    if (h > 0 && y + h > win.height - EDGE && box.y - g - h >= EDGE) y = box.y - g - h;
  }
  return { at: { x: Math.round(x), y: Math.round(y) } };
}

/** The box of a press that is still fresh: a menu opened by a key, or long after, has no button to stand under. */
export function fresh(pressed, now = Date.now(), within = 800) {
  return pressed?.box && now - pressed.at <= within ? pressed.box : null;
}
