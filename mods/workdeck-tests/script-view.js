// The script of the case, read only, beside the editor: Open, and whether it was confirmed to match the case.
import { div } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar } from "gpui-base";
import { settings } from "herdr";
import { button, mono, tint } from "./ui.js";
import { codeRows, findPart, tokenize } from "./code.js";

const SAYS = {
  matches: ["ansi2", "✓ Matches the case"],
  changed: ["ansi3", "! Needs an update"],
  unconfirmed: ["dim", "? Not confirmed yet"],
};

const ROW = 17;
const CHAR = 6.65; // the width of one character of the code font at 11px

/** The script's rows, with the part of the case marked and scrolled to. Returns { found, body }. */
function code(view, t, width, id, type, path, cx) {
  const cols = Math.floor((width - 26) / CHAR);
  const c = view.codeCache ??= {};
  if (c.text !== view.scriptText) Object.assign(c, { text: view.scriptText, lines: tokenize(view.scriptText ?? ""), rows: null });
  if (c.cols !== cols || !c.rows) Object.assign(c, { cols, rows: codeRows(c.lines, cols) });
  const part = findPart(c.lines, id, type), rows = c.rows;
  const start = part ? rows.findIndex((r) => r.line === part.start) : 0;
  const end = part ? rows.findLastIndex((r) => r.line === part.end) : 0;
  const key = `${path}\n${id}\n${start}\n${rows.length}`;
  view.codeShown = true;
  if (view.codeAt !== key) {
    view.codeAt = key;
    // The middle row of the pane: the middle of a part that fits, else far enough down that its first line is near the top.
    const half = Math.max(1, Math.floor(((view.size?.height ?? 700) / (settings().zoom || 1) - 110) / ROW / 2));
    const middle = part ? Math.min(Math.floor((start + end) / 2), start + half - 2) : 0;
    cx.timer.after(0, () => view.codeScroll.scroll_to_item(Math.max(0, middle), part ? "center" : "top"));
  }
  const color = { keyword: t.ansi5, string: t.ansi2, comment: t.dim, number: t.ansi3, punctuation: t.muted };
  const line = (r) => {
    const on = part && r.line >= part.start && r.line <= part.end;
    return h_flex().w_full().h(ROW).pl(8).border_l(2).border_color(on ? t.accent : "#00000000").when(on, (x) => x.bg(tint(t.accent, "1c")))
      .font_family(mono()).text_size(11).whitespace_nowrap().overflow_hidden()
      .children(r.pieces.map(([kind, text]) => div().flex_none().text_color(color[kind] ?? t.foreground).child(text)));
  };
  return {
    found: Boolean(part),
    body: v_flex().flex_1().min_h(0).relative().py(4)
      .child(v_virtual_list("tests-code", rows.length, rows.map(() => ROW), (i) => String(i), (range) => rows.slice(range.start, range.end).map(line)).size_full().track_scroll(view.codeScroll))
      .child(Scrollbar.vertical("tests-code").absolute().inset_0()),
  };
}

export function scriptView(view, t, width, cx) {
  const d = view.draft, c = view.saved();
  const s = c?.script ?? null;
  const path = d.type === "ui" ? s?.path ?? "" : c?.edit.script ?? d.script; // the file shown is the saved one
  const [color, words] = SAYS[c?.confirmation ?? "unconfirmed"];
  const dirty = view.dirty(), there = view.scriptState === "text";
  const why = !s && !there ? (d.type === "ui" ? "No Playwright test in tests/ui has this case's id in its title." : d.script ? "Save the case to see its script." : "This case has no script path yet.")
    : view.scriptState === "missing" ? "The script file is not there."
      : view.scriptState === "large" ? "The file is too large to show here. Open it." : null;
  const id = c?.id ?? d.id;
  const shown = there && !why ? code(view, t, width || view.editorWidth, id, d.type, path, cx) : null;
  return v_flex().w(width).h_full().flex_none().min_h(0).border_l(1).border_color(t.border).when(width === 0, (x) => x.w_full())
    .child(v_flex().flex_none().gap(8).p(12).border_b(1).border_color(t.border)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().px(6).py(1).rounded(4).text_size(10).font_semibold().bg(tint(t.ansi4, "26")).text_color(t.ansi4).child(d.type === "ui" ? "Playwright" : "k6"))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_family(mono()).tooltip(path || "No script").child(path.replace(/^tests\//, "") || "No script"))
        .when(there || view.scriptState === "large", (x) => x.child(button(view, t, "open-script", "Open", (cx) => view.openScript(path, cx), { kind: "link" }))))
      .when(Boolean(c), (x) => x.child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(12).text_color(t[color]).child(dirty ? "Save the case to confirm it" : words)))
        .when(Boolean(c) && c.confirmation !== "matches" && there, (y) => y.child(h_flex().child(button(view, t, "confirm", "The script is up to date", (cx) => view.confirm(cx), { disabled: dirty, tooltip: dirty ? "Save the case first" : "Say that the script checks what the case says" }))))))
    .when(Boolean(shown) && !shown.found && Boolean(id), (x) => x.child(div().flex_none().px(12).py(7).border_b(1).border_color(t.border).bg(tint(t.ansi3, "14")).text_size(11.5).whitespace_normal().text_color(t.ansi3)
      .child(d.type === "ui" ? `No test(...) with ${id} in its title was found in this file.` : `No "${id}": entry was found in cases({...}) of this file.`)))
    .child(why ? div().p(12).whitespace_normal().text_size(12).text_color(t.muted).child(why) : shown ? shown.body : div().flex_1());
}
