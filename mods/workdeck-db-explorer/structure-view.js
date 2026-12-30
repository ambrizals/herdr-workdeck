// The Structure view: the columns, indexes and links of a table, and changing them. Also a new table,
// renaming and duplicating. Every change shows as SQL first (guard.js) before anything runs.
import { notify, pickFiles, readTextFile } from "herdr";
import { Input } from "gpui-base";
import * as L from "./logic.js";
import { COLUMN_TYPES, columnChangesSql, createTableSql, duplicateSql, parseSource, renameSql, sourceSql } from "./ddl.js";
import { importScripts } from "./transfer.js";
import { guessInParts, readCsv } from "./csv-parts.js";
import { messageOf, readSql } from "./connect.js";
import { changesBar, isAuto } from "./rows-view.js";
import { button, checkbox, dialog, div, field, h_flex, inputBox, mono, notice, plural, sqlLines, tag, tint, v_flex } from "./ui.js";
import { outcomeLine } from "./outcome.js";

const LINE = 28;
const ON_DELETE = ["NO ACTION", "RESTRICT", "CASCADE", "SET NULL"];
let count = 0;
const newId = () => `c${++count}`;

const draftOf = (columns) => ({ cols: columns.map((c) => ({ ...c, id: newId(), was: c.name })), addIndexes: [], dropIndexes: [], addLinks: [], dropLinks: [] });

/** Foreign keys come as one row for each column; here one for each link. */
export function linksOf(fks) {
  const out = [];
  for (const f of fks) {
    const last = out.at(-1);
    if (last && f.name && last.name === f.name) { last.columns.push(f.fromColumn); last.toColumns.push(f.toColumn); } else out.push({ ...f, columns: [f.fromColumn], toColumns: [f.toColumn] });
  }
  return out;
}

export class Structure {
  constructor(app) {
    this.app = app;
    this.s = null; // the open table's structure
    this.kept = new Map(); // structures with changes, while another table is open
    this.making = null; // the new table being put together
    this.edit = null; // { col, part } the field being typed in
  }

  // ---------------------------------------------------------------- loading

  open(cx) {
    const { db, table } = this.app.sel;
    const conn = this.app.here();
    const key = this.app.rows.keyOf(conn, db, table);
    if (this.s?.key !== key) {
      if (this.s && this.changes(this.s).all) this.kept.set(this.s.key, this.s);
      this.s = this.kept.get(key) ?? { key, conn, db, table, columns: [], indexes: [], fks: [], loading: true, error: null, draft: null, load: 0 };
      this.kept.delete(key);
      this.edit = null;
    }
    Object.assign(this.s, { conn, table });
    this.load(cx);
  }

  load(cx) {
    const s = this.s;
    const { conn, db, table } = s;
    const load = ++s.load;
    s.loading = true;
    s.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const views = ["view", "foreign", "virtual"].includes(table.kind);
        const [cols, idx, fks, source] = await Promise.all([
          readSql(conn, db, L.columnsSql(conn.engine, db, table)),
          views ? null : readSql(conn, db, L.indexesSql(conn.engine, db, table)),
          views || table.kind === "matview" ? null : readSql(conn, db, L.foreignKeysSql(conn.engine, db, table)),
          conn.engine === "sqlite" && table.kind === "table" ? readSql(conn, db, sourceSql(table)) : null,
        ]);
        if (load !== s.load) return;
        const dirty = s.draft && this.changes(s).all > 0;
        s.columns = L.parseColumns(conn.engine, cols);
        s.indexes = idx === null ? [] : L.parseIndexes(conn.engine, idx);
        s.fks = fks === null ? [] : L.parseForeignKeys(conn.engine, fks);
        s.source = source === null ? undefined : parseSource(source, table.name);
        if (!dirty) s.draft = draftOf(s.columns);
        if (this.s === s) this.app.rows.ready(s.columns, s.indexes, cx);
      } catch (e) {
        if (load !== s.load) return;
        s.error = messageOf(e);
        if (this.app.rows.b) this.app.rows.b.loading = false;
      }
      s.loading = false;
      cx.notify();
    });
  }

  // ---------------------------------------------------------------- the draft

  different(c, s = this.s) {
    if (!c.was) return true;
    const old = s.columns.find((x) => x.name === c.was);
    return !old || ["name", "type", "nullable", "default", "key", "comment"].some((k) => (old[k] ?? null) !== (c[k] ?? null));
  }

  changes(s = this.s) {
    const d = s?.draft;
    if (!d) return { edited: 0, added: 0, deleted: 0, all: 0 };
    const edited = d.cols.filter((c) => c.was && !c.dropped && this.different(c, s)).length;
    const added = d.cols.filter((c) => !c.was).length + d.addIndexes.length + d.addLinks.length;
    const deleted = d.cols.filter((c) => c.dropped).length + d.dropIndexes.length + d.dropLinks.length;
    return { edited, added, deleted, all: edited + added + deleted };
  }

  why() {
    const { conn, db, table } = this.s;
    if (table.kind !== "table") return { view: "The columns of a view come from its SQL. Change them in Definition.", matview: "The columns of a materialized view come from its SQL. Change them in Definition.", foreign: "The columns of a foreign table are set in its definition.", virtual: "The columns of a virtual table are set when it is made." }[table.kind];
    if (this.app.guard.isProtected(conn, db, table)) return "You protected this table. Its information page can change that.";
    if (table.partitions) return "A table with partitions can be changed in the SQL tab.";
    return "";
  }

  allow(cx, then) {
    if (this.making && this.app.tab === "new") { then(cx); return; }
    const why = this.why();
    if (why) { notify({ title: "These columns can't be changed here", body: why, level: "info" }); return; }
    if (this.app.guard.editing(this.s.conn)) then(cx); else this.app.guard.turnOn(this.s.conn, this.s.db, cx, then);
  }

  discard(cx) { this.s.draft = draftOf(this.s.columns); this.edit = null; cx.notify(); }

  key(e, cx) {
    if (e.key === "escape" && this.edit) { this.edit = null; this.app.handle.focus(); cx.notify(); return true; }
    if (e.key === "tab" && this.edit) {
      const { col, part, list } = this.edit;
      this.commit(cx);
      const parts = ["name", "type", "default"];
      const at = parts.indexOf(part) + 1;
      if (at < parts.length) this.startEdit(col, parts[at], list, cx);
      return true;
    }
    return false;
  }

  startEdit(col, part, list, cx) {
    this.allow(cx, (cx) => {
      this.commit(cx);
      this.edit = { col, part, list };
      const state = this.app.fieldInput("struct-cell", col[part] ?? "", { submit: (_v, cx) => { this.commit(cx); this.app.handle.focus(); }, blur: (cx) => this.commit(cx) });
      state.focus();
      cx.notify();
    });
  }

  commit(cx) {
    const e = this.edit;
    if (!e) return;
    this.edit = null;
    const text = this.app.fields["struct-cell"].state.value().trim();
    if (e.part === "default" || e.part === "comment") e.col[e.part] = text === "" ? (e.part === "comment" ? "" : null) : text;
    else if (text) e.col[e.part] = text;
    cx.notify();
  }

  addColumn(list, cx) {
    this.allow(cx, (cx) => {
      const names = new Set(list.map((c) => c.name));
      let name = "new_column";
      for (let i = 2; names.has(name); i++) name = `new_column_${i}`;
      const col = { id: newId(), name, type: this.engine() === "sqlite" ? "TEXT" : this.engine() === "mysql" ? "varchar(255)" : "text", nullable: true, default: null, key: "", extra: "", comment: "" };
      list.push(col);
      this.startEdit(col, "name", list, cx);
    });
  }

  engine() { return this.app.here()?.engine ?? this.s?.conn.engine; }

  typeMenu(event, col, list, cx) {
    this.allow(cx, (cx) => this.app.openMenu(event, [
      ...COLUMN_TYPES[this.engine()].map((type) => ({ label: type, checked: type === col.type, run: (cx) => { col.type = type; cx.notify(); } })),
      null, { label: "Another type…", run: (cx) => this.startEdit(col, "type", list, cx) },
    ], cx, { width: 180 }));
  }

  drop(col, list, cx) {
    this.allow(cx, (cx) => {
      if (col.was) col.dropped = true; else list.splice(list.indexOf(col), 1);
      cx.notify();
    });
  }

  undoColumn(col, list, cx) {
    if (!col.was) list.splice(list.indexOf(col), 1);
    else Object.assign(col, this.s.columns.find((c) => c.name === col.was), { dropped: false });
    cx.notify();
  }

  // ---------------------------------------------------------------- saving

  script() {
    const { conn, table, columns, draft, indexes, source } = this.s;
    return columnChangesSql(conn.engine, table, columns, draft.cols.filter((c) => !c.dropped), {
      indexes: { add: draft.addIndexes, drop: draft.dropIndexes }, foreignKeys: { add: draft.addLinks, drop: draft.dropLinks },
      rows: this.rowCount(table), existingIndexes: indexes, primaryKeyName: indexes.find((x) => x.primary)?.name, source,
    });
  }

  /** How many rows the table has, for the warnings. A count of matches says nothing about that. */
  rowCount(table) {
    const b = this.app.rows.b;
    return b && !b.search && !b.filters.length && typeof b.total === "number" ? b.total : table.estRows ?? undefined;
  }

  save(cx) { this.start(cx, false); }
  review(cx) { this.start(cx, true); }

  start(cx, always) {
    this.commit(cx);
    const s = this.s;
    const n = this.changes().all;
    if (!n || s.saving) return;
    let out;
    try { out = this.script(); s.error = null; } catch (e) { s.error = messageOf(e); cx.notify(); return; }
    const dropped = s.draft.cols.filter((c) => c.dropped).length;
    this.app.guard.run({
      conn: s.conn, db: s.db, scripts: [out.sql], action: { type: "columns", table: s.table },
      review: { title: `Save ${plural(n, "change")} to the columns of ${s.table.name}?`, confirm: dropped ? `Save and drop ${dropped === 1 ? "column" : `${dropped} columns`}` : "Save", danger: dropped > 0, always, ...out },
      started: () => { s.saving = true; },
      done: (_o, cx) => {
        s.saving = false;
        s.draft = draftOf([]);
        notify({ title: `${s.table.name} is changed`, level: "success", timeout: 2500 });
        this.app.changed(s.conn, s.db, cx);
        s.draft = null;
        if (this.s === s) this.load(cx);
      },
      failed: (o, cx) => {
        s.saving = false;
        s.error = outcomeLine(o);
        // What a half-done change left behind is read again, so the next save starts from what is there.
        if (o.state === "partly") { s.draft = null; const error = s.error; this.load(cx); s.error = error; }
      },
    }, cx);
  }

  // ---------------------------------------------------------------- indexes and links

  askIndex(cx) {
    this.allow(cx, (cx) => {
      const s = this.s;
      const picked = [];
      let unique = false;
      const name = this.app.fieldInput("index-name", "", { placeholder: "a name is made when this is empty" });
      const add = (cx) => {
        if (!picked.length) return;
        s.draft.addIndexes.push({ name: name.value().trim() || `${s.table.name}_${picked.join("_")}_${unique ? "key" : "idx"}`.slice(0, 60), columns: [...picked], unique });
        this.app.closeDialog(cx);
      };
      this.app.openDialog({ id: "dbx-index", enter: add, primary: add, render: (t, size) => dialog(t, "dbx-index", size, { width: 420 }, [v_flex().p(16).gap(12)
        .child(div().text_size(14).font_semibold().child("Add an index"))
        .child(field(t, "Name", "optional", h_flex().child(inputBox(t, "index-name", name, { focused: this.app.typing["index-name"], code: true }))))
        .child(field(t, "Columns, in this order", picked.join(", "), h_flex().flex_wrap().gap(6).children(s.draft.cols.filter((c) => !c.dropped).map((c) => {
          const at = picked.indexOf(c.name);
          return div().id(`dbx-ix-${c.id}`).h(22).px(7).flex().items_center().rounded(5).text_size(11.5).font_family(mono()).border_1().border_color(at >= 0 ? t.accent : t.border).cursor_pointer().hover((x) => x.bg(t.hover))
            .on_click((_e, cx) => { if (at >= 0) picked.splice(at, 1); else picked.push(c.name); cx.notify(); }).child(at >= 0 ? `${at + 1}  ${c.name}` : c.name);
        }))))
        .child(h_flex().gap(8).items_center().text_size(12).child(checkbox(t, "dbx-ix-u", unique, (cx) => { unique = !unique; cx.notify(); })).child("Unique: no two rows may have the same values"))
        .child(h_flex().gap(8).justify_end().child(button(t, "dbx-ix-no", "Cancel", (cx) => this.app.closeDialog(cx))).child(button(t, "dbx-ix-yes", "Add", add, { kind: "primary", disabled: !picked.length })))]) }, cx);
    });
  }

  askLink(cx) {
    this.allow(cx, (cx) => {
      const s = this.s;
      const link = { from: null, to: null, column: null, onDelete: "NO ACTION" };
      const tables = this.app.items(s.conn, s.db).filter((o) => o.kind === "table");
      const add = (cx) => {
        if (!link.from || !link.to || !link.column) return;
        s.draft.addLinks.push({ name: `${s.table.name}_${link.from}_fkey`.slice(0, 60), columns: [link.from], toSchema: link.to.schema, toTable: link.to.name, toColumns: [link.column], onDelete: link.onDelete, onUpdate: "NO ACTION" });
        this.app.closeDialog(cx);
      };
      const pick = (id, value, items, t) => h_flex().id(id).h(28).px(8).items_center().rounded(6).border_1().border_color(t.border).bg(t.background).text_size(12).font_family(mono()).cursor_pointer().hover((x) => x.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); const list = items(); if (list.length) this.app.openMenu(e, list, cx, { width: 240 }); })
        .child(div().flex_1().min_w(0).truncate().text_color(value ? t.foreground : t.dim).child(value || "choose")).child(div().text_size(10).text_color(t.dim).child("▾"));
      const toTable = (o) => (cx) => {
        link.to = o;
        link.column = null;
        cx.notify();
        cx.spawn(async (cx) => {
          try { link.columns = L.parseColumns(s.conn.engine, await readSql(s.conn, s.db, L.columnsSql(s.conn.engine, s.db, o))); link.column = link.columns.find((c) => c.key === "PRI")?.name ?? null; } catch { link.columns = []; }
          cx.notify();
        });
      };
      this.app.openDialog({ id: "dbx-link", primary: add, render: (t, size) => dialog(t, "dbx-link", size, { width: 420 }, [v_flex().p(16).gap(12)
        .child(div().text_size(14).font_semibold().child("Link to another table"))
        .child(field(t, "Column here", "", pick("dbx-lk-a", link.from, () => s.draft.cols.filter((c) => !c.dropped).map((c) => ({ label: c.name, hint: c.type, run: (cx) => { link.from = c.name; cx.notify(); } })), t)))
        .child(field(t, "Table", "", pick("dbx-lk-b", link.to?.name, () => tables.map((o) => ({ label: L.tableLabel(s.conn.engine, o), run: toTable(o) })), t)))
        .child(field(t, "Column there", "must be unique there", pick("dbx-lk-c", link.column, () => (link.columns ?? []).map((c) => ({ label: c.name, hint: c.type, run: (cx) => { link.column = c.name; cx.notify(); } })), t)))
        .child(field(t, "When the row there is deleted", "", pick("dbx-lk-d", { "NO ACTION": "refuse the delete", RESTRICT: "refuse the delete at once", CASCADE: "delete the rows here too", "SET NULL": "set the column here to NULL" }[link.onDelete],
          () => ON_DELETE.map((x) => ({ label: x, checked: x === link.onDelete, run: (cx) => { link.onDelete = x; cx.notify(); } })), t)))
        .child(h_flex().gap(8).justify_end().child(button(t, "dbx-lk-no", "Cancel", (cx) => this.app.closeDialog(cx))).child(button(t, "dbx-lk-yes", "Add", add, { kind: "primary", disabled: !(link.from && link.to && link.column) })))]) }, cx);
    });
  }

  // ---------------------------------------------------------------- rename and duplicate

  askName(title, start, confirm, extra, go, cx) {
    const input = this.app.fieldInput("new-name", start);
    const state = { error: "" };
    const run = (cx) => { const name = input.value().trim(); if (!name) return; try { this.app.dialog = null; go(name, cx); } catch (e) { notify({ title: "That did not work", body: messageOf(e), level: "error" }); } cx.notify(); };
    this.app.openDialog({ id: "dbx-name", enter: run, primary: run, render: (t, size) => dialog(t, "dbx-name", size, { width: 380 }, [v_flex().p(16).gap(12)
      .child(div().text_size(14).font_semibold().child(title))
      .child(h_flex().child(inputBox(t, "new-name", input, { focused: this.app.typing["new-name"], code: true })))
      .when(Boolean(extra), (e) => e.child(extra(t, state)))
      .child(h_flex().gap(8).justify_end().child(button(t, "dbx-name-no", "Cancel", (cx) => this.app.closeDialog(cx))).child(button(t, "dbx-name-yes", confirm, run, { kind: "primary" })))]) }, cx);
    input.focus();
  }

  askRename(conn, db, o, cx) {
    this.askName(`Rename ${o.name}`, o.name, "Rename", null, (name, cx) => {
      if (name === o.name) return;
      const out = renameSql(conn.engine, o, name);
      this.app.guard.run({
        conn, db, scripts: [out.sql], action: { type: "columns", table: o },
        review: { title: `Rename ${o.name} to ${name}?`, confirm: "Rename", ...out },
        done: (_x, cx) => this.renamed(conn, db, o, { ...o, name }, cx),
      }, cx);
    }, cx);
  }

  /** A renamed or moved object: the open tab follows it. */
  renamed(conn, db, o, next, cx) {
    this.app.rows.forget(conn, db, o);
    const open = this.app.sel?.connId === conn.id && this.app.sel.db === db && this.app.sel.table?.name === o.name && this.app.sel.table.kind === o.kind;
    this.app.changed(conn, db, cx, (cx) => { if (open) this.app.openTable({ connId: conn.id, db, table: this.app.find(conn, db, next) ?? next }, cx, { tab: this.app.tab }); });
    notify({ title: `${o.name} is now ${next.schema !== o.schema ? `${next.schema}.` : ""}${next.name}`, level: "success", timeout: 2500 });
  }

  askDuplicate(conn, db, o, cx) {
    let rows = true;
    this.askName(`Duplicate ${o.name}`, `${o.name}_copy`, "Duplicate", (t) => h_flex().gap(8).items_center().text_size(12).child(checkbox(t, "dbx-dup-rows", rows, (cx) => { rows = !rows; cx.notify(); })).child("Copy the rows too"), (name, cx) => {
      cx.spawn(async (cx) => {
        try {
          const columns = L.parseColumns(conn.engine, await readSql(conn, db, L.columnsSql(conn.engine, db, o)));
          const source = conn.engine === "sqlite" ? parseSource(await readSql(conn, db, sourceSql(o)), o.name) : undefined;
          const out = duplicateSql(conn.engine, o, name, { columns, source, rows });
          this.app.guard.run({
            conn, db, scripts: [out.sql], action: { type: "columns", table: { ...o, name } },
            review: { title: `Duplicate ${o.name} as ${name}?`, confirm: "Duplicate", ...out },
            done: (_x, cx) => { this.app.changed(conn, db, cx); notify({ title: `${name} is made`, level: "success", timeout: 2500 }); },
          }, cx);
        } catch (e) { notify({ title: "Could not duplicate the table", body: messageOf(e), level: "error" }); }
        cx.notify();
      });
    }, cx);
  }

  // ---------------------------------------------------------------- a new table

  newTable(conn, db, schema, cx) {
    const id = conn.engine === "sqlite" ? "INTEGER" : conn.engine === "mysql" ? "int" : "integer";
    this.making = { conn, db, schema, cols: [{ id: newId(), name: "id", type: id, nullable: false, default: null, key: "PRI", auto: true, extra: "", comment: "" }], rows: null };
    this.app.selectContext(conn, db, null, cx);
    this.app.fieldInput("table-name", "", { placeholder: "coupons", change: (_v, cx) => cx.notify() }).focus();
    this.app.tab = "new";
    cx.notify();
  }

  newScript() {
    const m = this.making;
    const name = this.app.fields["table-name"].state.value().trim();
    return { name, ...createTableSql(m.conn.engine, { schema: m.schema, name: name || "new_table", kind: "table" }, m.cols) };
  }

  cancelNew(cx) { this.making = null; this.edit = null; this.app.tab = "sql"; cx.notify(); }

  create(cx) {
    this.commit(cx);
    const m = this.making;
    let out;
    // The table is made already: go on with the rows that are not in it, or look first when that is not sure.
    if (m.outcome?.done || m.outcome?.state === "unsure") {
      if (m.outcome.state !== "unsure") { this.app.guard.run(m.job, cx); return; }
      this.making = null;
      this.app.tab = "sql";
      this.app.guard.loadAgain(m.job, cx);
      return;
    }
    m.error = null;
    try {
      out = this.newScript();
      if (!out.name) throw new Error("Give the table a name.");
    } catch (e) { m.error = messageOf(e); cx.notify(); return; }
    const table = { schema: m.schema, name: out.name, kind: "table" };
    if (m.busy) return;
    m.busy = true;
    cx.spawn(async (cx) => {
      const rows = [];
      try {
        // In pieces: a large file would keep the window from drawing.
        if (m.rows) for (const p of importScripts(m.conn.engine, table, m.cols, m.rows, { maxLength: 60_000 })) { rows.push(p); await cx.sleep(1); }
      } catch (e) { m.error = messageOf(e); }
      m.busy = false;
      if (!m.error && this.making === m) this.make(m, out, table, rows, cx);
      cx.notify();
    });
  }

  make(m, out, table, rows, cx) {
    m.job = {
      conn: m.conn, db: m.db, scripts: [out.sql, ...rows.map((x) => x.sql)], action: { type: "columns", table },
      review: { title: `Create ${out.name}?`, confirm: "Create table", ...out, note: m.rows ? `Then ${plural(m.rows.length, "row")} from the file ${m.rows.length === 1 ? "goes" : "go"} in.` : undefined },
      done: (_o, cx) => {
        this.making = null;
        this.app.changed(m.conn, m.db, cx, (cx) => this.app.openTable({ connId: m.conn.id, db: m.db, table: this.app.find(m.conn, m.db, table) ?? { ...table, estRows: null, bytes: null } }, cx, { tab: "data" }));
        notify({ title: `${out.name} is made`, level: "success", timeout: 2500 });
      },
      failed: (o, cx) => {
        m.outcome = o;
        const n = rows.slice(0, Math.max(0, o.done - 1)).reduce((s, x) => s + x.rows, 0);
        m.error = `${outcomeLine(o).replace(/[^.!?]$/, "$&.")}${o.done && m.rows ? ` ${out.name} is made, and ${n ? `the first ${plural(n, "row")} of ${m.rows.length} are` : "none of the rows is"} in it for sure.` : ""}`;
        if (o.state !== "nothing") this.app.changed(m.conn, m.db, cx);
      },
    };
    this.app.guard.run(m.job, cx);
  }

  startFromCsv(cx) {
    cx.spawn(async (cx) => {
      try {
        const files = await pickFiles({ prompt: "Choose a CSV file", multiple: false });
        if (files?.length) await this.useCsv(files[0], (await readTextFile(files[0])) ?? "", cx);
      } catch (e) { this.making.error = messageOf(e); }
      cx.notify();
    });
  }

  async useCsv(path, text, cx) {
    const m = this.making;
    const csv = await readCsv(text, { header: true }, () => cx.sleep(1));
    const types = await guessInParts(csv.rows, m.conn.engine, () => cx.sleep(1));
    m.cols = csv.header.map((name, i) => ({ id: newId(), name: name.trim() || `column_${i + 1}`, type: types[i]?.type ?? "text", nullable: types[i]?.nullable ?? true, default: null, key: "", extra: "", comment: "" }));
    m.rows = csv.rows;
    m.file = path.split("/").at(-1);
    m.error = csv.problems.length ? csv.problems[0] : null;
    const name = this.app.fields["table-name"].state;
    if (!name.value().trim()) name.set_value(m.file.replace(/\.[^.]*$/, "").toLowerCase().replace(/[^a-z0-9_]+/g, "_"));
    cx.notify();
  }

  // ---------------------------------------------------------------- drawing

  /** The columns as a table of fields. Used for a table that exists and for a new one. */
  columnTable(t, list, { locked, isNew = false }) {
    const room = Math.max(420, (this.app.size?.width ?? 1000) / (this.app.zoom?.() ?? 1) - 330);
    const k = Math.min(1.15, (room - 60) / 900);
    const w = { name: 200 * k, type: 170 * k, null: 48, default: 170 * k, key: 150 * k };
    const th = (width, label) => div().w(width).flex_none().px(8).child(label);
    const head = h_flex().h(26).flex_none().items_center().bg(t.raised).text_size(11).text_color(t.muted)
      .child(div().w(22).flex_none()).child(th(w.name, "Name")).child(th(w.type, "Type")).child(th(w.null, "Null")).child(th(w.default, "Default")).child(th(w.key, "Key"))
      .child(div().flex_1().min_w(0).px(8).child(isNew ? "" : "Comment")).child(div().w(56).flex_none());
    const rows = list.map((c) => {
      const old = c.was ? this.s.columns.find((x) => x.name === c.was) : null;
      const tone = c.dropped ? t.ansi1 : !c.was && !isNew ? t.ansi2 : null;
      const changed = (part) => Boolean(old) && !c.dropped && (old[part] ?? null) !== (c[part] ?? null);
      const cell = (width, part, value, dim, onDown) => {
        if (this.edit?.col === c && this.edit.part === part) {
          return div().w(width || 1).flex_none().when(!width, (e) => e.flex_1().min_w(0)).h_full().px(7).flex().items_center().border_1().border_color(t.accent).rounded(4).bg(t.background).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .child(Input.new(this.app.fields["struct-cell"].state).h_full().w_full().text_size(11).font_family(mono()).text_color(t.foreground));
        }
        const e = div().id(`dbx-sc-${c.id}-${part}`).h_full().px(8).flex().items_center().when(changed(part), (x) => x.bg(tint(t.ansi3, "26")))
          .when(!locked && !c.dropped, (x) => x.cursor_pointer().hover((h) => h.bg(t.hover)).on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); onDown(ev, cx); }))
          .when(Boolean(value), (x) => x.tooltip(String(value)))
          .child(div().truncate().text_color(tone ?? (changed(part) ? t.ansi3 : value ? t.foreground : t.dim)).child(value || dim));
        return width ? e.w(width).flex_none() : e.flex_1().min_w(0);
      };
      const type = (e, cx) => { if (e.click_count === 2) { this.app.menu = null; this.startEdit(c, "type", list, cx); } else this.typeMenu(e, c, list, cx); };
      const edit = (part) => (_e, cx) => this.startEdit(c, part, list, cx);
      const link = !isNew && this.s.fks.find((f) => f.fromColumn === c.was);
      const auto = c.auto || isAuto(c);
      const canUndo = c.dropped || (!isNew && this.different(c));
      return h_flex().id(`dbx-sr-${c.id}`).h(LINE).flex_none().items_center().border_b(1).border_color(t.border).font_family(mono()).text_size(11)
        .when(Boolean(tone), (e) => e.bg(tint(tone, c.dropped ? "26" : "1e")))
        .child(div().w(22).flex_none().pl(8).text_color(tone ?? t.dim).child(c.dropped ? "−" : tone ? "+" : ""))
        .child(cell(w.name, "name", c.name, "", edit("name")))
        .child(cell(w.type, "type", c.type, "none", type))
        .child(h_flex().w(w.null).flex_none().px(8).child(checkbox(t, `dbx-sn-${c.id}`, c.nullable, locked || c.dropped ? null : (cx) => this.allow(cx, (cx) => { c.nullable = !c.nullable; cx.notify(); }), { tooltip: c.nullable ? "May be NULL" : "Never NULL", color: changed("nullable") ? t.ansi3 : t.accent })))
        .child(cell(w.default, "default", c.default, c.generated ? "worked out" : auto ? "auto" : "none", edit("default")))
        .child(h_flex().id(`dbx-sk-${c.id}`).w(w.key).flex_none().h_full().px(8).gap(4).items_center().overflow_hidden()
          .when(!locked && !c.dropped, (e) => e.cursor_pointer().on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); this.keyMenu(ev, c, isNew, link, cx); }))
          .when(c.key === "PRI", (e) => e.child(tag("primary key", changed("key") ? t.ansi3 : t.ansi4)))
          .when(c.key === "UNI", (e) => e.child(tag("unique", t.ansi4)))
          .when(Boolean(link), (e) => e.child(tag(`→ ${link.toTable}.${link.toColumn}`, t.ansi4)))
          .when(changed("key") && c.key !== "PRI", (e) => e.child(tag("no key", t.ansi3))))
        .child(isNew ? div().flex_1() : cell(0, "comment", c.comment, "", this.engine() === "sqlite" ? (_e, _cx) => notify({ title: "SQLite keeps no comments", level: "info", timeout: 2500 }) : edit("comment")))
        .child(h_flex().w(56).flex_none().pr(8).justify_end().when(!locked, (e) => e.child(canUndo
          ? div().id(`dbx-su-${c.id}`).text_size(11.5).text_color(t.accent).cursor_pointer().on_click((_e, cx) => this.undoColumn(c, list, cx)).child("Undo")
          : div().id(`dbx-sx-${c.id}`).px(4).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.ansi1)).tooltip("Remove this column").on_click((_e, cx) => this.drop(c, list, cx)).child("✕"))));
    });
    return v_flex().flex_none().child(head).children(rows);
  }

  keyMenu(event, c, isNew, link, cx) {
    this.allow(cx, (cx) => this.app.openMenu(event, [
      { label: "Primary key", checked: c.key === "PRI", run: (cx) => { c.key = c.key === "PRI" ? "" : "PRI"; if (c.key) c.nullable = false; else c.auto = false; cx.notify(); } },
      isNew && { label: "Numbers itself", checked: Boolean(c.auto), disabled: c.key !== "PRI" || !/int|serial/i.test(c.type), run: (cx) => { c.auto = !c.auto; cx.notify(); } },
      link && { label: `Open ${link.toTable}`, run: (cx) => { const o = this.app.find(this.s.conn, this.s.db, { name: link.toTable, schema: link.toSchema || null }); if (o) this.app.openTable({ connId: this.s.conn.id, db: this.s.db, table: o }, cx); } },
      !isNew && { label: "Add a link…", run: (cx) => this.askLink(cx) },
    ], cx, { width: 180 }));
  }

  section(t, title, action, onClick) {
    return h_flex().flex_none().h(38).px(12).items_center().child(div().flex_1().text_size(12.5).font_semibold().child(title))
      .when(Boolean(action), (e) => e.child(button(t, `dbx-sec-${title.slice(0, 4)}`, action, onClick, { kind: "link" })));
  }

  render(t) {
    const s = this.s;
    if (!s) return div();
    const why = this.why();
    const locked = Boolean(why);
    const d = s.draft;
    const n = this.changes();
    const line = (key, cells, tone, action) => h_flex().id(key).h(LINE).flex_none().px(12).gap(10).items_center().border_b(1).border_color(t.border).font_family(mono()).text_size(11).when(Boolean(tone), (e) => e.bg(tint(tone, "1e")).text_color(tone))
      .children(cells).child(div().flex_1()).when(!locked, (e) => e.child(action));
    const cut = (text, color, grow) => div().min_w(0).truncate().when(!grow, (e) => e.w("30%")).text_color(color).tooltip(text ?? "").child(text ?? "");
    const act = (id, on, run) => div().id(id).px(4).text_size(on ? 11.5 : 11).text_color(on ? t.accent : t.dim).cursor_pointer().hover((x) => x.text_color(on ? t.accent : t.ansi1)).on_click((_e, cx) => { run(cx); cx.notify(); }).child(on ? "Undo" : "✕");
    const flip = (list, x) => (cx) => this.allow(cx, (cx) => { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); else list.push(x); cx.notify(); });
    const links = linksOf(s.fks);
    const hasDrop = (l) => d.dropLinks.some((x) => x.name === l.name && x.columns.join() === l.columns.join());
    return v_flex().flex_1().min_h(0).min_w(0)
      .child(v_flex().id("dbx-structure").flex_1().min_h(0).overflow_y_scrollbar().pb(12)
        .when(Boolean(s.error), (e) => e.child(this.app.errorBar(s.error, t)))
        .when(locked && !s.loading, (e) => e.child(div().flex_none().px(10).pt(8).child(notice(t, why, t.muted))))
        .child(this.section(t, "Columns", locked ? "" : "+ Add column", (cx) => this.addColumn(d.cols, cx)))
        .when(!d && s.loading, (e) => e.child(div().px(12).text_size(12).text_color(t.dim).child("Loading…")))
        .when(Boolean(d), (e) => e.child(this.columnTable(t, d.cols, { locked }))
          .when(["table", "matview"].includes(s.table.kind), (e) => e
            .child(this.section(t, "Indexes", locked ? "" : "+ Add index", (cx) => this.askIndex(cx)))
            .children(s.indexes.map((x, i) => { const gone = d.dropIndexes.includes(x); return line(`dbx-ix-${i}`, [cut(x.name, gone ? t.ansi1 : t.foreground), cut(x.columns, t.muted), cut(x.primary ? "primary key" : x.kind === "unique" ? "unique" : "not unique", t.muted, true)], gone ? t.ansi1 : null, x.primary ? div() : act(`dbx-ixx-${i}`, gone, flip(d.dropIndexes, x))); }))
            .children(d.addIndexes.map((x, i) => line(`dbx-ixn-${i}`, [cut(x.name, t.ansi2), cut(x.columns.join(", "), t.ansi2), cut(x.unique ? "unique" : "not unique", t.ansi2, true)], t.ansi2, act(`dbx-ixnx-${i}`, true, flip(d.addIndexes, x)))))
            .when(!s.indexes.length && !d.addIndexes.length, (e) => e.child(div().px(12).text_size(11.5).text_color(t.dim).child("None"))))
          .when(s.table.kind === "table", (e) => e
            .child(this.section(t, "Links to other tables", locked ? "" : "+ Add link", (cx) => this.askLink(cx)))
            .children(links.map((l, i) => {
              const gone = hasDrop(l);
              const target = this.app.find(s.conn, s.db, { name: l.toTable, schema: l.toSchema || null });
              return line(`dbx-fk-${i}`, [cut(l.columns.join(", "), gone ? t.ansi1 : t.foreground),
                div().id(`dbx-fko-${i}`).w("30%").min_w(0).truncate().text_color(gone ? t.ansi1 : target ? t.accent : t.muted).when(Boolean(target), (e) => e.cursor_pointer().tooltip("Open this table").on_click((_e, cx) => this.app.openTable({ connId: s.conn.id, db: s.db, table: target }, cx, { tab: "structure" })))
                  .child(`→ ${l.toSchema && l.toSchema !== "public" ? `${l.toSchema}.` : ""}${l.toTable}.${l.toColumns.join(", ")}`),
                cut(`on delete: ${(l.onDelete || "no action").toLowerCase()}`, t.muted, true)], gone ? t.ansi1 : null,
              act(`dbx-fkx-${i}`, gone, (cx) => this.allow(cx, (cx) => { if (gone) d.dropLinks = d.dropLinks.filter((x) => !(x.name === l.name && x.columns.join() === l.columns.join())); else d.dropLinks.push({ name: l.name, columns: l.columns }); cx.notify(); })));
            }))
            .children(d.addLinks.map((l, i) => line(`dbx-fkn-${i}`, [cut(l.columns.join(", "), t.ansi2), cut(`→ ${l.toTable}.${l.toColumns.join(", ")}`, t.ansi2), cut(`on delete: ${l.onDelete.toLowerCase()}`, t.ansi2, true)], t.ansi2, act(`dbx-fknx-${i}`, true, flip(d.addLinks, l)))))
            .when(!links.length && !d.addLinks.length, (e) => e.child(div().px(12).text_size(11.5).text_color(t.dim).child("None"))))))
      .when(n.all > 0, (e) => e.child(changesBar(t, this, { title: plural(n.all, "change"), n, busy: s.saving })));
  }

  renderNew(t) {
    const m = this.making;
    let lines = [];
    let error = m.error;
    try { lines = this.newScript().lines; } catch (e) { error ??= messageOf(e); }
    const name = this.app.fields["table-name"].state;
    return v_flex().flex_1().min_h(0).min_w(0)
      .child(v_flex().id("dbx-new-table").flex_1().min_h(0).overflow_y_scrollbar().pb(12)
        .child(h_flex().flex_none().px(12).pt(12).gap(10).items_end()
          .child(div().w(340).child(field(t, "Table name", m.schema ? `in ${m.db}, ${m.schema}` : `in ${m.db === "main" ? m.conn.name ?? m.conn.id : m.db}`, h_flex().child(inputBox(t, "table-name", name, { focused: this.app.typing["table-name"], code: true })))))
          .child(button(t, "dbx-from-csv", "Start from CSV", (cx) => this.startFromCsv(cx), { height: 28 }))
          .when(Boolean(m.rows), (e) => e.child(div().h(28).flex().items_center().text_size(11.5).text_color(t.muted).child(`${plural(m.rows.length, "row")} from ${m.file} ${m.rows.length === 1 ? "goes" : "go"} in too`))))
        .when(Boolean(error), (e) => e.child(div().px(12).pt(10).child(notice(t, error, t.ansi1))))
        .child(this.section(t, "Columns", "+ Add column", (cx) => this.addColumn(m.cols, cx)))
        .child(this.columnTable(t, m.cols, { locked: false, isNew: true }))
        .child(div().flex_none().p(12).child(sqlLines(t, "dbx-new-sql", lines, { maxHeight: 260 }))))
      .child(h_flex().h(42).flex_none().px(12).gap(8).items_center().justify_end().border_t(1).border_color(t.border)
        .child(button(t, "dbx-new-no", "Cancel", (cx) => this.cancelNew(cx)))
        .child(button(t, "dbx-new-yes", m.outcome?.state === "unsure" ? "Load again" : m.outcome?.done ? "Add the other rows" : "Create table", (cx) => this.create(cx), { kind: "primary" })));
  }
}
