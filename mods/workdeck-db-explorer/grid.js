// The table grid: it scrolls itself on both axes, because a list that scrolls inside a sideways scroll
// area takes the sideways wheel for itself. It draws only the rows and columns in view, so a large
// table costs no more than a small one.
import { div, h_flex, v_flex, mono } from "./ui.js";
import { settings } from "herdr";
import * as L from "./logic.js";

export const ROW_H = 24;
export const HEAD_H = 26;
const NUM_W = 44; // the row number column
const CHECK_W = 28; // the column of check boxes
const BAR_W = 12;

export const emptyGrid = () => ({ header: [], rows: [], widths: [], selected: null });
export const makeGrid = (header, rows) => ({ header, rows, widths: L.columnWidths(header, rows), selected: null });
/** The place and size of a grid carry over to the one that replaces it, so nothing jumps. */
export const keepPlace = (grid, old) => Object.assign(grid, { area: old?.area, sx: old?.sx, sy: old?.sy });

/** Scrolls just enough to show a cell. */
export function reveal(grid, r, c) {
  const v = grid.view;
  if (!v) return;
  const y = r * ROW_H;
  if (y < grid.sy) grid.sy = y;
  else if (y + ROW_H > grid.sy + v.h) grid.sy = y + ROW_H - v.h;
  let x = 0;
  for (let i = 0; i < c; i++) x += grid.widths[i];
  if (x < grid.sx) grid.sx = x;
  else if (x + grid.widths[c] > grid.sx + v.w) grid.sx = Math.min(x, x + grid.widths[c] - v.w);
}

/**
 * opts (all optional):
 *   empty            the text when there are no columns
 *   head(i)          an element for a column's title; onHead(i, cx) for a click on it
 *   check            { on(r), all, onRow(r, event, cx), onAll(cx) }: check boxes at the left
 *   mark(r)          { text, color } instead of the row number
 *   rowColor(r)      the ground of a row; cell(r, i) → { text, color, bg, edge } for one cell
 *   editor(r, i)     an element in place of a cell
 *   onCell(r, i, event, cx)   a left press (i is null on the row number); onMenu(r, i, event, cx) a right press
 *   onNear(cx)       the end of the rows comes near
 *   note             a line in the empty space, when there are no rows
 */
export function drawGrid(t, id, grid, opts = {}) {
  if (!grid.header.length) return v_flex().flex_1().min_h(0).items_center().justify_center().text_color(t.dim).text_size(12).child(opts.empty ?? "");
  const zoom = settings().zoom || 1;
  const rows = grid.rows;
  const widths = grid.widths;
  const lead = NUM_W + (opts.check ? CHECK_W : 0);
  const content = { w: widths.reduce((a, b) => a + b, 0), h: rows.length * ROW_H };
  const area = grid.area ?? { w: 800, h: 400 }; // the grid, in script px, from its last layout
  const wide = content.w > area.w - lead;
  const view = { w: Math.max(0, area.w - lead), h: Math.max(0, area.h - HEAD_H - (wide ? BAR_W : 0)) };
  const tall = content.h > view.h;
  grid.view = view;
  grid.sx = L.clampScroll(grid.sx ?? 0, content.w, view.w);
  grid.sy = L.clampScroll(grid.sy ?? 0, content.h, view.h);
  const rowRange = L.visibleRange(grid.sy, view.h, ROW_H, rows.length);
  const colRange = L.visibleRange(grid.sx, view.w, widths, widths.length);
  let left = 0;
  for (let i = 0; i < colRange.first; i++) left += widths[i];
  const cols = [];
  for (let i = colRange.first; i < colRange.end; i++) cols.push(i);
  const scrollTo = (sx, sy, cx) => {
    const x = L.clampScroll(sx, content.w, view.w);
    const y = L.clampScroll(sy, content.h, view.h);
    if (x === grid.sx && y === grid.sy) return;
    grid.sx = x;
    grid.sy = y;
    if (opts.onNear && content.h - y - view.h < ROW_H * 30) opts.onNear(cx);
    cx.notify();
  };
  // The column under a press on a row: null on the numbers, -1 on the check boxes and beside the columns.
  const columnAt = (e) => {
    if (!e.local_position) return null;
    let x = e.local_position.x / zoom;
    if (opts.check && x < CHECK_W) return -1;
    if (x < lead) return null;
    x += grid.sx - lead;
    for (let i = 0; i < widths.length; i++) { if (x < widths[i]) return i; x -= widths[i]; }
    return -1;
  };
  // The cells of one line, moved sideways by the scroll; the columns at the left stay.
  const line = (cells) => div().flex_1().min_w(0).h_full().relative().overflow_hidden()
    .child(h_flex().absolute().top(0).h_full().left(left - grid.sx).children(cells));
  const box = (on, onClick, key) => div().id(key).w(CHECK_W).flex_none().h_full().flex().items_center().justify_center().cursor_pointer()
    .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); onClick(e, cx); })
    .child(div().w(13).h(13).rounded(4).flex().items_center().justify_center().border_1().border_color(on ? t.accent : t.muted).when(on, (e) => e.bg(t.accent)).text_size(9).text_color(t.accent_foreground).child(on ? "✓" : ""));
  const header = h_flex().h(HEAD_H).flex_none().bg(t.raised).border_b(1).border_color(t.border)
    .when(Boolean(opts.check), (e) => e.child(box(opts.check.all, (_e, cx) => opts.check.onAll(cx), `${id}-all`)))
    .child(div().w(NUM_W).flex_none().h_full().flex().items_center().justify_end().pr(8).text_color(t.dim).child("#"))
    .child(line(cols.map((i) => div().id(`${id}-h-${i}`).w(widths[i]).flex_none().h_full().flex().items_center().px(8)
      .font_semibold().text_color(t.muted)
      .when(Boolean(opts.onHead), (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => opts.onHead(i, cx)))
      .child(opts.head ? opts.head(i) : div().truncate().child(grid.header[i])))));
  const body = [];
  for (let r = rowRange.first; r < rowRange.end; r++) {
    const row = rows[r];
    const picked = grid.selected === r;
    const mark = opts.mark?.(r);
    const ground = picked ? t.selected : opts.rowColor?.(r) ?? (r % 2 ? t.surface : t.background);
    body.push(h_flex().id(`${id}-${r}`).absolute().left(0).right(0).top(r * ROW_H - grid.sy).h(ROW_H)
      .border_b(1).border_color(t.border).cursor_pointer()
      .bg(ground).hover((s) => s.bg(picked ? t.selected : opts.rowColor?.(r) ?? t.hover))
      .on_mouse_down("left", (e, cx) => opts.onCell?.(r, columnAt(e), e, cx))
      .on_mouse_down("right", (e, cx) => opts.onMenu?.(r, columnAt(e), e, cx))
      .when(Boolean(opts.check), (e) => e.child(box(opts.check.on(r), (ev, cx) => opts.check.onRow(r, ev, cx), `${id}-c-${r}`)))
      .child(div().w(NUM_W).flex_none().h_full().flex().items_center().justify_end().pr(8).text_color(mark?.color ?? t.dim).child(mark?.text ?? String(r + 1)))
      .child(line(cols.map((i) => {
        const special = opts.editor?.(r, i);
        if (special) return div().w(widths[i]).flex_none().h_full().child(special);
        const c = opts.cell?.(r, i) ?? {};
        const text = c.text !== undefined ? c.text : L.cellText(row[i]);
        return div().w(widths[i] ?? 100).flex_none().h_full().flex().items_center().px(8).when(Boolean(c.bg), (e) => e.bg(c.bg))
          .when(Boolean(c.edge), (e) => e.px(7).border_1().border_color(c.edge))
          .child(div().truncate().text_color(c.color ?? (text === null ? t.dim : t.foreground)).when(Boolean(c.strike), (e) => e.line_through()).child(text ?? "NULL"));
      }))));
  }
  // A scroll bar that always shows when the content does not fit. Drag the thumb, or click the track.
  const bar = (axis) => {
    const x = axis === "x";
    const track = x ? view.w : view.h;
    const th = L.thumbOf(x ? grid.sx : grid.sy, x ? content.w : content.h, track, track);
    const dragging = grid.bar?.axis === axis;
    const thumb = div().id(`${id}-thumb-${axis}`).absolute().rounded(4).bg(dragging ? t.muted : t.dim).hover((s) => s.bg(t.muted))
      .when(x, (e) => e.left(th.start).w(th.size).top(2).bottom(2))
      .when(!x, (e) => e.top(th.start).h(th.size).left(2).right(2))
      .on_mouse_down("left", (e, cx) => {
        grid.bar = { axis, at: x ? e.position.x / zoom : e.position.y / zoom, from: x ? grid.sx : grid.sy, scale: (x ? content.w - view.w : content.h - view.h) / Math.max(1, track - th.size) };
        cx.stop_propagation();
        cx.notify();
      });
    return div().id(`${id}-bar-${axis}`).absolute().bg(t.surface)
      .when(x, (e) => e.left(lead).right(0).bottom(0).h(BAR_W).border_t(1).border_color(t.border))
      .when(!x, (e) => e.right(0).top(HEAD_H).w(BAR_W).bottom(wide ? BAR_W : 0).border_l(1).border_color(t.border))
      .on_mouse_down("left", (e, cx) => {
        // A click beside the thumb moves one view.
        cx.stop_propagation();
        if (!e.local_position) return;
        const at = (x ? e.local_position.x : e.local_position.y) / zoom;
        const page = (x ? view.w : view.h) * (at < th.start ? -0.9 : 0.9);
        if (x) scrollTo(grid.sx + page, grid.sy, cx);
        else scrollTo(grid.sx, grid.sy + page, cx);
      })
      .child(thumb);
  };
  return div().id(`${id}-area`).flex_1().min_w(0).h_full().min_h(0).relative().overflow_hidden().font_family(mono()).text_size(11)
    .on_size_change((size, cx) => {
      const next = { w: size.width / zoom, h: size.height / zoom };
      if (grid.area && Math.abs(grid.area.w - next.w) < 0.5 && Math.abs(grid.area.h - next.h) < 0.5) return;
      grid.area = next;
      cx.notify();
    })
    .on_scroll_wheel((e, cx) => {
      let dx = e.delta?.x ?? 0;
      let dy = e.delta?.y ?? 0;
      if (e.modifiers?.shift && !dx) { dx = dy; dy = 0; }
      scrollTo(grid.sx - dx, grid.sy - dy, cx);
      cx.stop_propagation();
    })
    .on_window_mouse_move((e, cx) => {
      const b = grid.bar;
      if (!b) return;
      if (e.pressed_button !== "left") { grid.bar = null; cx.notify(); return; }
      const at = b.axis === "x" ? e.position.x / zoom : e.position.y / zoom;
      const to = b.from + (at - b.at) * b.scale;
      if (b.axis === "x") scrollTo(to, grid.sy, cx);
      else scrollTo(grid.sx, to, cx);
    })
    .on_window_mouse_up("left", (_e, cx) => { if (grid.bar) { grid.bar = null; cx.notify(); } })
    .child(v_flex().size_full().child(header).child(div().flex_1().min_h(0).relative().overflow_hidden().children(body)
      .when(!rows.length && Boolean(opts.note), (e) => e.child(div().p(14).text_size(12).text_color(t.dim).child(opts.note)))))
    .when(wide, (e) => e.child(bar("x")))
    .when(tall, (e) => e.child(bar("y")));
}
