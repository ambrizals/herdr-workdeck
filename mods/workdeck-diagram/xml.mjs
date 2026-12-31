// A diagram's text. draw.io writes which browser, which moment and how far you scrolled into every save; that is left out here, so a file
// changes only when the diagram does. Used by the page as well, so nothing of Node is in here.

export const blank = (name = "Page-1") => `<mxfile>\n  <diagram id="page-1" name="${escape(name)}">\n    <mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0">\n      <root>\n        <mxCell id="0" />\n        <mxCell id="1" parent="0" />\n      </root>\n    </mxGraphModel>\n  </diagram>\n</mxfile>\n`;
export const escape = (s) => String(s).replace(/[&<>"\n]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "\n": "&#10;" })[c]);

const HEAD = /^\uFEFF?\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/, NOISE = /\s(?:host|agent|modified|etag|version|type|pages)="[^"]*"/g;
/** The text of a diagram as it is kept. Throws when it isn't one, or is cut off. */
export function normal(text) {
  const s = String(text).replace(HEAD, "").trimEnd(), kind = /^<(mxfile|mxGraphModel)(?=[\s>/])/.exec(s)?.[1];
  if (!kind || !(s.endsWith(`</${kind}>`) || /^<\w+[^>]*\/>$/.test(s))) throw new Error("This file isn't a draw.io diagram");
  if (/<!(?:DOCTYPE|ENTITY)/i.test(s)) throw new Error("This file has parts a diagram doesn't have");
  // dx and dy are how far the page was scrolled.
  return `${s.replace(/^<mxfile[^>]*>/, (tag) => tag.replace(NOISE, "")).replace(/<mxGraphModel[^>]*>/g, (tag) => tag.replace(/\sd[xy]="[^"]*"/g, ""))}\n`;
}
/** How much is in it. A page kept packed (an older setting of draw.io) isn't counted. */
export function count(text) {
  const pages = (text.match(/<diagram[\s>]/g) ?? []).length || 1, shapes = (text.match(/<mxCell[^>]*\svertex="1"/g) ?? []).length;
  return { pages, shapes, packed: /<diagram[^>]*>\s*[A-Za-z0-9+/=%]{8,}\s*<\/diagram>/.test(text) };
}
