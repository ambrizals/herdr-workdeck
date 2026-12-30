// What opens for things that are not tables: the SQL of a view, a function or a trigger, and the values of an enum.
import { notify, settings, theme } from "herdr";
import { Editor, EditorState } from "gpui-base";
import * as L from "./logic.js";
import { definitionSql, enumCountsSql, enumValuesSql, parseDefinition, parseEnumCounts, parseEnumValues } from "./catalog.js";
import { addEnumValueSql, refreshSql, renameEnumValueSql, saveViewSql } from "./ddl.js";
import { messageOf, readSql } from "./connect.js";
import { changesBar } from "./rows-view.js";
import { button, div, h_flex, inputBox, mono, notice, plural, tint, v_flex } from "./ui.js";
import { outcomeLine } from "./outcome.js";

const isView = (o) => o?.kind === "view" || o?.kind === "matview";

export class ObjectView {
  constructor(app) {
    this.app = app;
    this.s = null;
    this.kept = new Map(); // views and enums with changes that are not saved, while something else is open
    const t = theme();
    const make = (readonly) => EditorState.new({
      language: "sql", value: "", readonly, font_family: settings().font_family ?? undefined, line_numbers: true, folding: false, tab_size: 2,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, number: t.ansi3, function: t.ansi4, operator: t.muted, punctuation: t.muted, type: t.ansi6, constant: t.ansi3, boolean: t.ansi3 },
    });
    this.editor = make(false);
    this.reader = make(true);
    this.editor.on("change", (_e, cx) => { if (this.s && isView(this.s.o) && !this.setting) { this.s.text = this.editor.value(); cx.notify(); } });
    this.editor.on("focus", (_e, cx) => { app.typing.view = true; cx.notify(); });
    this.editor.on("blur", (_e, cx) => { app.typing.view = false; cx.notify(); });
  }

  open(cx) {
    const { db, table: o } = this.app.sel;
    const conn = this.app.here();
    const key = `${conn.id}/${db}/${o.kind}/${o.schema}/${o.name}/${o.args ?? ""}/${o.table ?? ""}`;
    if (this.s?.key !== key) {
      if (this.s && this.dirty()) this.kept.set(this.s.key, this.s);
      this.s = this.kept.get(key) ?? { key, conn, db, o, def: null, text: null, values: null, added: [], renamed: {}, load: 0 };
      this.kept.delete(key);
      this.fill();
    }
    Object.assign(this.s, { conn, o, tried: null });
    this.load(cx);
  }

  fill() {
    const s = this.s;
    this.setting = true;
    this.editor.set_value(s.text ?? s.def?.body ?? "");
    this.reader.set_value(s.def?.sql ?? "");
    this.setting = false;
  }

  load(cx) {
    const s = this.s;
    const { conn, db, o } = s;
    const load = ++s.load;
    s.loading = true;
    s.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const [def, values] = await Promise.all([
          readSql(conn, db, definitionSql(conn.engine, db, o)),
          o.kind === "type" && o.tag === "enum" ? readSql(conn, db, enumValuesSql(o)) : null,
        ]);
        if (load !== s.load) return;
        const dirty = this.dirty(s);
        s.def = parseDefinition(conn.engine, def, o);
        if (!dirty) s.text = null;
        if (values !== null) s.values = parseEnumValues(values);
        if (this.s === s) this.fill();
        if (s.values?.usedBy.length) this.countValues(s, load, cx);
      } catch (e) { if (load === s.load) s.error = messageOf(e); }
      if (load === s.load) s.loading = false;
      cx.notify();
    });
  }

  countValues(s, load, cx) {
    // It reads every table that uses the type, so not for large ones.
    const big = s.values.usedBy.some((u) => (this.app.find(s.conn, s.db, { name: u.table, schema: u.schema })?.estRows ?? 0) > 1_000_000);
    const sql = enumCountsSql(s.values.usedBy);
    if (big || !sql) return;
    cx.spawn(async (cx) => {
      try { const out = await readSql(s.conn, s.db, sql); if (load === s.load) { s.counts = parseEnumCounts(out); cx.notify(); } } catch { /* the counts are a convenience */ }
    });
  }

  /** The tables the open view reads. */
  reads() { return this.s?.def?.reads ?? []; }

  dirty(s = this.s) {
    if (!s) return false;
    if (isView(s.o)) return s.text !== null && s.def !== null && s.text.trim() !== (s.def.body ?? "").trim();
    return s.added.some((x) => x.trim()) || Object.keys(s.renamed).length > 0;
  }

  key(e, cx) {
    if (e.key !== "escape" || !this.edit) return false;
    this.edit = null;
    this.app.handle.focus();
    cx.notify();
    return true;
  }

  // ---------------------------------------------------------------- actions

  copyCreate(conn, db, o, cx) {
    if (!o) return;
    cx.spawn(async (cx) => {
      try { this.app.copy(parseDefinition(conn.engine, await readSql(conn, db, definitionSql(conn.engine, db, o)), o).sql, cx); } catch (e) { notify({ title: "Could not read the definition", body: messageOf(e), level: "error" }); }
      cx.notify();
    });
  }

  refreshNow(conn, db, o, cx) {
    const out = refreshSql(o);
    this.app.guard.run({
      conn, db, scripts: [out.sql], action: { type: "other", table: o }, review: { title: `Refresh ${o.name}?`, confirm: "Refresh", ...out },
      done: (_x, cx) => { notify({ title: `${o.name} is up to date`, level: "success", timeout: 2500 }); if (this.app.sel?.table?.name === o.name) this.app.reload(cx); },
    }, cx);
  }

  discard(cx) { Object.assign(this.s, { text: null, added: [], renamed: {}, error: null }); this.fill(); cx.notify(); }
  save(cx) { this.start(cx, false); }
  review(cx) { this.start(cx, true); }

  start(cx, always, replace = false) {
    this.commit(cx);
    const s = this.s;
    if (!this.dirty() || s.saving) return;
    const { conn, db, o } = s;
    let outs;
    try {
      if (isView(o)) outs = [saveViewSql(conn.engine, o, s.text.trim().replace(/;\s*$/, ""), { definition: s.def.sql, replace })];
      else {
        outs = [...Object.entries(s.renamed).map(([from, to]) => renameEnumValueSql(o, from, to)), ...s.added.filter((x) => x.trim()).map((x) => addEnumValueSql(o, x.trim()))];
      }
    } catch (e) { s.error = messageOf(e); cx.notify(); return; }
    this.app.guard.run({
      conn, db, scripts: outs.map((x) => x.sql), action: { type: "columns", table: o },
      review: { title: isView(o) ? `Save ${o.name}?` : `Save ${plural(outs.length, "change")} to ${o.name}?`, confirm: isView(o) ? "Save view" : "Save", always, lines: outs.flatMap((x) => x.lines), warnings: outs.flatMap((x) => x.warnings), atomic: outs.length === 1 && outs[0].atomic },
      started: () => { s.saving = true; s.error = null; },
      done: (_x, cx) => {
        Object.assign(s, { saving: false, text: null, added: [], renamed: {} });
        notify({ title: `${o.name} is saved`, level: "success", timeout: 2500 });
        this.app.changed(conn, db, cx);
        if (this.s === s) this.app.reload(cx);
      },
      failed: (out, cx) => {
        s.saving = false;
        // Postgres can add columns to a view but not rename or remove one: then the view has to be made again.
        if (o.kind === "view" && !replace && /cannot (drop columns from|change (name|data type) of) view/i.test(out.text)) { this.start(cx, true, true); return; }
        s.error = outcomeLine(out);
        if (out.done && !isView(o)) { const error = s.error; Object.assign(s, { added: [], renamed: {} }); this.load(cx); s.error = error; }
      },
    }, cx);
  }

  /** Runs the SELECT of a view as it stands, read-only, without saving it. */
  tryIt(cx) {
    const s = this.s;
    const text = (s.text ?? s.def?.body ?? "").trim().replace(/;\s*$/, "");
    s.tried = { busy: true };
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = L.parseOutput(s.conn.engine, await readSql(s.conn, s.db, `SELECT * FROM (${text}\n) AS tried LIMIT 50`));
        s.tried = { text: r.rows.length ? `It works. ${r.rows.length === 50 ? "The first 50 rows" : plural(r.rows.length, "row")}, with ${r.header.join(", ")}.` : "It works. It gives no rows now.", ok: true };
      } catch (e) { s.tried = { text: messageOf(e), ok: false }; }
      cx.notify();
    });
  }

  // ---------------------------------------------------------------- the values of an enum

  startEdit(edit, value, cx) {
    const go = (cx) => {
      this.commit(cx);
      if (edit.at === this.s.added.length) this.s.added.push("");
      this.edit = edit;
      this.app.fieldInput("enum-value", value, { submit: (_v, cx) => { this.commit(cx); this.app.handle.focus(); }, blur: (cx) => this.commit(cx) }).focus();
      cx.notify();
    };
    if (this.app.guard.editing(this.s.conn)) go(cx); else this.app.guard.turnOn(this.s.conn, this.s.db, cx, go);
  }

  commit(cx) {
    const e = this.edit;
    if (!e) return;
    this.edit = null;
    const v = this.app.fields["enum-value"].state.value().trim();
    if (e.from !== undefined) { if (v && v !== e.from) this.s.renamed[e.from] = v; else delete this.s.renamed[e.from]; } else if (v) this.s.added[e.at] = v;
    else this.s.added.splice(e.at, 1);
    cx.notify();
  }

  valuesView(t) {
    const s = this.s;
    const field = () => inputBox(t, "enum-value", this.app.fields["enum-value"].state, { focused: true, code: true, height: 22 });
    const row = (key, mark, body, note, tone, press) => h_flex().id(key).h(28).flex_none().px(10).gap(10).items_center().border_b(1).border_color(t.border).font_family(mono()).text_size(11.5)
      .when(Boolean(tone), (e) => e.bg(tint(tone, "1e")).text_color(tone))
      .when(Boolean(press), (e) => e.cursor_pointer().hover((h) => h.bg(t.hover)).on_click((_e, cx) => press(cx)))
      .child(div().w(10).flex_none().text_color(tone ?? t.dim).child(mark)).child(h_flex().flex_1().min_w(0).child(body)).child(div().flex_none().text_size(11).text_color(t.dim).child(note));
    const used = s.values?.usedBy ?? [];
    return v_flex().id("dbx-values").flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(10)
      .child(div().text_size(11.5).text_color(t.muted).child(used.length ? `Used by ${used.map((u) => `${u.table}.${u.column}`).join(", ")}` : s.values ? "No column uses it" : "Loading…"))
      .when(Boolean(s.values), (e) => e.child(v_flex().flex_none().max_w(620).rounded(8).border_1().border_color(t.border).overflow_hidden()
        .children(s.values.values.map((v, i) => {
          const to = s.renamed[v];
          const editing = this.edit?.from === v;
          return row(`dbx-ev-${i}`, "·", editing ? field() : div().truncate().child(to ?? v), to ? `was ${v}` : s.counts ? plural(s.counts[v] ?? 0, "row") : "", to ? t.ansi3 : null, editing ? null : (cx) => this.startEdit({ from: v }, to ?? v, cx));
        }))
        .children(s.added.map((v, i) => { const editing = this.edit?.at === i; return row(`dbx-ea-${i}`, "+", editing ? field() : div().truncate().child(v), "new", t.ansi2, editing ? null : (cx) => this.startEdit({ at: i }, v, cx)); }))))
      .child(h_flex().child(button(t, "dbx-add-value", "+ Add value", (cx) => this.startEdit({ at: s.added.length }, "", cx), { kind: "link" })))
      .child(div().text_size(11.5).text_color(t.dim).child("Click a value to rename it. Postgres can add and rename values, but it can't remove one."));
  }

  definitionView(t) {
    const s = this.s;
    const view = isView(s.o);
    const reads = this.reads().map((r) => this.app.find(s.conn, s.db, r)).filter(Boolean);
    const note = s.o.kind === "view" ? `A view stores no rows. To change data, open ${reads.length ? reads.map((r) => r.name).join(" or ") : "the tables it reads"}.`
      : s.o.kind === "matview" ? "A saved copy of this SELECT. It changes when you refresh it."
        : s.o.kind === "foreign" ? `Its rows are in another database${s.o.detail ? `, on ${s.o.detail}` : ""}.` : "";
    const height = Math.max(160, Math.min(460, (view ? s.text ?? s.def?.body ?? "" : s.def?.sql ?? "").split("\n").length * 21 + 34));
    return v_flex().id("dbx-definition").flex_1().min_h(0).overflow_y_scrollbar().p(12).gap(10)
      .when(Boolean(note), (e) => e.child(notice(t, note, t.muted)))
      .child(div().h(height).flex_none().rounded(8).border_1().border_color(view && this.app.typing.view ? t.accent : t.border).overflow_hidden().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(s.def ? Editor.new(view ? this.editor : this.reader).size_full() : div().p(12).text_size(12).text_color(t.dim).child(s.loading ? "Loading…" : "")))
      .when(Boolean(s.tried), (e) => e.child(notice(t, s.tried.busy ? "Trying it…" : s.tried.text, s.tried.busy ? t.muted : s.tried.ok ? t.ansi2 : t.ansi1)));
  }

  render(t, tab) {
    const s = this.s;
    if (!s) return div();
    const { o } = s;
    const view = isView(o);
    const dirty = this.dirty();
    const reads = view ? this.reads().map((r) => this.app.find(s.conn, s.db, r)).filter(Boolean).slice(0, 3) : [];
    const opens = reads.map((r, i) => button(t, `dbx-open-${i}`, `Open ${r.name}`, (cx) => this.app.openTable({ connId: s.conn.id, db: s.db, table: r }, cx, { tab: "data" })));
    const editInSql = !view && !["type", "sequence", "extension", "foreign", "index"].includes(o.kind);
    return v_flex().flex_1().min_h(0).min_w(0)
      .when(Boolean(s.error), (e) => e.child(this.app.errorBar(s.error, t)))
      .child(tab === "values" ? this.valuesView(t) : this.definitionView(t))
      .when(tab === "values" && dirty, (e) => e.child(changesBar(t, this, { title: "Not saved", n: { all: 1, edited: Object.keys(s.renamed).length, added: s.added.length, deleted: 0 }, busy: s.saving })))
      .when(tab !== "values", (e) => e.child(h_flex().h(42).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border)
        .children(opens).child(div().flex_1())
        .child(button(t, "dbx-copy-def", "Copy", (cx) => this.app.copy(view ? s.text ?? s.def?.sql : s.def?.sql, cx), { disabled: !s.def }))
        .when(editInSql, (x) => x.child(button(t, "dbx-edit-def", "Edit in SQL tab", (cx) => this.app.openSql(s.conn, s.db, s.def.sql, cx), { disabled: !s.def })))
        .when(view, (x) => x
          .child(button(t, "dbx-try", "Try it", (cx) => this.tryIt(cx), { disabled: !s.def }))
          .when(dirty, (y) => y.child(button(t, "dbx-view-discard", "Discard", (cx) => this.discard(cx))))
          .child(button(t, "dbx-view-save", s.saving ? "Saving…" : "Save view", (cx) => this.save(cx), { kind: "primary", disabled: !dirty || s.saving })))));
  }
}
