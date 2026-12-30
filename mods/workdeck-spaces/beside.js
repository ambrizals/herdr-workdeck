// A menu of the sidebar, kept inside the sidebar: the Browser tab is a window above Herdr's, which has to hide for
// a popup over it, and that looks as if its page loaded again. What stays beside it is noted for mods/cockpit-browser.
import { openOverlay, setShared, layout, settings } from "herdr";

const EDGE = 4;
/** Where a menu goes to stay in a sidebar of `room` px, or null when it doesn't fit. */
export function placeIn(room, width, at) {
  if (!at || !Number.isFinite(at.x) || !Number.isFinite(at.y) || !(width + 2 * EDGE <= room)) return null;
  return { x: Math.round(Math.max(EDGE, Math.min(at.x, room - width - EDGE))), y: Math.round(at.y) };
}
const sidebar = () => { const n = layout()?.children?.find((c) => c.id === "sidebar"); return n && !n.hidden ? n.size?.px ?? 0 : 0; };

export function openBeside(spec, event) {
  const at = (settings()?.zoom ?? 1) === 1 ? placeIn(sidebar(), spec.width, event?.position ?? event?.down?.position) : null;
  const id = openOverlay({ ...spec, ...(at ? { at } : {}) });
  setShared("cockpit.web.beside", at ? { mod: spec.mod, id, at: Date.now() } : null);
  return id;
}
