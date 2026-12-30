// The menus on a connection, a database, a table and the other things in the list, and "+ New".
import { notify, theme } from "herdr";
import { createObjectTemplate, dropSql, emptySql } from "./ddl.js";
import { ENVIRONMENTS } from "./env.js";
import { kindOf } from "./catalog.js";
import { hasRows } from "./tree.js";
import { kindIcon } from "./sidebar.js";

// What "+ New" can make on each engine. A table has its own form; the rest start as SQL to finish.
const NEW = {
  pg: ["table", "view", "matview", "foreign", "type", "function", "procedure", "sequence", "trigger"],
  mysql: ["table", "view", "function", "procedure", "trigger", "event"],
  sqlite: ["table", "view", "virtual", "index", "trigger"],
};

export class Menus {
  constructor(app) { this.app = app; }

  /** A right press on a row of the list. */
  forRow(row, event, cx) {
    if (!row) return;
    if (row.kind === "conn") this.app.openMenu(event, this.conn(row.conn), cx);
    else if (row.kind === "db") this.app.openMenu(event, this.db(row.conn, row.db), cx);
    else if (row.kind === "object") this.app.openMenu(event, this.object(row.conn, row.db, row.object), cx);
    else if (row.kind === "schema") this.app.openMenu(event, this.newItems(row.conn, row.db, row.schema), cx);
  }

  environments(conn) {
    const a = this.app;
    const now = a.guard.env(conn);
    return ENVIRONMENTS.map((e) => ({
      label: e.label, checked: now.key === e.key, run: (cx) => a.info.setEnvironment(conn, e.key, cx),
    })).concat([null, { label: "Guess it from the name", checked: now.guessed, run: (cx) => a.info.setEnvironment(conn, null, cx) }]);
  }

  conn(conn) {
    const a = this.app;
    const file = conn.engine === "sqlite";
    const on = a.guard.editing(conn);
    const db = file ? "main" : a.sel?.connId === conn.id ? a.sel.db : null;
    const blocked = conn.production && !conn.confirmed;
    return [
      { label: "Information", disabled: blocked, run: (cx) => this.information(conn, db ?? conn.auth.database, cx) },
      file && { label: "New query", run: (cx) => { a.selectContext(conn, "main", null, cx); a.showTab("sql", cx); a.editor.focus(); } },
      file && { label: "Show diagram", run: (cx) => { a.selectContext(conn, "main", null, cx); a.showTab("diagram", cx); } },
      null,
      { label: "Environment", hint: a.guard.env(conn).label, run: (cx) => a.openMenu({ at: a.lastMenuAt ?? { x: 40, y: 80 } }, this.environments(conn), cx) },
      { label: on ? "Turn off editing" : "Turn on editing", disabled: blocked, run: (cx) => (on ? a.guard.stop(conn, cx) : a.guard.turnOn(conn, db ?? conn.auth.database, cx)) },
      null,
      !file && { label: conn.saved ? "Edit connection" : "Sign in as another user", run: (cx) => a.openSignin(conn, cx) },
      { label: "Refresh", disabled: blocked || !conn.running, run: (cx) => this.reloadConn(conn, cx) },
      { label: "Disconnect", disabled: !a.open[conn.id], run: (cx) => this.disconnect(conn, cx) },
      file && a.droppedSqlite?.includes(conn.path) && { label: "Remove from Herdr", danger: true, tooltip: "The file itself stays", run: (cx) => a.forgetSqlite(conn, cx) },
      conn.saved && { label: "Remove from Herdr", danger: true, tooltip: "The database itself stays", run: (cx) => { a.openConn(conn, cx); a.removeConn(cx); } },
    ].filter((x) => x !== false);
  }

  db(conn, db) {
    const a = this.app;
    const on = a.guard.editing(conn);
    const pick = (cx) => a.selectContext(conn, db, null, cx);
    return [
      { label: "Information", run: (cx) => this.information(conn, db, cx) },
      { label: "New query", run: (cx) => { pick(cx); a.showTab("sql", cx); a.editor.focus(); } },
      { label: "Show diagram", run: (cx) => { pick(cx); a.showTab("diagram", cx); } },
      null,
      { label: "Environment", hint: a.guard.env(conn).label, run: (cx) => a.openMenu({ at: a.lastMenuAt ?? { x: 40, y: 80 } }, this.environments(conn), cx) },
      { label: on ? "Turn off editing" : "Turn on editing", run: (cx) => (on ? a.guard.stop(conn, cx) : a.guard.turnOn(conn, db, cx)) },
      null,
      { label: "Import SQL file", run: (cx) => { pick(cx); a.transfer.importSqlFile(conn, db, cx); } },
      { label: "Refresh", run: (cx) => { a.open[conn.id].dbs[db] ??= { expanded: true }; a.changed(conn, db, cx); } },
      null,
      { label: "Disconnect", run: (cx) => this.disconnect(conn, cx) },
    ];
  }

  object(conn, db, o) {
    const a = this.app;
    const one = kindOf(o.kind)?.one ?? o.kind;
    const sel = { connId: conn.id, db, table: o };
    const open = (tab) => (cx) => a.openTable(sel, cx, { tab });
    const canDrop = a.guard.rules(conn).drop !== "blocked" && !a.guard.isProtected(conn, db, o);
    const why = a.guard.isProtected(conn, db, o) ? "This table is protected" : "Not possible here: drop and empty are blocked for this database";
    return [
      { label: "Open", run: open(null) },
      hasRows(o) && { label: "Information", run: open("info") },
      o.kind === "table" && { label: "Show in diagram", run: open("diagram") },
      { label: o.kind === "table" ? "Copy CREATE TABLE" : "Copy definition", run: (cx) => a.object.copyCreate(conn, db, o, cx) },
      { label: "Copy name", run: (cx) => a.copy(o.name, cx) },
      null,
      !["trigger", "index", "extension"].includes(o.kind) && { label: "Rename", run: (cx) => a.structure.askRename(conn, db, o, cx) },
      o.kind === "table" && { label: "Duplicate table", run: (cx) => a.structure.askDuplicate(conn, db, o, cx) },
      o.kind === "table" && { label: "Import CSV", run: (cx) => { a.openTable(sel, cx, { tab: "data" }); a.transfer.importCsv(sel, cx); } },
      hasRows(o) && { label: "Export as CSV, JSON or SQL", run: (cx) => a.transfer.askExport(sel, cx) },
      o.kind === "matview" && { label: "Refresh now", run: (cx) => a.object.refreshNow(conn, db, o, cx) },
      null,
      o.kind === "table" && { label: "Empty table", danger: true, disabled: !canDrop, tooltip: canDrop ? "" : why, run: (cx) => this.empty(conn, db, o, cx) },
      { label: `Drop ${one}`, danger: true, disabled: !canDrop, tooltip: canDrop ? "" : why, run: (cx) => this.drop(conn, db, o, cx) },
    ].filter((x) => x !== false);
  }

  newItems(conn, db, schema) {
    const t = theme();
    return NEW[conn.engine].map((kind) => ({
      label: kindOf(kind).one.replace(/^./, (c) => c.toUpperCase()), icon: () => kindIcon(t, kind),
      run: (cx) => {
        if (kind === "table") this.app.structure.newTable(conn, db, schema, cx);
        else this.app.openSql(conn, db, createObjectTemplate(conn.engine, kind, schema), cx);
      },
    }));
  }

  newObject(event, cx) {
    const a = this.app;
    const conn = a.here();
    if (!conn || !a.sel.db) return;
    const schema = a.sel.table?.schema || (conn.engine === "pg" ? "public" : "");
    a.openMenu(event, this.newItems(conn, a.sel.db, schema), cx);
  }

  information(conn, db, cx) { this.app.selectContext(conn, db, null, cx); this.app.showTab("info", cx); }

  reloadConn(conn, cx) {
    const a = this.app;
    const cs = a.open[conn.id];
    if (!cs) { a.toggleConn(conn, cx); return; }
    a.loadDatabases(conn, cx);
    for (const [db, ds] of Object.entries(cs.dbs)) if (ds.items) a.loadItems(conn, db, cx);
  }

  /** Folds the connection up and forgets what was read. Nothing stays open anyway: every query is its own session. */
  disconnect(conn, cx) {
    const a = this.app;
    a.guard.on.delete(conn.id);
    if (a.sel?.connId === conn.id) { a.rows.leave(cx); a.sel = null; }
    delete a.open[conn.id];
    conn.confirmed = false;
    cx.notify();
  }

  // ---------------------------------------------------------------- drop and empty

  drop(conn, db, o, cx) {
    const a = this.app;
    const one = kindOf(o.kind)?.one ?? "object";
    const out = dropSql(conn.engine, o, { rows: o.estRows ?? null });
    a.guard.run({
      conn, db, scripts: [out.sql], action: { type: "drop", table: o },
      review: { title: `Drop the ${one} ${o.name}?`, confirm: `Drop ${one}`, danger: true, always: true, ...out },
      done: (_o, cx) => {
        a.rows.forget(conn, db, o);
        if (a.sel?.connId === conn.id && a.sel.db === db && a.sel.table?.name === o.name && a.sel.table.kind === o.kind) a.closeObject(cx);
        a.changed(conn, db, cx);
        notify({ title: `${o.name} is dropped`, level: "success", timeout: 2500 });
      },
    }, cx);
  }

  empty(conn, db, o, cx) {
    const a = this.app;
    const out = emptySql(conn.engine, o, o.estRows ?? undefined);
    a.guard.run({
      conn, db, scripts: [out.sql], action: { type: "empty", table: o },
      review: { title: `Delete all rows of ${o.name}?`, confirm: "Empty table", danger: true, always: true, ...out },
      done: (_o, cx) => {
        a.rows.forget(conn, db, o);
        a.changed(conn, db, cx);
        if (a.sel?.table?.name === o.name) a.reload(cx);
        notify({ title: `${o.name} is empty`, level: "success", timeout: 2500 });
      },
    }, cx);
  }
}
