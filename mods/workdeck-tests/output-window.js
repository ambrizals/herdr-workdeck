// "Whole output": every line of what a case, a run or a startup step printed, over the tab. Line numbers, the errors
// marked and listed to jump to, a search, "Only errors" and "Wrap lines". For a startup step, the lines it printed
// while the case ran are marked, when its lines have times; when they have none it says so and shows the end.
// What it shows is in view.whole (send-actions.js opens it); which lines are errors is in output-model.js.
import { div } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar } from "gpui-base";
import { button, mono, segments, tint } from "./ui.js";
import { clock, during, errorLines, rowsOf, shownLines } from "./output-model.js";

const ROW = 17;
const CHAR = 6.65; // the width of one character of the code font at 11px

const check = (view, t, id, words, on, flip) => view.tap(id, h_flex().id(id).flex_none().gap(7).items_center().cursor_pointer()
  .child(div().size(15).flex_none().flex().items_center().justify_center().rounded(4).border_1().border_color(on ? t.accent : t.dim).when(on, (x) => x.bg(t.accent))
    .when(on, (x) => x.child(div().text_size(9.5).font_semibold().text_color(t.accent_foreground).child("✓"))))
  .child(div().text_size(12).child(words)), flip);

/** The rows of the list for what is chosen now, kept until something they depend on changes. */
function rowsFor(w, text, cols, span) {
  const key = [w.source, text.lines.length, w.query, w.onlyErrors, w.wrap, cols, span?.from, span?.to].join("\n");
  if (w.cache?.key === key) return w.cache;
  const rows = [], firstRow = new Map();
  for (const l of shownLines(text.lines, { query: w.query, onlyErrors: w.onlyErrors })) {
    firstRow.set(l.n, rows.length);
    rowsOf(l.text, cols, w.wrap).forEach((piece, i) => rows.push({ n: i ? null : l.n, line: l.n, text: piece, error: Boolean(l.error), then: Boolean(span?.from) && l.n >= span.from && l.n <= span.to }));
  }
  return (w.cache = { key, rows, firstRow });
}

export function wholeWindow(view, t, size) {
  const w = view.whole;
  const width = Math.min(1040, size.width - 24), height = Math.min(640, size.height - 24);
  const src = w.sources.find((s) => s.key === w.source) ?? w.sources[0];
  const text = src.path ? view.outputText(src.path) : null;
  const rail = width >= 720;
  const cols = Math.floor((width - (rail ? 250 : 0) - 70) / CHAR);
  const errors = text?.lines ? errorLines(text.lines) : [];
  // A startup step: the lines it printed while the case ran, when that can be known.
  const span = src.step && w.span && text?.lines ? during(view.timesOf(src.path, text.lines.length), w.span.start, w.span.end) : null;
  const made = text?.lines ? rowsFor(w, text, cols, span) : { rows: [], firstRow: new Map() };
  const rows = made.rows;
  const jump = (n, cx) => { const i = made.firstRow.get(n); if (i !== undefined) view.wholeScroll.scroll_to_item(i, "center"); w.line = n; cx.notify(); };
  const at = errors.findIndex((e) => e.n === w.line);
  const step = (by, cx) => { if (errors.length) jump(errors[(Math.max(at, by > 0 ? -1 : 0) + by + errors.length) % errors.length].n, cx); };
  // The first time a source is shown: its first error, or for a step the lines from when the case ran, else the end.
  const place = `${w.source}\n${text?.lines?.length ?? -1}`;
  if (text?.lines && w.placed !== place) {
    w.placed = place;
    const to = span?.from ? span.from : src.step ? text.lines.length : errors[0]?.n ?? 1;
    w.line = span?.from || !src.step ? (errors.find((e) => e.n >= to)?.n ?? null) : null;
    view.later((cx) => { const i = made.firstRow.get(to); if (i !== undefined) view.wholeScroll.scroll_to_item(i, "center"); cx.notify(); });
  }
  const line = (r) => h_flex().w_full().h(ROW).gap(10).pl(6).pr(10).items_center()
    .when(r.error, (x) => x.bg(tint(t.ansi1, r.line === w.line ? "30" : "1a"))).when(!r.error && r.then, (x) => x.bg(tint(t.ansi4, "14")))
    .child(div().w(40).flex_none().text_right().font_family(mono()).text_size(10.5).text_color(t.dim).child(r.n ? String(r.n) : ""))
    .child(div().flex_1().min_w(0).whitespace_nowrap().overflow_hidden().font_family(mono()).text_size(11).text_color(r.error ? t.ansi1 : t.foreground).child(r.text || " "));
  const said = !src.path ? (src.why ?? "Nothing was kept for it.") : !text ? "Reading…" : text.error ? `It could not be read: ${text.error}` : !text.lines.length ? "It printed nothing." : !rows.length ? "No line has this." : null;
  const when = src.step && w.span ? (span?.known ? (span.from ? `The marked lines are from ${clock(w.span.start)}, when ${w.spanOf} ran.` : `It printed nothing while ${w.spanOf} ran (${clock(w.span.start)}). These are its last lines.`)
    : text?.lines ? "These lines have no time, so it cannot be said which are from that moment. The last ones are shown." : null) : null;
  const errorRow = (e, i) => view.tap(`whole-error-${i}`, h_flex().id(`whole-error-${i}`).flex_none().gap(8).px(9).py(6).items_start().rounded(7).cursor_pointer().when(e.n === w.line, (x) => x.bg(tint(t.foreground, "14"))).hover((s) => s.bg(t.hover))
    .child(div().w(30).flex_none().font_family(mono()).text_size(10.5).text_color(t.dim).child(String(e.n)))
    .child(v_flex().flex_1().min_w(0).child(div().whitespace_normal().text_size(12).when(e.n === w.line, (x) => x.font_medium()).child(e.words))
      .child(div().w_full().truncate().font_family(mono()).text_size(10).text_color(t.dim).child(e.text))), (cx) => jump(e.n, cx));
  // What the services printed while the case ran: read in the background, listed when there is an error among it.
  const beside = !src.step && w.span ? w.sources.filter((s) => s.step && s.path).flatMap((s) => {
    const tx = view.outputText(s.path);
    if (!tx?.lines) return [];
    const d = during(view.timesOf(s.path, tx.lines.length), w.span.start, w.span.end);
    return d.from ? errorLines(tx.lines).filter((e) => e.n >= d.from && e.n <= d.to).slice(0, 3).map((e) => ({ ...e, source: s })) : [];
  }) : [];

  const tools = h_flex().id("whole-tools").flex_none().gap(12).px(14).pb(10).items_center().flex_wrap()
    .when(w.sources.length > 1, (x) => x.child(segments(view, t, "whole-source", w.sources.map((s) => [s.key, s.label]), src.key, (k, cx) => view.pickSource(k, cx))))
    .child(view.fields.box(t, "whole-search", w.query, (v) => { w.query = v; }, { placeholder: "Search", width: Math.min(200, Math.max(120, width - 560)) }))
    .child(check(view, t, "whole-only-errors", "Only errors", w.onlyErrors, (cx) => { w.onlyErrors = !w.onlyErrors; cx.notify(); }))
    .child(check(view, t, "whole-wrap", "Wrap lines", w.wrap, (cx) => { w.wrap = !w.wrap; cx.notify(); }))
    .child(div().flex_1().min_w(0))
    .child(button(view, t, "whole-prev", "‹", (cx) => step(-1, cx), { height: 24, disabled: !errors.length, tooltip: "The error before" }))
    .child(div().flex_none().text_size(11.5).text_color(t.muted).child(errors.length ? `${at >= 0 ? at + 1 : "–"} of ${errors.length}` : "no errors"))
    .child(button(view, t, "whole-next", "›", (cx) => step(1, cx), { height: 24, disabled: !errors.length, tooltip: "The next error" }));

  const body = h_flex().flex_1().min_h(0)
    .child(v_flex().flex_1().min_w(0).h_full().min_h(0).bg(t.background)
      .when(Boolean(when), (x) => x.child(div().flex_none().px(14).py(6).whitespace_normal().text_size(11.5).text_color(t.muted).border_b(1).border_color(t.border).child(when)))
      .child(v_flex().flex_1().min_h(0).relative().py(4)
        .child(v_virtual_list("tests-whole", rows.length, rows.map(() => ROW), (i) => String(i), (range) => rows.slice(range.start, range.end).map(line)).size_full().track_scroll(view.wholeScroll))
        .child(Scrollbar.vertical("tests-whole").absolute().inset_0())
        .when(Boolean(said), (x) => x.child(div().absolute().top(10).left(14).right(14).whitespace_normal().text_size(12).text_color(t.dim).child(said)))))
    .when(rail, (x) => x.child(v_flex().id("whole-rail").w(250).flex_none().h_full().min_h(0).overflow_y_scroll().p(10).gap(4).border_l(1).border_color(t.border)
      .child(div().flex_none().px(2).pb(2).text_size(12).font_semibold().text_color(errors.length ? t.ansi1 : t.muted).child(errors.length ? `${errors.length} error${errors.length === 1 ? "" : "s"}` : "No error lines"))
      .children(errors.slice(0, 60).map(errorRow))
      .when(errors.length > 60, (y) => y.child(div().flex_none().px(9).text_size(11).text_color(t.dim).child(`and ${errors.length - 60} more: use ‹ and ›`)))
      .when(beside.length > 0, (y) => y
        .child(div().flex_none().mt(6).pt(8).px(2).border_t(1).border_color(t.border).text_size(11.5).text_color(t.dim).child(`While ${w.spanOf} ran`))
        .children(beside.map((e, i) => view.tap(`whole-beside-${i}`, h_flex().id(`whole-beside-${i}`).flex_none().gap(8).px(9).py(6).items_start().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover))
          .child(div().w(30).flex_none().font_family(mono()).text_size(10.5).text_color(t.dim).child(String(e.n)))
          .child(div().flex_1().min_w(0).whitespace_normal().text_size(12).child(`${e.source.label}: ${e.words}`)), (cx) => view.pickSource(e.source.key, cx, e.n)))))
      .child(div().flex_1().min_h(8))
      .child(div().flex_none().px(2).whitespace_normal().text_size(11.5).text_color(t.dim).child("Secrets are dots, here and in what an agent gets."))));

  const total = text?.lines ? `${text.lines.length} line${text.lines.length === 1 ? "" : "s"}${src.cut ? ", cut: it was over 900 kB" : ""}` : "";
  const foot = h_flex().id("whole-foot").flex_none().gap(8).px(14).py(9).items_center().flex_wrap().border_t(1).border_color(t.border)
    .child(div().flex_1().min_w(80).truncate().font_family(mono()).text_size(11).text_color(t.dim).tooltip(src.path ?? "").child([total, src.path ? src.path.split("/").slice(-2).join("/") : null].filter(Boolean).join("  ·  ")))
    .child(button(view, t, "whole-copy", "Copy all", (cx) => view.copyFile(src.path, cx), { height: 26, disabled: !text?.lines?.length, tooltip: "Copies every line of this output. Secrets are dots." }))
    .child(button(view, t, "whole-open", "Open file", (cx) => { const p = src.path; view.closeWhole(cx); view.openFile(p, cx); }, { height: 26, disabled: !src.path }))
    .when(Boolean(w.ask), (x) => x
      .child(button(view, t, "whole-explain", "Explain", (cx) => { const ask = w.ask; view.closeWhole(cx); ask("explain", cx); }, { height: 26 }))
      .child(button(view, t, "whole-fix", "Explain and fix", (cx) => { const ask = w.ask; view.closeWhole(cx); ask("fix", cx); }, { kind: "primary", height: 26 })));

  return div().id("tests-whole-shade").absolute().inset_0().flex().items_center().justify_center().bg("#00000070")
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_scroll_wheel((_e, cx) => cx.stop_propagation())
    .child(v_flex().id("tests-whole-window").w(width).h(height).min_h(0).rounded(12).border_1().border_color(t.input ?? t.border).bg(t.popover).overflow_hidden()
      .child(h_flex().flex_none().gap(10).px(14).pt(12).pb(10).items_center()
        .child(div().flex_none().text_size(14.5).font_semibold().child("Output"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(w.title))
        .child(button(view, t, "whole-close", "✕", (cx) => view.closeWhole(cx), { height: 24 })))
      .child(tools)
      .child(div().flex_none().h(1).bg(t.border))
      .child(body)
      .child(foot));
}
