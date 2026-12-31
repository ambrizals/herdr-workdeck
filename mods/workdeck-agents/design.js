/** What a page of FigCraft shows, for its tab's name; null for any other page (mods/workdeck-figcraft). */
export function designOf(page) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/edit\?/.test(page?.url ?? "")) return null;
  const file = /[?&]file=([^&]*)/.exec(page.url)?.[1];
  return { name: file ? decodeURIComponent(file.replace(/\+/g, " ")).split("/").pop().replace(/\.figcraft$/i, "") : "Designs" };
}
/** The same for a drawing (mods/workdeck-draw). */
export function drawingOf(page) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/draw\?/.test(page?.url ?? "")) return null;
  const file = /[?&]file=([^&]*)/.exec(page.url)?.[1];
  return { name: file ? decodeURIComponent(file.replace(/\+/g, " ")).split("/").pop().replace(/\.excalidraw$/i, "") : "Drawings" };
}
/** And for a diagram (mods/workdeck-diagram). */
export function diagramOf(page) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/diagram\?/.test(page?.url ?? "")) return null;
  const file = /[?&]file=([^&]*)/.exec(page.url)?.[1];
  return { name: file ? decodeURIComponent(file.replace(/\+/g, " ")).split("/").pop().replace(/\.drawio$/i, "") : "Diagrams" };
}
