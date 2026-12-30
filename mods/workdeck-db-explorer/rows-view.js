// The Data view: the rows of a table, and the changes a person makes to them before saving.
import { notify } from "herdr";
import * as L from "./logic.js";
import * as P from "./pending.js";
import { DEFAULT, FILTER_OPS, NOW, cellSql, changesSql, conflictOf, countSql2, parseCell, parseRows2, rowKey, rowsSql2, seen } from "./edit.js";
import { toCsv, toInsert } from "./transfer.js";
import { messageOf, readSql } from "./connect.js";
import { HEAD_H, ROW_H, drawGrid, keepPlace, reveal } from "./grid.js";
import { RowPanel } from "./row-panel.js";
import { SIDEBAR_W } from "./sidebar.js";
import { button, dialog, div, h_flex, inputBox, mono, notice, plural, tag, tint, v_flex } from "./ui.js";
import { Input } from "gpui-base";

const PAGE = 200;
const BIG = 200_000; // above this many rows, their number is the server's estimate: counting them is slow
const TOOLS_H = 40;
const WHERE_H = 30;

// Views of DB Explorer that are open now. A draft of one of them is still being worked on there.
const alive = new Set();

const isText = (c) => /char|text|string|clob|enum|set\(|citext|name|json|xml/i.test(c.type) || c.type === "";
export const isAuto = (c) => /auto_increment|identity|rowid/i.test(c.extra) || /nextval\(/i.test(c.default ?? "");
export const isFixed = (c) => Boolean(c.generated) || /generated|virtual|stored/i.test(c.extra ?? "") && !/identity|default_generated/i.test(c.extra ?? "");
/** The values a column can hold, when there are only a few. */
export const choicesOf = (c) => c.options ?? (/^bool/i.test(c.type) ? ["true", "false"] : null);

export class Rows {
  constructor(app) {
    this.app = app;
    this.books = new Map(); // connection/database/table → what is loaded and changed there
    this.b = null; // the open one
    this.id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    alive.add(this.id);
    this.panel = new RowPanel(app, this);
    this.search = app.input("search", "Search all rows, press Enter", { submit: (v, cx) => { if (!this.b) return; this.b.search = v.trim(); this.load(cx); } });
  }

  // ---------------------------------------------------------------- opening and loading

  keyOf(conn, db, o) { return `${conn.id}/${db}/${o.schema ?? ""}/${o.name}`; }

  open(cx) {
    const { db, table } = this.app.sel;
    const conn = this.app.here();
    const key = this.keyOf(conn, db, table);
    if (this.b?.key !== key) {
      let b = this.books.get(key);
      if (!b) {
        b = {
          key, conn, db, table, columns: [], rows: [], marks: [], keys: null, grid: { header: [], rows: [], widths: [], selected: null }, loading: true, error: null,
          total: null, more: false, sort: [], filters: [], search: "", hidden: new Set(), pending: P.none(), undo: [], cursor: null, checked: new Set(), edit: null, load: 0,
        };
        this.restore(b);
        this.books.set(key, b);
      }
      Object.assign(b, { conn, table, cursor: null, checked: new Set(), edit: null, saveError: null, info: "" });
      this.b = b;
      // Of the tables left behind, only those with changes are kept.
      for (const [k, x] of this.books) if (x !== b && P.isEmpty(x.pending)) this.books.delete(k);
      this.search.set_value(b.search);
    }
    this.b.loading = true;
    cx.notify();
  }

  /** The columns are read: now the rows. */
  ready(columns, indexes, cx) {
    const b = this.b;
    if (!b) return;
    b.columns = columns;
    b.keys = rowKey(columns, indexes);
    b.filters = b.filters.filter((f) => columns.some((c) => c.name === f.column));
    b.sort = b.sort.filter((s) => columns.some((c) => c.name === s.column));
    this.load(cx);
  }

  options(b) { return { search: b.search, filters: b.filters.filter((f) => f.value !== undefined || !FILTER_OPS.find((o) => o.op === f.op)?.value), sort: b.sort, key: b.keys }; }

  load(cx, more = false) {
    const b = this.b;
    if (!b?.columns.length || (more && (b.loading || !b.more))) return;
    const load = ++b.load;
    const { conn, db, table, columns } = b;
    const offset = more ? b.rows.length : 0;
    // Loading again keeps as many rows as were there, so the place in the table stays.
    const limit = more ? PAGE : Math.min(1000, Math.max(PAGE, b.reset ? PAGE : b.rows.length));
    b.reset = false;
    b.loading = true;
    b.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = parseRows2(conn.engine, await readSql(conn, db, rowsSql2(conn.engine, table, columns, { ...this.options(b), limit, offset })), columns);
        if (load !== b.load) return;
        b.rows = more ? [...b.rows, ...r.rows] : r.rows;
        b.marks = more ? [...b.marks, ...r.marks] : r.marks;
        b.more = r.rows.length >= limit;
        if (!more) b.total = null;
        if (!b.more) b.total = b.rows.length;
        this.arrange(b, !more);
        this.panel.sync();
        if (!more && b.more) this.count(b, load, cx);
        if (!more) { b.loaded?.(true); b.loaded = null; }
      } catch (e) {
        if (load !== b.load) return;
        b.error = messageOf(e);
        if (!more) { b.rows = []; b.marks = []; this.arrange(b, true); }
        b.more = false;
        b.loaded?.(false);
      }
      b.loading = false;
      cx.notify();
    });
  }

  count(b, load, cx) {
    const about = b.table.estRows ?? 0;
    const narrowed = b.search || b.filters.length;
    if (about > BIG) { b.total = narrowed ? null : { about }; return; }
    cx.spawn(async (cx) => {
      try {
        const out = await readSql(b.conn, b.db, countSql2(b.conn.engine, b.table, b.columns, this.options(b)));
        const n = Number(L.parseOutput(b.conn.engine, out).rows[0]?.[0]);
        if (load === b.load && Number.isFinite(n)) { b.total = n; cx.notify(); }
      } catch { /* the number is a convenience */ }
    });
  }

  /** The columns that show and their widths. Widths change only when the rows are read again. */
  arrange(b, widths) {
    b.shown = b.columns.map((_c, i) => i).filter((i) => !b.hidden.has(b.columns[i].name));
    const header = b.shown.map((i) => b.columns[i].name);
    if (widths || b.grid.header.length !== header.length) {
      const w = L.columnWidths(header, b.rows.slice(0, 200).map((r) => b.shown.map((i) => r[i])));
      b.grid = keepPlace({ header, rows: [], widths: w.map((x) => x + 14), selected: null }, b.grid);
    }
    b.lines = null;
  }

  /** Every line of the grid: the new rows on top, then the saved ones. */
  lines(b = this.b) {
    if (!b.lines || b.linesOf !== b.pending.inserts || b.linesFrom !== b.rows) {
      b.lines = [...b.pending.inserts.map((ins) => ({ ins, id: ins.id })), ...b.rows.map((row, i) => ({ row, i }))];
      b.linesOf = b.pending.inserts;
      b.linesFrom = b.rows;
    }
    return b.lines;
  }

  keyValues(line, b = this.b) { return b.keys ? Object.fromEntries(b.keys.map((k) => [k, line.row[b.columns.findIndex((c) => c.name === k)]])) : null; }
  idOf(line, b = this.b) { return line.id ??= b.keys ? P.rowId(this.keyValues(line, b)) : `#${line.i}`; }

  /** What a cell holds now: { value, state: "" | "edit" | "new" | "default" }. */
  cell(line, i, b = this.b) {
    const name = b.columns[i].name;
    if (line.ins) return name in line.ins.values ? { value: line.ins.values[name], state: "new" } : { value: undefined, state: "default" };
    const after = b.pending.updates[this.idOf(line, b)]?.after;
    return after && name in after ? { value: after[name], state: "edit" } : { value: line.row[i], state: "", mark: b.marks[line.i]?.[i] };
  }

  show(value, column) {
    if (value === undefined) return isAuto(column) ? "auto" : column.default != null ? String(column.default) : column.nullable ? "NULL" : "needed";
    if (value === DEFAULT) return "default";
    if (value === NOW) return "now";
    return value === null ? "NULL" : String(value).replace(/[\r\n\t]+/g, " ");
  }

  // ---------------------------------------------------------------- what can be changed

  /** Why the rows of this table can't be changed, or "". */
  why(b = this.b) {
    const { conn, db, table } = b;
    if (table.kind === "view") {
      const reads = this.app.object.reads();
      return `A view stores no rows. To change data, open ${reads.length ? reads.map((r) => r.name).join(" or ") : "the tables it reads"}.`;
    }
    if (table.kind === "matview") return "This is a saved copy. New rows show up after a refresh.";
    if (table.kind === "foreign" && !b.allowed) return "Read-only. Its rows are in another database, so changes would be made there.";
    if (this.app.guard.isProtected(conn, db, table)) return "Read-only. You protected this table. Its information page can change that.";
    if (b.columns.length && !b.keys) return "Read-only. Without a primary key there is no sure way to say which row to change. You can add one in Structure.";
    return "";
  }

  /** Runs `then` when this table can be edited now: it says why not, or turns editing on first. */
  allow(cx, then) {
    const b = this.b;
    const why = this.why(b);
    if (why) { notify({ title: `${b.table.name} is read-only`, body: why.replace(/^Read-only\. /, ""), level: "info" }); return; }
    if (this.app.guard.editing(b.conn)) { then(cx); return; }
    this.app.guard.turnOn(b.conn, b.db, cx, then);
  }

  change(next, { same = null } = {}) {
    const b = this.b;
    if (next === b.pending) return;
    // Typing in one field is one step to undo, not one for each letter.
    if (!same || b.lastChange !== same) b.undo = [...b.undo.slice(-99), b.pending];
    b.lastChange = same;
    b.pending = next;
    b.saveError = null;
    if (P.isEmpty(b.pending) && b.unsure) { b.unsure = null; b.wasUnsure = true; }
    b.info = "";
    this.keepDraft(b);
  }

  set(line, i, value, options) {
    const b = this.b;
    const c = b.columns[i];
    if (line.ins) this.change(P.setNew(b.pending, line.ins.id, c.name, value), options);
    else this.change(P.setCell(b.pending, this.keyValues(line), c.name, seen(b.columns, line.row, b.marks[line.i])[c.name], value === undefined ? DEFAULT : value), options);
  }

  /** What typed text means for a column: nothing typed in a number or a date is NULL. */
  typed(c, text) { return text === "" && !isText(c) ? (c.nullable ? null : "") : text; }

  // ---------------------------------------------------------------- the cell editor

  at() { const b = this.b, line = b?.cursor && this.lines()[b.cursor.r]; return line ? { line, r: b.cursor.r, c: b.cursor.c, i: b.shown[b.cursor.c] } : null; }

  move(r, c) {
    const b = this.b;
    b.cursor = { r: Math.max(0, Math.min(r, this.lines().length - 1)), c: Math.max(0, Math.min(c, b.shown.length - 1)) };
    reveal(b.grid, b.cursor.r, b.cursor.c);
    this.panel.sync();
  }

  beginEdit(cx, event = null) {
    this.allow(cx, (cx) => {
      const at = this.at();
      if (!at) return;
      const { line, i } = at;
      const b = this.b;
      const c = b.columns[i];
      if (isFixed(c)) { notify({ title: `${c.name} is worked out by the database`, level: "info", timeout: 2500 }); return; }
      if (line.row && b.pending.deletes[this.idOf(line)]) return;
      const cell = this.cell(line, i);
      const list = choicesOf(c);
      if (list) { this.pick(line, i, event ?? { at: this.pointOf(at.r, at.c) }, cx); return; }
      if (cell.mark?.blob) { notify({ title: "Binary values can't be edited here", level: "info", timeout: 2500 }); return; }
      const start = (value, cx) => {
        b.edit = { line, i, first: value };
        const state = this.app.fieldInput("cell", value, { submit: (_v, cx) => { this.commit(cx); this.move(at.r + 1, at.c); this.app.handle.focus(); cx.notify(); }, blur: (cx) => this.commit(cx) });
        state.focus();
        cx.notify();
      };
      if (!cell.mark?.cut) { start(typeof cell.value === "string" ? cell.value : "", cx); return; }
      this.full(line, i, cx, (value, cx) => start(value ?? "", cx));
    });
  }

  /** Reads the whole text of a cell that shows only its start. */
  full(line, i, cx, then) {
    const b = this.b;
    if (!b.keys) return;
    cx.spawn(async (cx) => {
      try {
        const r = parseCell(b.conn.engine, await readSql(b.conn, b.db, cellSql(b.conn.engine, b.table, b.keys, this.keyValues(line, b), b.columns[i].name, b.columns)));
        if (!r.found) throw new Error("The row is not there any more. Load again.");
        if (this.b === b) then(r.value, cx);
      } catch (e) { notify({ title: "Could not read the whole value", body: messageOf(e), level: "error" }); }
      cx.notify();
    });
  }

  commit(cx) {
    const b = this.b;
    const e = b?.edit;
    if (!e) return;
    b.edit = null;
    const text = this.app.fields.cell.state.value();
    // Opening NULL or a default and leaving it as it was changes nothing.
    if (text !== e.first) this.set(e.line, e.i, this.typed(b.columns[e.i], text));
    this.panel.sync();
    cx.notify();
  }

  cancelEdit(cx) { this.b.edit = null; this.app.handle.focus(); cx.notify(); }

  pointOf(r, c) {
    const g = this.b.grid;
    let x = SIDEBAR_W + 72 - (g.sx ?? 0);
    for (let k = 0; k < c; k++) x += g.widths[k];
    return { x, y: (this.gridTop ?? TOOLS_H + WHERE_H) + HEAD_H + (r + 1) * ROW_H - (g.sy ?? 0) };
  }

  /** A menu with the values a column can hold. */
  pick(line, i, event, cx) {
    const c = this.b.columns[i];
    const now = this.cell(line, i).value;
    const put = (value) => (cx) => { this.set(line, i, value); this.panel.sync(); cx.notify(); };
    this.app.openMenu(event, [
      ...choicesOf(c).map((v) => ({ label: v, checked: v === now, run: put(v) })),
      null,
      c.nullable && { label: "NULL", checked: now === null, run: put(null) },
      (c.default != null || line.ins) && { label: "Default", hint: c.default ?? "", run: put(undefined) },
    ], cx, { width: 180 });
  }

  setNull(cx) {
    this.allow(cx, (cx) => {
      const at = this.at();
      if (!at) return;
      const c = this.b.columns[at.i];
      if (!c.nullable || isFixed(c)) { notify({ title: `${c.name} can't be NULL`, level: "info", timeout: 2500 }); return; }
      this.set(at.line, at.i, null);
      this.panel.sync();
      cx.notify();
    });
  }

  // ---------------------------------------------------------------- whole rows

  /** The checked rows, or the row with the cursor. */
  chosen() {
    const b = this.b;
    const checked = b.checked.size ? this.lines().filter((l) => b.checked.has(this.idOf(l))) : [];
    return checked.length ? checked : this.at() ? [this.at().line] : [];
  }

  addRow(cx, values = [{}]) {
    this.allow(cx, (cx) => {
      this.commit(cx);
      this.change(P.insert(this.b.pending, values));
      this.b.grid.sy = 0;
      const first = this.b.shown.findIndex((i) => !isAuto(this.b.columns[i]) && !isFixed(this.b.columns[i]));
      this.move(0, Math.max(0, first));
      cx.notify();
      if (values.length === 1 && !Object.keys(values[0]).length) this.beginEdit(cx);
    });
  }

  /** Whole values for copying: cells that show only their start are read again. */
  wholeRows(lines, cx, then) {
    const b = this.b;
    const jobs = [];
    const rows = lines.map((line) => b.columns.map((_c, i) => this.cell(line, i)));
    rows.forEach((row, r) => row.forEach((c, i) => { if (c.mark?.cut && !c.mark.blob) jobs.push([r, i]); }));
    if (rows.some((row) => row.some((c) => c.mark?.blob))) notify({ title: "Binary values are left out", level: "warning", timeout: 3000 });
    if (jobs.length > 200) { notify({ title: "Too many long values", body: "Export the table instead.", level: "warning" }); return; }
    cx.spawn(async (cx) => {
      try {
        const out = rows.map((row) => row.map((c) => (c.mark?.blob || typeof c.value === "object" ? null : c.value ?? null)));
        for (const [r, i] of jobs) {
          if (!b.keys) throw new Error("This table has no key, so long values can't be read one by one. Export it instead.");
          const cell = parseCell(b.conn.engine, await readSql(b.conn, b.db, cellSql(b.conn.engine, b.table, b.keys, this.keyValues(lines[r], b), b.columns[i].name, b.columns)));
          out[r][i] = cell.value;
        }
        then(out, cx);
      } catch (e) { notify({ title: "Could not read the rows", body: messageOf(e), level: "error" }); }
      cx.notify();
    });
  }

  duplicate(cx) {
    const lines = this.chosen();
    if (!lines.length) return;
    const b = this.b;
    this.allow(cx, (cx) => this.wholeRows(lines, cx, (rows, cx) => {
      if (this.b !== b) return; // another table was opened while the long values were read
      // A key can't be there twice: one that numbers itself is left to do so, another one is left to fill in.
      const skip = (c) => isFixed(c) || isAuto(c) || (b.keys?.length === 1 && b.keys[0] === c.name);
      this.addRow(cx, rows.map((row) => Object.fromEntries(b.columns.map((c, i) => [c, row[i]]).filter(([c]) => !skip(c)).map(([c, v]) => [c.name, v]))));
    }));
  }

  deleteRows(cx) {
    const lines = this.chosen();
    if (!lines.length) return;
    this.allow(cx, (cx) => {
      const b = this.b;
      const saved = lines.filter((l) => l.row);
      let next = P.removeNew(b.pending, lines.filter((l) => l.ins).map((l) => l.ins.id));
      // A second press on rows that are all marked takes the mark off.
      if (saved.length && saved.every((l) => b.pending.deletes[this.idOf(l)])) for (const l of saved) next = P.revert(next, this.idOf(l));
      else next = P.remove(next, saved.map((l) => ({ key: this.keyValues(l), before: seen(b.columns, l.row, b.marks[l.i]) })));
      b.checked = new Set();
      this.change(next);
      if (b.cursor) this.move(b.cursor.r, b.cursor.c);
      cx.notify();
    });
  }

  paste(cx) {
    const text = cx.read_from_clipboard();
    if (!text) return;
    const at = this.at();
    if (at && !/[\t\n]/.test(text.trim())) {
      this.allow(cx, (cx) => { if (!isFixed(this.b.columns[at.i])) this.set(at.line, at.i, this.typed(this.b.columns[at.i], text)); this.panel.sync(); cx.notify(); });
      return;
    }
    const b = this.b;
    const rows = P.pastedRows(text, b.shown.map((i) => b.columns[i].name), L.parseCsv);
    if (!rows.length) return;
    if (rows.length > 1000) { notify({ title: `${rows.length} rows are too many to paste`, body: "Save them as a CSV file and use Import.", level: "warning" }); return; }
    this.addRow(cx, rows);
  }

  copyChosen(how, cx) {
    const lines = this.chosen();
    const b = this.b;
    if (!lines.length) return;
    this.wholeRows(lines, cx, (rows, cx) => {
      const names = b.columns.map((c) => c.name);
      this.app.copy(how === "insert" ? toInsert(b.conn.engine, b.table, b.columns, rows) : how === "csv" ? toCsv(names, rows) : rows.map((r) => r.map((v) => v ?? "NULL").join("\t")).join("\n"), cx);
    });
  }

  copyCell(cx) {
    const at = this.at();
    if (!at) return;
    const cell = this.cell(at.line, at.i);
    if (cell.mark?.cut) this.full(at.line, at.i, cx, (v, cx) => this.app.copy(v, cx));
    else this.app.copy(this.show(cell.value, this.b.columns[at.i]), cx);
  }

  linkOf(i) { const name = this.b.columns[i]?.name; return this.app.structure.s?.fks.find((f) => f.fromColumn === name) ?? null; }

  openLinked(line, i, cx) {
    const f = this.linkOf(i);
    const value = this.cell(line, i).value;
    const b = this.b;
    const target = f && this.app.find(b.conn, b.db, { name: f.toTable, schema: f.toSchema || (b.conn.engine === "pg" ? "public" : "") });
    if (!target || typeof value !== "string") return;
    this.app.openTable({ connId: b.conn.id, db: b.db, table: target }, cx, { tab: "data" });
    Object.assign(this.b, { filters: [{ column: f.toColumn, op: "is", value }], search: "", reset: true });
    this.search.set_value("");
  }

  // ---------------------------------------------------------------- saving

  undo(cx) {
    const b = this.b;
    if (!b?.undo.length) return;
    b.pending = b.undo.at(-1);
    b.undo = b.undo.slice(0, -1);
    // Discarded after a save without an answer, and now back: look at the table again before saving.
    if (b.wasUnsure && !b.unsure && !P.isEmpty(b.pending)) b.unsure = "look";
    b.lastChange = null;
    b.edit = null;
    b.saveError = null;
    this.keepDraft(b);
    if (b.cursor) this.move(b.cursor.r, b.cursor.c);
    this.panel.sync();
    cx.notify();
  }

  revertRow(id) { this.change(P.revert(this.b.pending, id)); }

  /** Discard can be taken back with undo. */
  discard(cx) {
    const b = this.b;
    if (!b || P.isEmpty(b.pending)) return;
    b.edit = null;
    b.restored = false;
    this.change(P.none());
    b.info = "Discarded. ⌘Z brings the changes back.";
    this.panel.sync();
    cx.notify();
  }

  script(b) {
    const changes = P.toChanges(b.pending);
    return { changes, ...changesSql(b.conn.engine, b.table, b.columns, b.keys, changes) };
  }

  save(cx) { this.start(cx, false); }
  review(cx) { this.start(cx, true); }

  start(cx, always) {
    const b = this.b;
    this.commit(cx);
    if (!b || P.isEmpty(b.pending) || b.saving) return;
    let out;
    try { out = this.script(b); } catch (e) { b.saveError = `Nothing was saved. ${messageOf(e)}`; cx.notify(); return; }
    const n = P.counts(b.pending).all;
    const warnings = [];
    if (b.unsure) {
      // The last save may be in the database. Read the rows first, then let the person look before anything runs again.
      if (b.unsure === "look") { this.look(b, cx); return; }
      always = true;
      if (b.pending.inserts.length) warnings.push({ tone: "danger", title: "The new rows may be there already", text: "It was not sure that the last save arrived. Saving again would add them a second time. Look at the table first." });
    }
    this.app.guard.run({
      conn: b.conn, db: b.db, scripts: [out.sql], action: { type: "rows", table: b.table },
      review: { title: `Save ${plural(n, "change")} to ${b.table.name}?`, confirm: "Save", lines: out.lines, always, warnings, danger: P.counts(b.pending).deleted > 0 && this.app.guard.env(b.conn).key === "production" },
      started: () => { b.saving = true; b.saveError = null; },
      done: (_outs, cx) => {
        b.saving = false;
        Object.assign(b, { unsure: null, wasUnsure: false, pending: P.none(), undo: [], checked: new Set(), restored: false, info: `Saved ${plural(n, "change")}` });
        this.keepDraft(b);
        if (this.b === b) this.load(cx);
      },
      failed: (o, cx) => {
        b.saving = false;
        if (o.state === "unsure") { b.unsure = "look"; this.keepDraft(b); b.saveError = "Not sure it was saved."; this.look(b, cx); } else this.refused(b, out.changes, o.text, cx);
      },
    }, cx);
  }

  /** After a save without an answer: shows what is in the database now, with the person's changes still on top. */
  look(b, cx) {
    if (this.b !== b) return;
    b.loaded = (ok) => {
      if (ok) b.unsure = "seen";
      b.saveError = ok ? "Not sure it was saved. These are the rows in the database now, and your changes are still marked. Discard them if they are there already."
        : "Not sure it was saved, and the rows could not be read again. Your changes are still here. Try Load again.";
    };
    b.reset = false;
    this.load(cx);
  }

  /** The database said no. Nothing was saved and nothing is lost: say why, and show both values when someone else was first. */
  refused(b, changes, text, cx) {
    const c = conflictOf(b.conn.engine, text);
    const change = c && changes[c.index];
    if (!change) { b.saveError = `Nothing was saved. ${text}`; return; }
    cx.spawn(async (cx) => {
      let now = null;
      try {
        const filters = b.keys.map((column) => ({ column, op: "is", value: change.key[column] }));
        const r = parseRows2(b.conn.engine, await readSql(b.conn, b.db, rowsSql2(b.conn.engine, b.table, b.columns, { filters, limit: 2, offset: 0, key: b.keys })), b.columns);
        now = r.rows.length ? seen(b.columns, r.rows[0], r.marks[0]) : null;
      } catch (e) { b.saveError = `Nothing was saved. ${messageOf(e)}`; cx.notify(); return; }
      this.askConflict(b, change, c.reason, now, cx);
      cx.notify();
    });
  }

  askConflict(b, change, reason, now, cx) {
    const name = Object.values(change.key).join(", ");
    const diff = P.differences(b.pending, change.id, now);
    const text = reason === "many" ? `The key ${name} fits more than one row, so nothing was changed.`
      : !now ? `Row ${name} was deleted by someone else while you were editing.`
        : diff.length ? `Row ${name} was changed by someone else while you were editing. Your ${change.type === "delete" ? "delete" : "value"} is still here.`
          : `Row ${name} did not match what you saw. Load again and look at it.`;
    const settle = (fn, again) => (cx) => {
      this.app.dialog = null;
      if (this.b === b) this.change(fn(b.pending, change.id, now)); else b.pending = fn(b.pending, change.id, now);
      if (this.b === b) { this.load(cx); if (again) this.save(cx); }
      cx.notify();
    };
    const say = (v) => (v === null ? "NULL" : typeof v === "object" ? "a long value" : v === "" ? "(empty)" : String(v).slice(0, 40));
    this.app.openDialog({
      id: "dbx-conflict", primary: now && diff.length ? settle(P.keepMine, true) : null,
      render: (t, size) => dialog(t, "dbx-conflict", size, { width: 480 }, [v_flex().p(16).gap(10)
        .child(h_flex().gap(8).items_center().child(div().w(7).h(7).rounded(4).bg(t.ansi1)).child(div().text_size(13).font_semibold().child("Nothing was saved")))
        .child(div().text_size(12).text_color(t.muted).whitespace_normal().child(text))
        .children(diff.slice(0, 6).map((d) => h_flex().gap(8).items_center().text_size(11.5).font_family(mono())
          .child(div().w(120).flex_none().truncate().text_color(t.muted).child(d.column))
          .when(d.mine !== undefined, (e) => e.child(tag(`yours  ${say(d.mine)}`, t.ansi3, { size: 11 })))
          .when(d.mine === undefined, (e) => e.child(tag(`you saw  ${say(d.was)}`, t.ansi3, { size: 11 })))
          .child(tag(`now  ${say(d.now)}`, t.foreground, { size: 11 }))))
        .child(h_flex().gap(8).justify_end()
          .child(button(t, "dbx-conflict-close", "Close", (cx) => this.app.closeDialog(cx), { kind: "quiet" }))
          .child(button(t, "dbx-theirs", now ? "Use theirs" : "Drop my change", settle(P.useTheirs, false)))
          .when(Boolean(now) && diff.length > 0, (e) => e.child(button(t, "dbx-mine", change.type === "delete" ? "Delete anyway" : "Keep mine", settle(P.keepMine, true), { kind: "primary" }))))]),
    }, cx);
  }

  // ---------------------------------------------------------------- drafts

  // Changes not saved yet are also kept on this Mac, so closing the tab or a crash does not lose them.
  draftKey(b) { return `draft:${b.key}`; }
  keepDraft(b) {
    try {
      if (P.isEmpty(b.pending)) localStorage.removeItem(this.draftKey(b));
      else localStorage.setItem(this.draftKey(b), JSON.stringify({ owner: this.id, pending: b.pending, unsure: b.unsure ? true : undefined }));
    } catch { /* storage is a convenience */ }
  }

  restore(b) {
    try {
      const saved = JSON.parse(localStorage.getItem(this.draftKey(b)) ?? "null");
      if (!saved || (alive.has(saved.owner) && saved.owner !== this.id)) return;
      const pending = P.parseDraft(saved.pending, [DEFAULT, NOW]);
      if (pending) { b.pending = pending; b.restored = true; b.unsure = saved.unsure ? "look" : null; this.keepDraft(b); }
    } catch { /* a damaged draft is left alone */ }
  }

  /** The changes of a table that was dropped or emptied mean nothing any more. */
  forget(conn, db, o) {
    const b = this.books.get(this.keyOf(conn, db, o));
    if (!b) return;
    Object.assign(b, { pending: P.none(), undo: [] });
    this.keepDraft(b);
  }

  leave(cx) { if (this.b?.edit) this.commit(cx); this.panel.leave(); }
  close() { alive.delete(this.id); }

  pendingCount(conn, db, o) { const b = this.books.get(this.keyOf(conn, db, o)); return b ? P.counts(b.pending).all : 0; }

  // ---------------------------------------------------------------- commands and keys

  act(act, cx) {
    if (act === "add-row") this.addRow(cx);
    else if (act === "duplicate-row") this.duplicate(cx);
    else if (act === "delete-rows") this.deleteRows(cx);
    else if (act === "row-panel") this.panel.toggle(cx);
  }

  key(e, cx) {
    const b = this.b;
    if (!b?.shown) return false;
    const k = e.keystroke;
    if (b.edit) {
      if (e.key === "escape") { this.cancelEdit(cx); return true; }
      if (e.key === "tab") { const { r, c } = b.cursor; this.commit(cx); this.move(r, c + (e.modifiers?.shift ? -1 : 1)); this.beginEdit(cx); return true; }
      return false;
    }
    if (Object.values(this.app.typing).some(Boolean)) return false;
    const { r = 0, c = 0 } = b.cursor ?? {};
    const page = Math.max(1, Math.floor((b.grid.view?.h ?? 300) / ROW_H) - 1);
    const step = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1], pageup: [-page, 0], pagedown: [page, 0], home: [0, -1e6], end: [0, 1e6], tab: [0, 1] }[k];
    if (step) { this.move(b.cursor ? r + step[0] : 0, b.cursor ? c + step[1] : 0); return true; }
    if (k === "cmd-up" || k === "cmd-down") { this.move(k === "cmd-up" ? 0 : 1e9, c); return true; }
    if (k === "cmd-z") { this.undo(cx); return true; }
    if (k === "cmd-v") { this.paste(cx); return true; }
    if (k === "cmd-i") { this.addRow(cx); return true; }
    if (e.key === "escape") {
      if (this.panel.open) { this.panel.toggle(cx); return true; }
      if (b.checked.size) { b.checked = new Set(); return true; }
      if (b.cursor) { b.cursor = null; return true; }
      return false;
    }
    if (k === "cmd-a") { b.checked = new Set(this.lines().map((l) => this.idOf(l))); return true; }
    if (!b.cursor && !b.checked.size) return false;
    if (k === "enter" || k === "f2") { this.beginEdit(cx); return true; }
    if (k === "cmd-enter") { const at = this.at(); if (at) this.openLinked(at.line, at.i, cx); return true; }
    if (k === "space") { this.panel.toggle(cx); return true; }
    if (k === "alt-backspace") { this.setNull(cx); return true; }
    if (k === "backspace" || k === "delete") { this.deleteRows(cx); return true; }
    if (k === "cmd-c") { if (b.checked.size) this.copyChosen("tabs", cx); else this.copyCell(cx); return true; }
    if (k === "cmd-d") { this.duplicate(cx); return true; }
    return false;
  }

  menuAt(event, cx) {
    const b = this.b;
    const at = this.at();
    if (!at) return;
    const { line, i } = at;
    const c = b.columns[i];
    const value = this.cell(line, i).value;
    const link = this.linkOf(i);
    const chosen = this.chosen();
    const n = chosen.length;
    const locked = this.why(b);
    const filter = (op) => (cx) => { b.filters = [...b.filters, value === null || value === undefined ? { column: c.name, op: op === "is" ? "null" : "not null" } : { column: c.name, op, value }]; b.reset = true; this.load(cx); };
    this.app.openMenu(event, [
      { label: "Edit cell", hint: "↵", disabled: Boolean(locked), tooltip: locked, run: (cx) => this.beginEdit(cx) },
      { label: "Set NULL", hint: "⌥⌫", disabled: Boolean(locked) || !c.nullable, run: (cx) => this.setNull(cx) },
      line.ins && { label: "Use the default", run: (cx) => { this.set(line, i, undefined); this.panel.sync(); cx.notify(); } },
      typeof value !== "object" && { label: "Filter by this value", run: filter("is") },
      typeof value !== "object" && { label: "Leave out this value", run: filter("is not") },
      link && typeof value === "string" && { label: `Open ${link.toTable} row`, hint: "⌘↵", run: (cx) => this.openLinked(line, i, cx) },
      { label: "Show row", hint: "space", run: (cx) => { if (!this.panel.open) this.panel.toggle(cx); } },
      null,
      { label: "Copy", hint: "⌘C", run: (cx) => this.copyCell(cx) },
      { label: `Copy ${n > 1 ? "rows" : "row"} as INSERT`, run: (cx) => this.copyChosen("insert", cx) },
      { label: `Copy ${n > 1 ? "rows" : "row"} as CSV`, run: (cx) => this.copyChosen("csv", cx) },
      { label: "Paste rows", hint: "⌘V", disabled: Boolean(locked), run: (cx) => this.paste(cx) },
      null,
      { label: "Insert row", hint: "⌘I", disabled: Boolean(locked), run: (cx) => this.addRow(cx) },
      { label: n > 1 ? `Duplicate ${n} rows` : "Duplicate row", disabled: Boolean(locked), run: (cx) => this.duplicate(cx) },
      { label: chosen.every((l) => l.row && b.pending.deletes[this.idOf(l)]) ? "Keep it after all" : n > 1 ? `Delete ${n} rows` : "Delete row", hint: "⌫", danger: true, disabled: Boolean(locked), run: (cx) => this.deleteRows(cx) },
    ], cx, { width: 220 });
  }

  // ---------------------------------------------------------------- drawing

  sortBy(name, cx) {
    const b = this.b;
    const now = b.sort.length === 1 && b.sort[0].column === name ? b.sort[0] : null;
    b.sort = !now ? [{ column: name, desc: false }] : !now.desc ? [{ column: name, desc: true }] : [];
    b.reset = true;
    b.grid.sy = 0;
    this.load(cx);
  }

  sortMenu(event, cx) {
    const b = this.b;
    const again = (cx) => { b.reset = true; this.load(cx); };
    this.app.openMenu(event, [
      ...b.columns.map((c) => {
        const at = b.sort.findIndex((s) => s.column === c.name);
        const s = b.sort[at];
        return { label: c.name, hint: s ? `${b.sort.length > 1 ? `${at + 1}  ` : ""}${s.desc ? "down" : "up"}` : "", run: (cx) => { b.sort = !s ? [...b.sort, { column: c.name, desc: false }] : !s.desc ? b.sort.map((x) => (x === s ? { ...x, desc: true } : x)) : b.sort.filter((x) => x !== s); again(cx); } };
      }),
      null, { label: "No sorting", disabled: !b.sort.length, run: (cx) => { b.sort = []; again(cx); } },
    ], cx, { width: 220 });
  }

  columnsMenu(event, cx) {
    const b = this.b;
    this.app.openMenu(event, [
      ...b.columns.map((c) => ({ label: c.name, checked: !b.hidden.has(c.name), hint: "", run: (cx) => {
        if (b.hidden.has(c.name)) b.hidden.delete(c.name); else if (b.shown.length > 1) b.hidden.add(c.name);
        this.arrange(b, true);
        b.cursor = null;
        cx.notify();
      } })),
      null, { label: "Show all", disabled: !b.hidden.size, run: (cx) => { b.hidden.clear(); this.arrange(b, true); cx.notify(); } },
    ], cx, { width: 220 });
  }

  /** One filter: its column, its operator and its value, each to click. */
  filterChip(t, f, n) {
    const b = this.b;
    const op = FILTER_OPS.find((o) => o.op === f.op) ?? FILTER_OPS[0];
    const again = (cx) => { b.reset = true; b.grid.sy = 0; this.load(cx); };
    const chip = (id, label, onDown, color) => div().id(id).h(20).px(6).flex().items_center().rounded(5).text_size(11.5).bg(tint(t.foreground, "14")).text_color(color).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); onDown(e, cx); }).child(label);
    const name = `filter-${n}`;
    return h_flex().flex_none().gap(4).items_center()
      .child(chip(`dbx-fc-${n}`, f.column, (e, cx) => this.app.openMenu(e, b.columns.map((c) => ({ label: c.name, checked: c.name === f.column, run: (cx) => { f.column = c.name; if (f.value !== undefined || !op.value) again(cx); cx.notify(); } })), cx), t.foreground))
      .child(chip(`dbx-fo-${n}`, op.label, (e, cx) => this.app.openMenu(e, FILTER_OPS.map((o) => ({ label: o.label, checked: o.op === f.op, run: (cx) => { f.op = o.op; if (f.value !== undefined || !o.value) again(cx); else this.editFilter(f, n, cx); cx.notify(); } })), cx), t.muted))
      .when(op.value && b.typingFilter !== f, (e) => e.child(chip(`dbx-fv-${n}`, f.value === undefined ? "value" : f.value === "" ? "(empty)" : String(f.value).slice(0, 40), (_e, cx) => this.editFilter(f, n, cx), f.value === undefined ? t.dim : t.foreground)))
      .when(op.value && b.typingFilter === f, (e) => e.child(inputBox(t, name, this.app.fields[name].state, { width: 130, focused: true, height: 22 })))
      .child(div().id(`dbx-fx-${n}`).w(16).h(20).flex().items_center().justify_center().text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground)).tooltip("Remove this filter")
        .on_click((_e, cx) => { b.filters = b.filters.filter((x) => x !== f); again(cx); }).child("✕"));
  }

  editFilter(f, n, cx) {
    const b = this.b;
    const take = (cx) => { if (b.typingFilter !== f) return; b.typingFilter = null; const v = this.app.fields[`filter-${n}`].state.value(); if (v !== f.value) { f.value = v; b.reset = true; this.load(cx); } cx.notify(); };
    const state = this.app.fieldInput(`filter-${n}`, f.value ?? "", { submit: (_v, cx) => { take(cx); this.app.handle.focus(); }, blur: (cx) => { if (f.value !== undefined || state.value()) take(cx); } });
    b.typingFilter = f;
    state.focus();
    cx.notify();
  }

  addFilter(event, cx) {
    const b = this.b;
    this.app.openMenu(event, b.columns.map((c) => ({ label: c.name, hint: c.type, run: (cx) => {
      const f = { column: c.name, op: isText(c) && !choicesOf(c) ? "contains" : "is", value: undefined };
      b.filters = [...b.filters, f];
      this.editFilter(f, b.filters.length - 1, cx);
    } })), cx, { width: 240 });
  }

  status(b) {
    if (b.loading) return "Loading…";
    if (b.error) return "";
    const n = b.rows.length, narrowed = b.search || b.filters.length;
    if (b.total === null) return `first ${n} ${narrowed ? "matches" : "rows"}`;
    if (typeof b.total === "object") return `${n} of about ${L.formatCount(b.total.about)} rows`;
    return `${n} of ${b.total} ${narrowed ? "matches" : "rows"}`;
  }

  drawCell(t, line, r, i) {
    const b = this.b;
    const c = b.columns[i];
    const { value, state, mark } = this.cell(line, i);
    const gone = line.row && Boolean(b.pending.deletes[this.idOf(line)]);
    const here = b.cursor && b.cursor.r === r && b.shown[b.cursor.c] === i;
    const plain = value === undefined || value === null || typeof value === "object";
    return {
      text: this.show(value, c) + (mark?.cut ? "…" : ""), strike: gone,
      color: gone ? tint(t.ansi1, "bb") : state === "edit" ? t.ansi3 : value === undefined && !c.nullable && c.default == null && !isAuto(c) ? t.ansi3 : plain || mark?.blob ? t.dim : t.foreground,
      bg: state === "edit" && !gone ? tint(t.ansi3, "26") : null, edge: here ? t.accent : null,
    };
  }

  render(t) {
    const b = this.b;
    if (!b) return div();
    const s = this.app.structure.s;
    // In a split the list takes most of the pane: fewer buttons then, and the row panel in place of the rows.
    const narrow = isNarrow(this.app);
    const lines = b.shown ? this.lines() : [];
    b.grid.rows = lines;
    const why = this.why(b);
    const n = P.counts(b.pending);
    const tool = (id, label, onDown, on = false) => h_flex().id(id).h(26).px(9).gap(5).flex_none().items_center().rounded(6).border_1().border_color(on ? t.accent : t.border).bg(t.background).text_size(12)
      .cursor_pointer().hover((x) => x.bg(t.hover)).on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.commit(cx); onDown(e, cx); }).child(label);
    const error = b.error || s?.error;
    // Above the Save bar, so the rows stay where they are.
    const refused = b.saveError;
    const press = (r, c, e, cx) => {
      if (b.edit) this.commit(cx);
      if (c === -1) return;
      if (e.modifiers?.shift && b.cursor) {
        const [from, to] = [Math.min(b.cursor.r, r), Math.max(b.cursor.r, r)];
        b.checked = new Set(lines.slice(from, to + 1).map((l) => this.idOf(l)));
      } else this.move(r, c ?? b.cursor?.c ?? 0);
      this.app.handle.focus();
      if (c === null && !e.modifiers?.shift && !this.panel.open) this.panel.toggle(cx);
      else if (e.click_count === 2 && !e.modifiers?.shift) this.beginEdit(cx, choicesOf(b.columns[b.shown[c]]) ? e : null);
      cx.notify();
    };
    const grid = drawGrid(t, "dbx-data", b.grid, {
      empty: b.loading ? "Loading…" : "No columns",
      note: b.loading ? "Loading…" : b.search || b.filters.length ? "No row matches." : "No rows yet.",
      head: (c) => { const at = b.sort.find((x) => x.column === b.grid.header[c]); return h_flex().gap(5).items_center().min_w(0).child(div().truncate().child(b.grid.header[c])).when(Boolean(at), (e) => e.child(div().text_size(8).text_color(t.accent).child(at.desc ? "▼" : "▲"))); },
      onHead: (c, cx) => this.sortBy(b.grid.header[c], cx),
      check: why ? null : {
        on: (r) => b.checked.has(this.idOf(lines[r])), all: lines.length > 0 && b.checked.size === lines.length,
        onRow: (r, e, cx) => {
          const id = this.idOf(lines[r]);
          const next = new Set(b.checked);
          if (e.modifiers?.shift && b.lastCheck != null) for (let k = Math.min(b.lastCheck, r); k <= Math.max(b.lastCheck, r); k++) next.add(this.idOf(lines[k]));
          else if (!next.delete(id)) next.add(id);
          b.checked = next;
          b.lastCheck = r;
          cx.notify();
        },
        onAll: (cx) => { b.checked = b.checked.size === lines.length ? new Set() : new Set(lines.map((l) => this.idOf(l))); cx.notify(); },
      },
      mark: (r) => (lines[r].ins ? { text: "+", color: t.ansi2 } : b.pending.deletes[this.idOf(lines[r])] ? { text: "−", color: t.ansi1 } : { text: String(lines[r].i + 1) }),
      rowColor: (r) => (lines[r].ins ? tint(t.ansi2, "1e") : b.pending.deletes[this.idOf(lines[r])] ? tint(t.ansi1, "26") : b.checked.has(this.idOf(lines[r])) ? t.selected : null),
      cell: (r, c) => this.drawCell(t, lines[r], r, b.shown[c]),
      editor: (r, c) => (b.edit && this.lineIs(b.edit.line, lines[r]) && b.edit.i === b.shown[c]
        ? div().w_full().h_full().px(7).flex().items_center().border_1().border_color(t.accent).rounded(4).bg(t.background).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.app.fields.cell.state).h_full().w_full().text_size(11).font_family(mono()).text_color(t.foreground)) : null),
      onCell: press,
      onMenu: (r, c, e, cx) => { this.commit(cx); if (c === -1) return; this.move(r, c ?? b.cursor?.c ?? 0); this.app.handle.focus(); this.menuAt(e, cx); },
      onNear: (cx) => this.load(cx, true),
    });
    this.gridTop = TOOLS_H + WHERE_H + (why ? 48 : 0) + (error ? 34 : 0) + (b.restored ? 48 : 0);
    const footer = b.table.kind === "matview" ? button(t, "dbx-refresh-now", "Refresh now", (cx) => this.app.object.refreshNow(b.conn, b.db, b.table, cx), { kind: "primary" })
      : b.table.kind === "foreign" && !b.allowed ? button(t, "dbx-allow-foreign", "Allow changes", (cx) => { b.allowed = true; cx.notify(); }) : null;
    return v_flex().flex_1().min_h(0).min_w(0)
      .child(h_flex().h(TOOLS_H).flex_none().px(10).gap(8).items_center()
        .child(inputBox(t, "search", this.search, { focused: this.app.typing.search }))
        .children(narrow
          ? [tool("dbx-more", "⋯", (e, cx) => this.app.openMenu(e, [
            { label: "Sort", hint: b.sort.length ? String(b.sort.length) : "", run: (cx) => this.sortMenu({ at: this.app.lastMenuAt }, cx) },
            { label: "Columns", hint: b.hidden.size ? `${b.shown?.length ?? 0} of ${b.columns.length}` : "", run: (cx) => this.columnsMenu({ at: this.app.lastMenuAt }, cx) },
            { label: "Query in SQL", run: (cx) => this.app.queryTable(cx) },
          ], cx, { width: 180 }), b.sort.length > 0 || b.hidden.size > 0)]
          : [
            tool("dbx-sort", b.sort.length ? `Sort ${b.sort.length}` : "Sort", (e, cx) => this.sortMenu(e, cx), b.sort.length > 0),
            tool("dbx-columns", b.hidden.size ? `Columns ${b.shown?.length ?? 0} of ${b.columns.length}` : "Columns", (e, cx) => this.columnsMenu(e, cx), b.hidden.size > 0),
            button(t, "dbx-to-sql", "Query in SQL", (cx) => this.app.queryTable(cx), { tooltip: "Open a SELECT for this table in the SQL tab" }),
          ])
        .when(!why, (e) => e.child(button(t, "dbx-add-row", "+ Row", (cx) => this.addRow(cx), { tooltip: "Insert a row (⌘I)" }))))
      .child(h_flex().h(WHERE_H).flex_none().px(10).gap(10).items_center().border_b(1).border_color(t.border).text_size(11.5)
        .child(h_flex().id("dbx-where").flex_1().min_w(0).gap(10).items_center().overflow_x_scroll()
          .when(b.filters.length > 0, (e) => e.child(div().flex_none().text_color(t.muted).child("Where")))
          .children(b.filters.map((f, k) => this.filterChip(t, f, k)))
          .child(div().id("dbx-add-filter").flex_none().px(4).text_color(t.accent).cursor_pointer().hover((x) => x.text_color(t.foreground)).on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.addFilter(e, cx); }).child("+ Add filter")))
        .child(div().flex_none().text_color(t.dim).child(this.status(b))))
      .when(Boolean(why), (e) => e.child(div().flex_none().px(10).py(7).child(notice(t, why, b.table.kind === "matview" ? t.ansi2 : b.table.kind === "foreign" ? t.ansi3 : t.muted))))
      .when(Boolean(b.restored) && n.all > 0, (e) => e.child(div().flex_none().px(10).py(7).child(notice(t, "The changes you did not save last time are back.", t.ansi3))))
      .when(Boolean(error), (e) => e.child(this.app.errorBar(error, t)))
      .child(h_flex().flex_1().min_h(0).min_w(0).when(!(narrow && this.panel.open), (e) => e.child(grid)).when(this.panel.open, (e) => e.child(this.panel.render(t))))
      .when(Boolean(refused), (e) => e.child(div().flex_none().px(12).py(7).border_t(1).border_color(t.border).text_size(12).text_color(t.ansi1).whitespace_normal().child(refused)))
      .when(n.all > 0 || Boolean(b.info), (e) => e.child(this.saveBar(t, n, b)))
      .when(Boolean(footer), (e) => e.child(h_flex().h(42).flex_none().px(12).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().text_size(11.5).text_color(t.dim).child(b.loading ? "" : plural(b.rows.length, "row"))).child(footer)));
  }

  lineIs(a, b) { return a === b || (a.ins ? a.ins.id === b.ins?.id : Boolean(b.row) && this.idOf(a) === this.idOf(b)); }

  saveBar(t, n, b) { return changesBar(t, this, { title: n.all ? `${plural(n.all, "change")} not saved` : b.info, n, busy: b.saving }); }
}

/** The bar under a view with changes: how many, and what to do with them. */
const isNarrow = (app) => (app.size?.width ?? 1200) / app.zoom() - SIDEBAR_W < 560;
export function changesBar(t, view, { title, n, busy, note = "" }) {
  const narrow = isNarrow(view.app);
  return h_flex().h(42).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border).bg(t.surface)
    .child(div().min_w(0).truncate().text_size(12).font_medium().text_color(n.all ? t.foreground : t.muted).child(title))
    .when(!narrow && n.edited > 0, (e) => e.child(tag(`${n.edited} edited`, t.ansi3, { size: 11 })))
    .when(!narrow && n.added > 0, (e) => e.child(tag(`${n.added} new`, t.ansi2, { size: 11 })))
    .when(!narrow && n.deleted > 0, (e) => e.child(tag(`${n.deleted} deleted`, t.ansi1, { size: 11 })))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(note))
    .when(n.all > 0, (e) => e
      .child(button(t, "dbx-discard", "Discard", (cx) => view.discard(cx), { disabled: busy }))
      .child(button(t, "dbx-review", narrow ? "SQL" : "Review SQL", (cx) => view.review(cx), { disabled: busy }))
      .child(button(t, "dbx-save", busy ? "Saving…" : "Save", (cx) => view.save(cx), { kind: "primary", hint: narrow ? undefined : "⌘S", disabled: busy })));
}
