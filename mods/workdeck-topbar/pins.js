// A copy of workdeck-agents/pins.js (a mod can't import another's files): change them together.
// Pinned tabs, of any kind: shared "my-tabs.pinned" is a list of tab ids, the first pinned first. They stay
// at the top of their space's tabs, have no "×", and workdeck-topbar/file-tab.js never puts another file in one.
export const PINS = "my-tabs.pinned";
export const pinsOf = (value) => (Array.isArray(value) ? value : []);
// The list after pinning or unpinning a tab. Tabs that are gone are dropped, unless none are known yet.
export function toggled(value, id, spaces) {
  const there = new Set((spaces ?? []).flatMap((s) => (s.tabs ?? []).map((t) => t.id)));
  const list = pinsOf(value).filter((x) => x !== id && (!there.size || there.has(x)));
  return pinsOf(value).includes(id) ? list : [...list, id];
}
export function pinnedFirst(tabs, value, idOf = (tb) => tb.tab.id) {
  const at = new Map(pinsOf(value).map((id, i) => [id, i]));
  const pinned = tabs.filter((tb) => at.has(idOf(tb)));
  if (!pinned.length) return tabs;
  return [...pinned.sort((a, b) => at.get(idOf(a)) - at.get(idOf(b))), ...tabs.filter((tb) => !at.has(idOf(tb)))];
}
