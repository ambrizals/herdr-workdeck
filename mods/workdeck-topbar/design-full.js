// A FigCraft tab has a header of its own, so Herdr's top bar folds to nothing while one is in front, as in a split
// (main.js `fold`): the right sidebar keeps its tabs, in the strip above it. The bar stays where something else needs it: the window's own buttons, or the traffic lights over the page.
/** Whether a Browser pane has a design, known before its page is there: from its page now, else the one it had (kept
 *  over a restart), else because FigCraft was opened a moment ago and this pane has no page yet. */
export function hasDesign({ page, last, opened, now, isDesign }) {
  if (page?.url) return isDesign(page);
  if (last) return isDesign({ url: last });
  return Boolean(opened) && now - opened < 20_000;
}
/** Whether the bar is away. `design`: a FigCraft page is in front. `pane`: its pane, `shown`: the panes of the tab in
 * front: beside another pane the bar stays, for that one. `page`: a space's page covers it. */
export function barAway({ design, pane, shown, page, only, buttons, sidebarHidden }) {
  return Boolean(design) && shown.length === 1 && shown[0] === pane && !page && !only && !buttons && !sidebarHidden;
}
