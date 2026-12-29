// The file with its changed lines coloured (main.js, litView()): which rows it has and what each is. Herdr's
// Editor can't colour a line, so this is drawn beside it, not in it. No app here, so it runs under `node`.
import { language, spans, colorPieces } from "./syntax.js";
import { wrapEnds } from "./wrap.js";

const TAB = 4;
const untab = (text) => text.replace(/[^\t]*\t/g, (s) => s.slice(0, -1).padEnd((s.length - 1) - (s.length - 1) % TAB + TAB));

// Every line of `text`: { text, kind: "added" | "changed" | null, cut: lines were deleted before it, end: after it }.
export function lines(text, marks) {
  const out = text.split("\n").map((s) => ({ text: untab(s.endsWith("\r") ? s.slice(0, -1) : s), kind: null, cut: false, end: false }));
  for (const m of marks) {
    if (m.kind === "deleted") { if (m.line < out.length) out[m.line].cut = true; else out[out.length - 1].end = true; }
    else for (let i = m.line; i < m.line + m.count && i < out.length; i++) out[i].kind = m.kind;
  }
  return out;
}

// The rows on screen, `columns` characters wide: { line, start, end }; `first[line]` is a line's first row.
export function rows(list, columns) {
  const out = [], first = [];
  list.forEach((l, line) => {
    first.push(out.length);
    let start = 0;
    for (const end of wrapEnds(l.text, columns) ?? [l.text.length]) { out.push({ line, start, end }); start = end; }
  });
  return { rows: out, first };
}

// The coloured pieces of each line, worked out as they are asked for. A block comment goes on over its lines.
export function painter(list, path) {
  const kind = language(path), done = [], open = [false];
  const paint = (i) => {
    const text = list[i].text;
    let head = 0, colors = [];
    if (open[i]) {
      const close = text.indexOf("*/");
      head = close < 0 ? text.length : close + 2;
      colors.push({ start: 0, end: head, tone: "comment" });
    }
    if (kind && head < text.length && text.length < 2000)
      for (const s of spans(text.slice(head), kind)) colors.push({ ...s, start: s.start + head, end: s.end + head });
    const last = colors[colors.length - 1], said = last ? text.slice(last.start, last.end) : "";
    open[i + 1] = open[i] && head === text.length && !text.endsWith("*/") ? true
      : Boolean(last && last.tone === "comment" && last.end === text.length && said.startsWith("/*") && (said.length < 4 || !said.endsWith("*/")));
    done[i] = colorPieces(text, null, colors.filter((c) => c.end > c.start)) ?? [{ text, tone: null }];
  };
  return (i) => { for (let n = done.length; n <= i; n++) paint(n); return done[i]; };
}
