// The panel at the right of the grid with one row: each column in its own field.
import { div, h_flex, inputBox, mono, tag, tint, button, v_flex } from "./ui.js";
import { NOW } from "./edit.js";
import { choicesOf, isFixed } from "./rows-view.js";

const WIDTH = 330;

export class RowPanel {
  constructor(app, rows) {
    this.app = app;
    this.rows = rows;
    this.open = false;
  }

  toggle(cx) {
    if (!this.open && !this.rows.at()) { if (!this.rows.lines().length) return; this.rows.move(0, 0); }
    this.open = !this.open;
    this.sync();
    if (!this.open) this.app.handle.focus();
    cx.notify();
  }

  /** Puts the values of the row with the cursor in the fields. A field being typed in keeps its text. */
  sync() {
    const at = this.open && this.rows.at();
    if (!at) return;
    const b = this.rows.b;
    b.columns.forEach((c, i) => {
      const { value, mark } = this.rows.cell(at.line, i);
      const text = typeof value === "string" ? value + (mark?.cut ? "…" : "") : "";
      const name = `panel-${i}`;
      const old = this.app.fields[name];
      const change = (v, cx) => {
        const now = this.rows.at();
        if (!now || this.rows.b !== b) return;
        this.rows.set(now.line, i, this.rows.typed(c, v), { same: `${this.rows.idOf(now.line)}/${i}` });
        cx.notify();
      };
      const keep = old && (old.state.value() === text || (this.app.typing[name] && this.row === at.line));
      this.app.fieldInput(name, keep ? undefined : text, { change, submit: (_v, cx) => { this.app.handle.focus(); cx.notify(); } });
    });
    this.row = at.line;
  }

  leave() { this.row = null; }

  field(t, line, c, i, gone) {
    const r = this.rows;
    const { value, state, mark } = r.cell(line, i);
    const link = r.linkOf(i);
    const list = choicesOf(c);
    const locked = Boolean(r.why()) || !this.app.guard.editing(r.b.conn) || isFixed(c) || gone || mark?.blob || mark?.cut;
    const color = state === "edit" ? t.ansi3 : null;
    const small = (id, label, run) => div().id(id).flex_none().px(5).h(18).flex().items_center().rounded(4).text_size(10).bg(tint(t.foreground, "14")).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); run(e, cx); }).child(label);
    const put = (v) => (_e, cx) => { r.set(line, i, v); this.sync(); cx.notify(); };
    const name = `panel-${i}`;
    const tail = h_flex().flex_none().gap(4)
      .when(mark?.cut, (e) => e.child(small(`dbx-pf-${i}`, "Edit all of it", (_e, cx) => { r.move(r.at().r, Math.max(0, r.b.shown.indexOf(i))); r.beginEdit(cx); })))
      .when(!locked && Boolean(list), (e) => e.child(small(`dbx-pc-${i}`, "▾", (ev, cx) => r.pick(line, i, ev, cx))))
      .when(!locked && /timestamp|datetime/i.test(c.type), (e) => e.child(small(`dbx-pn-${i}`, "Now", put(NOW))))
      .when(!locked && c.nullable && value !== null, (e) => e.child(small(`dbx-pz-${i}`, "Set NULL", put(null))));
    const saved = state === "edit" ? line.row[i] : null;
    // While it is NULL or a default, the field says so under its (empty) text.
    const empty = typeof value !== "string";
    const box = locked || (empty && !this.app.typing[name])
      ? h_flex().id(`dbx-pv-${i}`).h(28).px(8).gap(6).items_center().rounded(6).border_1().border_color(color ?? t.border).bg(locked ? t.surface : t.background).font_family(mono()).text_size(11.5)
        .text_color(empty ? t.dim : locked ? t.muted : t.foreground).cursor_pointer().tooltip(locked ? "Click to copy" : "")
        .on_click((_e, cx) => { if (locked) this.app.copy(r.show(value, c), cx); else if (list) r.pick(line, i, _e, cx); else this.app.fields[name].state.focus(); cx.notify(); })
        .child(div().flex_1().min_w(0).truncate().child(r.show(value, c) + (mark?.cut ? "…" : ""))).child(tail)
      : inputBox(t, name, this.app.fields[name].state, { focused: this.app.typing[name], color, code: true, tail });
    return v_flex().gap(4).flex_none()
      .child(h_flex().gap(6).items_center().text_size(11.5).child(div().min_w(0).truncate().child(c.name))
        .child(div().flex_1().min_w(0).truncate().text_size(10).font_family(mono()).text_color(t.dim).child(c.type))
        .when(c.key === "PRI", (e) => e.child(tag("primary key", t.muted)))
        .when(state === "edit", (e) => e.child(tag(`was ${saved === null ? "NULL" : saved === "" ? "empty" : String(saved).slice(0, 22)}`, t.ansi3)))
        .when(Boolean(link), (e) => e.child(div().id(`dbx-pl-${i}`).cursor_pointer().tooltip("Open this row").on_click((_e, cx) => r.openLinked(line, i, cx)).child(tag(`→ ${link.toTable}`, t.ansi4)))))
      .child(h_flex().child(box.flex_1()));
  }

  render(t) {
    const r = this.rows;
    const at = r.at();
    const b = r.b;
    const frame = v_flex().id("dbx-row-panel").w(Math.min(WIDTH, Math.max(200, (this.app?.size?.width ?? 1200) / (this.app?.zoom() ?? 1) - 300))).flex_none().h_full().min_h(0).border_l(1).border_color(t.border).bg(t.surface)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation());
    if (!at) return frame.items_center().justify_center().text_size(12).text_color(t.dim).child("Click a row to see it here.");
    const id = r.idOf(at.line);
    const gone = Boolean(at.line.row && b.pending.deletes[id]);
    const changed = Boolean(at.line.ins || gone || b.pending.updates[id]);
    const step = (key, label, to, tip) => div().id(`dbx-panel-${key}`).w(22).h(22).flex_none().flex().items_center().justify_center().rounded(5).text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(tip).on_click((_e, cx) => { to(cx); cx.notify(); }).child(label);
    return frame
      .child(h_flex().h(32).flex_none().px(10).gap(4).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(gone ? t.ansi1 : t.muted).child(at.line.ins ? "New row" : `${gone ? "Deleted: row" : "Row"} ${at.line.i + 1}${typeof b.total === "number" ? ` of ${b.total}` : ""}`))
        .child(step("up", "↑", () => r.move(at.r - 1, at.c), "Row above"))
        .child(step("down", "↓", () => r.move(at.r + 1, at.c), "Row below"))
        .child(step("close", "✕", (cx) => this.toggle(cx), "Close (Esc)")))
      .child(v_flex().id("dbx-panel-body").flex_1().min_h(0).overflow_y_scrollbar().px(10).py(10).gap(10)
        .children(b.columns.map((c, i) => this.field(t, at.line, c, i, gone))))
      .when(!r.why(), (e) => e.child(h_flex().h(40).flex_none().px(8).gap(4).items_center().border_t(1).border_color(t.border)
        .child(button(t, "dbx-panel-dup", "Duplicate", (cx) => r.duplicate(cx), { kind: "quiet" }))
        .child(button(t, "dbx-panel-del", gone ? "Keep row" : "Delete row", (cx) => { b.checked = new Set(); r.deleteRows(cx); }, { kind: "quiet" }))
        .child(div().flex_1())
        .when(changed, (x) => x.child(button(t, "dbx-panel-undo", "Undo", (cx) => { r.revertRow(id); this.sync(); cx.notify(); }, { tooltip: "Take back the changes to this row" })))));
  }
}
