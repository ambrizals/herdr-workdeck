// Runs inside draw.io's frame, before draw.io starts. It takes hold of the editor for page.js, and opens the shapes and
// format panels beside the canvas. The rest goes through the messages draw.io has for pages that show it.
addEventListener("load", () => {
  const main = App.main;
  App.main = (ready, make) => main.call(App, (ui) => { hold(ui); ready?.(ui); }, make);
});
function hold(ui) {
  const graph = ui.editor.graph;
  window.wd = {
    /** In the middle of a word, a drag or a dialog: nothing may be put under the person's hands then. */
    midway: () => graph.isEditing() || graph.isMouseDown || Boolean(ui.dialog),
    /** Another text of the same diagram, on the page and at the place where the person was looking. */
    show(xml) {
      const at = ui.currentPage?.getId(), { scale, translate } = graph.view, box = { x: graph.container.scrollLeft, y: graph.container.scrollTop }, was = { x: translate.x, y: translate.y };
      ui.setFileData(xml);
      const page = ui.pages?.find((p) => p.getId() === at);
      if (page && page !== ui.currentPage) ui.selectPage(page, true);
      graph.view.scaleAndTranslate(scale, was.x, was.y);
      graph.container.scrollLeft = box.x; graph.container.scrollTop = box.y;
      ui.editor.undoManager.clear();
    },
    text: () => ui.getFileData(true, null, null, null, null, null, null, null, null, true),
    dark: (on) => ui.setDarkMode(on),
    menu() { document.body.classList.toggle("wd-menu"); ui.refresh(); },
    panels() { const wide = innerWidth > 760; ui.toggleShapesPanel(wide); ui.toggleFormatPanel(innerWidth > 980); },
    /** Opened with the shapes in the middle; smaller when they don't fit. */
    middle() {
      const box = graph.container, has = graph.getGraphBounds();
      if (!has.width && !has.height) return ui.resetScrollbars();
      if (has.width > box.clientWidth - 40 || has.height > box.clientHeight - 40) ui.actions.get("fitWindow").funct();
      const b = graph.getGraphBounds();
      box.scrollLeft = b.x + b.width / 2 - box.clientWidth / 2; box.scrollTop = b.y + b.height / 2 - box.clientHeight / 2;
    },
    ui,
  };
}
