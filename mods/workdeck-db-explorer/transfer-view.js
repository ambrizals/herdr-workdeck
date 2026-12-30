// Rows to a file and back: CSV, JSON and SQL.
import { appHome, exec, notify, pickFiles, pickFolder, readTextFile, spaces, writeTextFile } from "herdr";
import * as L from "./logic.js";
import { parseRows2, rowKey, rowsSql2 } from "./edit.js";
import { importScripts, toCsv, toInsert, toJson } from "./transfer.js";
import { readCsv } from "./csv-parts.js";
import { effectsOf } from "./env.js";
import { messageOf, readSql } from "./connect.js";
import { button, checkbox, dialog, div, field, h_flex, inputBox, mono, notice, plural, segments, v_flex } from "./ui.js";

// Herdr stops a script that runs longer than about 50 ms at a time, so rows are read about this many letters at a time.
const PART = 120_000;
const bytesOf = (s) => { let n = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); n += c < 0x80 ? 1 : c < 0x800 ? 2 : 3; } return n; };

export class Transfer {
  constructor(app) { this.app = app; }

  // ---------------------------------------------------------------- export

  projectFolder(conn) {
    if (conn.folder) return conn.folder;
    try { return spaces().find((s) => s.active && !s.machine)?.folder ?? null; } catch { return null; }
  }

  askExport(sel, cx) {
    const a = this.app;
    const conn = a.conn(sel.connId);
    const o = sel.table;
    const b = a.rows.b;
    const open = b && b.key === a.rows.keyOf(conn, sel.db, o);
    const narrowed = open && (b.search || b.filters.length);
    const x = { format: "csv", only: Boolean(narrowed), folder: this.projectFolder(conn), done: 0, busy: false, error: null, stop: false };
    const nameOf = () => `${o.name}.${x.format}`;
    const name = a.fieldInput("export-name", nameOf());
    const go = (cx) => {
      if (x.busy || !x.folder || !name.value().trim()) return;
      if (name.value().includes("/")) { x.error = "The file name can't hold a slash."; cx.notify(); return; }
      this.export(sel, x, name.value().trim(), x.only && narrowed ? { search: b.search, filters: b.filters, sort: b.sort } : { sort: open ? b.sort : [] }, cx);
    };
    a.openDialog({
      id: "dbx-export", enter: go, primary: go, closed: () => { x.stop = true; },
      render: (t, size) => dialog(t, "dbx-export", size, { width: 460 }, [v_flex().p(16).gap(12)
        .child(div().text_size(14).font_semibold().child(`Export ${o.name}`))
        .child(h_flex().child(segments(t, "dbx-xf", [["csv", "CSV"], ["json", "JSON"], ["sql", "SQL"]], x.format, (k, cx) => { const old = nameOf(); x.format = k; if (name.value() === old) name.set_value(nameOf()); cx.notify(); })))
        .child(field(t, "File name", "", h_flex().child(inputBox(t, "export-name", name, { focused: a.typing["export-name"], code: true }))))
        .child(field(t, "Folder", "", h_flex().gap(8).items_center().child(div().flex_1().min_w(0).truncate().text_size(12).text_color(x.folder ? t.foreground : t.dim).tooltip(x.folder ?? "").child(x.folder ? L.shortFolder(x.folder) : "Choose where to put it"))
          .child(button(t, "dbx-xfolder", "Choose…", (cx) => cx.spawn(async (cx) => { const f = await pickFolder({ prompt: "Put the file here" }).catch(() => null); if (f) x.folder = f; cx.notify(); })))))
        .when(Boolean(narrowed), (e) => e.child(h_flex().gap(8).items_center().text_size(12).child(checkbox(t, "dbx-xonly", x.only, (cx) => { x.only = !x.only; cx.notify(); })).child("Only the rows that match the search and filters")))
        .when(Boolean(x.error), (e) => e.child(notice(t, x.error, t.ansi1)))
        .child(h_flex().gap(8).items_center().child(div().flex_1().text_size(11.5).text_color(t.muted).child(x.busy ? `${plural(x.done, "row")} so far…` : ""))
          .child(button(t, "dbx-xno", x.busy ? "Stop" : "Cancel", (cx) => a.closeDialog(cx))).child(button(t, "dbx-xyes", x.busy ? "Exporting…" : "Export", go, { kind: "primary", disabled: x.busy || !x.folder })))]),
    }, cx);
  }

  /** Reads the table in parts and adds each to the file, so a large table does not have to fit in memory. */
  export(sel, x, name, options, cx) {
    const a = this.app;
    const conn = a.conn(sel.connId);
    const o = sel.table;
    const path = `${x.folder}/${name}`;
    const temp = `${appHome()}/data/workdeck-db-explorer/export-${Date.now().toString(36)}`;
    Object.assign(x, { busy: true, error: null, done: 0, stop: false });
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const there = await exec("test", ["-e", path]);
        if (there.code === 0) throw new Error(`${name} is already in that folder. Choose another name.`);
        await exec("mkdir", ["-p", temp]);
        const columns = L.parseColumns(conn.engine, await readSql(conn, sel.db, L.columnsSql(conn.engine, sel.db, o)));
        const keys = ["table"].includes(o.kind) ? rowKey(columns, L.parseIndexes(conn.engine, await readSql(conn, sel.db, L.indexesSql(conn.engine, sel.db, o)))) : null;
        // Without a key the order of the rows is not sure, so parts could overlap: everything in one go then.
        let limit = keys ? 50 : 100_000;
        let blobs = false;
        for (let offset = 0, part = 0; ; part++) {
          const out = await readSql(conn, sel.db, rowsSql2(conn.engine, o, columns, { ...options, key: keys, full: true, limit: limit + (keys ? 0 : 1), offset }));
          // The output of one command is cut at a limit. Take fewer rows at a time then.
          if (out.length > L.OUTPUT_LIMIT / 4 && bytesOf(out) >= L.OUTPUT_LIMIT * 0.99) {
            if (!keys || limit <= 1) throw new Error(keys ? "One row is too large to export." : "This table is too large to export without a primary key.");
            limit = Math.max(1, Math.floor(limit / 4));
            part--;
            continue;
          }
          const r = parseRows2(conn.engine, out, columns);
          if (!keys && r.rows.length > limit) throw new Error("This table is too large to export without a primary key.");
          blobs ||= r.marks.some((m) => Object.values(m ?? {}).some((c) => c.blob));
          if (blobs && x.format === "sql") throw new Error("This table holds binary values, which SQL export can't write yet.");
          const last = r.rows.length < limit;
          await writeTextFile(`${temp}/${part}`, this.part(x.format, conn, o, columns, r.rows, part === 0, last), null);
          await exec("sh", ["-c", 'cat "$1" >> "$2" && rm -f "$1"', "sh", `${temp}/${part}`, `${temp}/all`]).then((q) => { if (q.code !== 0) throw new Error(q.stderr.trim()); });
          x.done += r.rows.length;
          offset += r.rows.length;
          if (x.stop) throw new Error("stopped");
          cx.notify();
          if (last) break;
          if (keys) limit = Math.max(1, Math.min(limit * 3, 2000, Math.round((r.rows.length * PART) / Math.max(1, out.length))));
          await cx.sleep(1);
        }
        // mv -n never writes over a file that came in between.
        const moved = await exec("sh", ["-c", 'mv -n "$1" "$2" && [ ! -e "$1" ]', "sh", `${temp}/all`, path]);
        if (moved.code !== 0) throw new Error(moved.stderr.trim() || "Could not put the file there.");
        a.dialog = null;
        notify({ title: `Exported ${plural(x.done, "row")}`, body: `${L.shortFolder(path)}${blobs ? ". Binary values are only shown as their size." : ""}`, level: "success", timeout: 6000 });
      } catch (e) {
        if (!x.stop) x.error = messageOf(e); else notify({ title: "Export stopped", body: "No file was made.", level: "info", timeout: 2500 });
      }
      await exec("rm", ["-rf", temp]).catch(() => {});
      x.busy = false;
      cx.notify();
    });
  }

  part(format, conn, o, columns, rows, first, last) {
    if (format === "csv") {
      const text = toCsv(columns.map((c) => c.name), rows).replace(/\n?$/, "\n");
      if (first) return text;
      // The line with the names is only in the first part.
      return rows.length ? text.slice(toCsv(columns.map((c) => c.name), []).replace(/\n?$/, "\n").length) : "";
    }
    if (format === "json") {
      const inner = toJson(columns, rows).trim().replace(/^\[/, "").replace(/\]$/, "").replace(/\s+$/, "");
      return `${first ? "[" : rows.length ? "," : ""}${inner}${last ? "\n]\n" : ""}`;
    }
    return rows.length ? `${toInsert(conn.engine, o, columns, rows).trimEnd()}\n` : "";
  }

  // ---------------------------------------------------------------- import

  importCsv(sel, cx) {
    const a = this.app;
    const conn = a.conn(sel.connId);
    const why = a.guard.isProtected(conn, sel.db, sel.table) ? "You protected this table." : "";
    if (why) { notify({ title: `${sel.table.name} is read-only`, body: why, level: "info" }); return; }
    cx.spawn(async (cx) => {
      try {
        const files = await pickFiles({ prompt: "Choose a CSV file", multiple: false });
        if (files?.length) await this.previewCsv(sel, files[0], cx);
      } catch (e) { notify({ title: "Could not read the file", body: messageOf(e), level: "error" }); }
      cx.notify();
    });
  }

  async previewCsv(sel, path, cx) {
    const a = this.app;
    const conn = a.conn(sel.connId);
    const o = sel.table;
    const text = await readTextFile(path);
    if (text === null) throw new Error("The file is not there.");
    const columns = L.parseColumns(conn.engine, await readSql(conn, sel.db, L.columnsSql(conn.engine, sel.db, o))).filter((c) => !c.generated);
    const x = { header: true, busy: false, done: 0, error: null };
    const read = async (cx) => {
      const csv = await readCsv(text, { header: x.header }, () => cx.sleep(1));
      x.csv = csv;
      const free = [...columns];
      x.map = csv.header.map((h, i) => {
        const at = x.header ? free.findIndex((c) => c.name.toLowerCase() === h.trim().toLowerCase()) : i < free.length ? i : -1;
        return at < 0 ? null : x.header ? free.splice(at, 1)[0] : columns[at];
      });
    };
    await read(cx);
    const go = (cx) => {
      if (x.busy) return;
      // Part of the file is in the table: go on after it, or look first when that is not sure.
      if (x.outcome?.state === "unsure") { a.dialog = null; a.guard.loadAgain(x.job, cx); return; }
      if (x.outcome?.done) { a.guard.run(x.job, cx); return; }
      const used = x.map.map((c, i) => [c, i]).filter(([c]) => c);
      if (!used.length) return;
      const mine = a.dialog;
      const parts = [];
      const upTo = (n) => parts.slice(0, n).reduce((s, p) => s + p.rows, 0);
      x.busy = true;
      x.error = null;
      cx.notify();
      cx.spawn(async (cx) => {
        try {
          // In pieces: a large file would keep the window from drawing.
          for (const p of importScripts(conn.engine, o, used.map(([c]) => c), x.csv.rows.map((row) => used.map(([, i]) => row[i] ?? null)), { maxLength: 60_000 })) { parts.push(p); await cx.sleep(1); }
        } catch (e) { x.busy = false; x.error = messageOf(e); cx.notify(); return; }
        x.busy = false;
        x.job = {
          conn, db: sel.db, scripts: parts.map((p) => p.sql), action: { type: "rows", table: o },
          review: { title: `Import ${plural(x.csv.rows.length, "row")} into ${o.name}?`, confirm: "Import" },
          started: () => { a.dialog = mine; x.busy = true; x.error = null; },
          progress: (n) => { x.done = upTo(n); },
          done: (_x, cx) => { x.busy = false; a.dialog = null; a.changed(conn, sel.db, cx); if (a.sel?.table?.name === o.name) a.reload(cx); notify({ title: `Imported ${plural(x.csv.rows.length, "row")} into ${o.name}`, level: "success" }); },
          failed: (out, cx) => {
            x.busy = false;
            a.dialog = mine;
            x.outcome = out;
            const all = x.csv.rows.length, next = upTo(out.done + 1);
            x.error = out.state === "unsure" ? `Not sure it was saved. ${x.done ? `Rows 1 to ${x.done} are in the table. ` : ""}Rows ${x.done + 1} to ${next} may be${next < all ? `, rows ${next + 1} to ${all} are not` : ""}. ${out.text}`
              : x.done ? `Rows 1 to ${x.done} of the file are in the table, rows ${x.done + 1} to ${all} are not. ${out.text.replace(/^.*?(is|are) not\. /, "")}` : `Nothing was imported. ${out.text}`;
            if (x.done) a.reload(cx);
          },
        };
        if (a.dialog === mine) a.guard.run(x.job, cx);
        cx.notify();
      });
    };
    a.openDialog({
      id: "dbx-import", primary: go,
      render: (t, size) => {
        const n = x.map.filter(Boolean).length;
        const w = Math.max(90, Math.min(170, 640 / Math.max(1, x.csv.header.length)));
        const missing = columns.filter((c) => !c.nullable && c.default == null && !/auto_increment|identity|rowid/i.test(c.extra) && !x.map.includes(c));
        return dialog(t, "dbx-import", size, { width: 700 }, [v_flex().p(16).gap(12).min_h(0)
          .child(div().text_size(14).font_semibold().child(`Import into ${o.name}`))
          .child(div().text_size(12).text_color(t.muted).child(`${path.split("/").at(-1)}: ${plural(x.csv.rows.length, "row")}, ${plural(x.csv.header.length, "column")}. Click a column to say where it goes. Empty cells become NULL.`))
          .child(div().id("dbx-import-table").flex_none().rounded(8).border_1().border_color(t.border).overflow_x_scroll().font_family(mono()).text_size(11).child(v_flex()
            .child(h_flex().bg(t.raised).children(x.csv.header.map((h, i) => div().id(`dbx-im-${i}`).w(w).flex_none().px(8).py(5).cursor_pointer().hover((s) => s.bg(t.hover))
              .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); if (x.outcome?.done || x.outcome?.state === "unsure") return; a.openMenu(e, [...columns.map((c) => ({ label: c.name, hint: c.type, checked: x.map[i] === c, run: (cx) => { x.map = x.map.map((m, k) => (k === i ? c : m === c ? null : m)); cx.notify(); } })), null, { label: "Leave out", checked: !x.map[i], run: (cx) => { x.map[i] = null; cx.notify(); } }], cx); })
              .child(div().truncate().text_color(t.muted).child(x.header ? h : `Column ${i + 1}`)).child(div().truncate().text_color(x.map[i] ? t.accent : t.dim).child(x.map[i] ? `→ ${x.map[i].name}` : "left out")))))
            .children(x.csv.rows.slice(0, 7).map((row) => h_flex().h(24).border_t(1).border_color(t.border).children(x.csv.header.map((_h, i) => div().w(w).flex_none().px(8).truncate().text_color(row[i] == null ? t.dim : x.map[i] ? t.foreground : t.dim).child(row[i] == null ? "NULL" : String(row[i]).replace(/\s+/g, " ") || " ")))))))
          .child(h_flex().gap(8).items_center().text_size(12).child(checkbox(t, "dbx-im-head", x.header, (cx) => { if (x.busy || x.outcome?.done) return; x.header = !x.header; cx.spawn(async (cx) => { x.busy = true; await read(cx); x.busy = false; cx.notify(); }); })).child("The first line holds the names of the columns"))
          .children(x.csv.problems.slice(0, 2).map((p) => notice(t, typeof p === "string" ? p : p.text ?? JSON.stringify(p), t.ansi3)))
          .when(missing.length > 0, (e) => e.child(notice(t, `${missing.map((c) => c.name).join(", ")} can't be empty and ${missing.length === 1 ? "gets" : "get"} nothing from this file.`, t.ansi3)))
          .when(Boolean(x.error), (e) => e.child(notice(t, x.error, t.ansi1)))
          .child(h_flex().gap(8).items_center().child(div().flex_1().text_size(11.5).text_color(t.muted).child(x.busy ? `${plural(x.done, "row")} so far…` : ""))
            .child(button(t, "dbx-im-no", "Cancel", (cx) => a.closeDialog(cx), { disabled: x.busy })).child(button(t, "dbx-im-yes", x.busy ? "Working…" : x.outcome?.state === "unsure" ? "Look at the table" : x.outcome?.done ? `Import the other ${plural(x.csv.rows.length - x.done, "row")}` : `Import ${plural(x.csv.rows.length, "row")}`, go, { kind: "primary", disabled: x.busy || !n || !x.csv.rows.length })))]);
      },
    }, cx);
  }

  importSqlFile(conn, db, cx) {
    cx.spawn(async (cx) => {
      try {
        const files = await pickFiles({ prompt: "Choose a SQL file", multiple: false });
        if (files?.length) this.runSqlFile(conn, db, files[0], (await readTextFile(files[0])) ?? "", cx);
      } catch (e) { notify({ title: "Could not read the file", body: messageOf(e), level: "error" }); }
      cx.notify();
    });
  }

  runSqlFile(conn, db, path, sql, cx) {
    const a = this.app;
    if (!sql.trim()) { notify({ title: "The file is empty", level: "info" }); return; }
    const fx = effectsOf(sql, conn.engine);
    a.guard.run({
      conn, db, scripts: [sql], check: false, action: { type: "sql", sql },
      review: {
        title: `Run ${path.split("/").at(-1)} on this database?`, confirm: "Run the file", always: true, danger: fx.drops || fx.empties, atomic: conn.engine === "pg",
        warnings: fx.drops || fx.empties ? [{ tone: "danger", title: fx.drops ? "The file removes things from the database" : "The file deletes all rows of a table", text: "This can't be undone." }] : [],
      },
      done: (_x, cx) => { a.changed(conn, db, cx); if (a.sel?.table) a.reload(cx); notify({ title: `${path.split("/").at(-1)} ran to its end`, level: "success" }); },
    }, cx);
  }
}
