// Which of the right panel's tabs fit in a width; the others go into a menu (workdeck-side-menu).
export const GAP = 3, MORE = 34;
const BADGE = 24;
// Padding, border, icon and its gap, then the title at 12.8 px, a little generously.
export const widthOf = (tab) => 37 + Math.ceil([...tab.title].length * 7.4) + (tab.badge || tab.mark ? BADGE : 0);
export function fit(tabs, room, active = null) {
  const total = (list) => list.reduce((sum, x) => sum + widthOf(x), 0) + GAP * Math.max(0, list.length - 1);
  if (total(tabs) <= room) return { shown: tabs, hidden: [] };
  // The active one always stays; the others in their order, as long as there is room beside the menu's button.
  const more = MORE + (tabs.some((x) => x.badge) ? BADGE - 6 : 0) + GAP, keep = new Set(tabs.filter((x) => x.id === active).map((x) => x.id));
  for (const x of tabs) {
    if (keep.has(x.id)) continue;
    if (total(tabs.filter((y) => keep.has(y.id) || y === x)) + more > room) break;
    keep.add(x.id);
  }
  return { shown: tabs.filter((x) => keep.has(x.id)), hidden: tabs.filter((x) => !keep.has(x.id)) };
}
