// The list of databases and what is in them, at the left.
import { v_virtual_list } from "gpui-base";
import * as L from "./logic.js";
import { groupCatalog, kindOf } from "./catalog.js";
import { buildTree } from "./tree.js";
import { div, dot, h_flex, inputBox, letterIcon, Scrollbar, svg, tag, tint, v_flex } from "./ui.js";

const ROW_H = 25;
export const SIDEBAR_W = 300;

export const kindColor = (t, color) => ({ blue: "#4f7fe8", teal: "#1f9d8a", green: "#2f9e64", orange: "#e8803f", purple: "#8b6cf0", amber: "#b98222", grey: "#5d6664" }[color] ?? t.muted);
export const kindIcon = (t, kind, size = 15) => { const k = kindOf(kind); return letterIcon(k?.letter ?? "?", kindColor(t, k?.color), size); };

export class Sidebar {
  constructor(app) {
    this.app = app;
    this.index = new Map();
    this.groups = new WeakMap(); // the grouped catalog of each list of items, for the filter it was made with
  }

  group(items, engine, filter) {
    const old = this.groups.get(items);
    if (old?.filter === filter) return old.out;
    const out = groupCatalog(items, engine, filter);
    this.groups.set(items, { filter, out });
    return out;
  }

  /** What shows right under an open connection. */
  extra(conn, cs) {
    const rows = [];
    if (conn.engine === "sqlite") {
      if (this.app.droppedSqlite?.includes(conn.path)) rows.push({ kind: "forget", key: `f/${conn.id}`, depth: 1, conn, text: "Dropped on the sidebar. Click to remove it from the list." });
      return { rows };
    }
    if (conn.production && !conn.confirmed) {
      const guessed = this.app.guard.env(conn).guessed;
      rows.push({ kind: "confirm", key: `p/${conn.id}`, depth: 1, text: `${guessed ? "Looks like production" : "Production"}. Click to connect (read-only).`, conn });
      return { rows, stop: true };
    }
    if (!conn.running) {
      rows.push(cs?.loading
        ? { kind: "note", key: `s/${conn.id}`, depth: 1, text: "Starting…" }
        : { kind: "start", key: `s/${conn.id}`, depth: 1, text: "Stopped. Click to start it (docker start).", conn });
      return { rows };
    }
    const refused = cs?.error && L.isAuthError(cs.error);
    // How to sign in is on the information page and in the menu; it takes a line here only when it needs attention.
    if (refused || (cs.error && !cs.databases)) rows.push({ kind: "signin", key: `g/${conn.id}`, depth: 1, conn, tone: "error", text: conn.saved ? "Click to edit the connection." : "Sign in as another user…" });
    return { rows };
  }

  rows() {
    const a = this.app;
    return buildTree(a.conns, a.open, {
      filter: a.filter, showSystem: a.showSystem, pinned: a.scope?.project ?? null, folds: a.folds,
      group: (items, engine, filter) => this.group(items, engine, filter), extra: (conn, cs) => this.extra(conn, cs),
    });
  }

  row(row, t) {
    const a = this.app;
    const sel = a.sel;
    const base = h_flex().id(row.key).w_full().h(ROW_H).flex_none().pr(8).gap(6).items_center().rounded(5).text_size(12);
    const chevron = (open) => div().w(10).flex_none().text_size(10).text_color(t.dim).child(open ? "▾" : "▸");
    const press = (e) => e.cursor_pointer().hover((s) => s.bg(t.hover));
    const quiet = (text) => div().flex_none().text_size(10).text_color(t.dim).child(text);
    if (row.kind === "section") {
      return base.pl(8).pt(8).border_t(1).border_color(t.border).rounded(0)
        .child(div().flex_none().text_size(10.5).font_semibold().text_color(t.muted).child(row.text.toUpperCase()));
    }
    if (row.kind === "project") {
      const color = row.pinned ? t.accent : t.dim;
      return base.pl(8).pt(4).tooltip(row.pinned ? "The project you work in" : "")
        .child(div().flex_none().text_size(10).font_semibold().text_color(color).child(row.project.toUpperCase()))
        .child(div().flex_1().min_w(0).truncate().text_size(10).text_color(color).child(L.shortFolder(row.folder)))
        .when(Boolean(row.pinned), (e) => e.child(div().flex_none().px(5).rounded(3).text_size(9).border_1().border_color(t.accent).text_color(t.accent).child("this project")));
    }
    if (["note", "start", "confirm", "signin", "forget"].includes(row.kind)) {
      const color = row.kind === "start" ? t.accent : row.kind === "confirm" || row.tone === "error" ? t.ansi1 : t.dim;
      const e = base.pl(14 + row.depth * 14).text_size(11).text_color(color).tooltip(row.text).child(div().min_w(0).truncate().child(row.text));
      return row.kind === "note" ? e : press(e);
    }
    if (row.kind === "conn") {
      const c = row.conn;
      const env = a.guard.env(c);
      const color = a.guard.envColor(t, c);
      const reads = c.saved || c.engine === "sqlite" ? "" : ` · reads as ${L.signedInAs(c)}${c.auth.read ? `, changes as ${c.auth.user}` : ""}`;
      return press(base).pl(8)
        .when(Boolean(row.pinned), (e) => e.pl(6).border_l(2).border_color(t.accent).rounded_l(0))
        .when(sel?.connId === c.id && !sel?.table && (c.engine === "sqlite" || !sel?.db), (e) => e.bg(t.selected))
        .child(chevron(row.expanded))
        .child(dot(!c.running ? t.dim : env.key === "local" ? t.done : color))
        .tooltip(`${c.name && c.name !== c.id && !c.saved ? `${c.id} · ` : ""}${c.image}${reads} · ${env.label}${env.guessed ? " (guessed)" : ""}`)
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(c.running ? t.foreground : t.muted).child(c.name ?? c.id))
        .child(tag(env.short, color, { size: 8.5 }))
        .child(this.engineBadge(c, t));
    }
    if (row.kind === "db") {
      const active = sel?.connId === row.conn.id && sel?.db === row.db && !sel?.table;
      return press(base).pl(22).when(active, (e) => e.bg(t.selected))
        .child(chevron(row.expanded))
        .child(div().flex_1().min_w(0).truncate().text_color(row.system ? t.muted : t.foreground).child(row.db))
        .child(quiet("database"));
    }
    if (row.kind === "schema") {
      return press(base).pl(10 + row.depth * 12).child(chevron(row.expanded))
        .child(div().flex_1().min_w(0).truncate().child(row.schema)).child(quiet("schema"));
    }
    if (row.kind === "group") {
      return press(base).pl(10 + row.depth * 12).child(chevron(row.expanded))
        .child(div().flex_1().min_w(0).truncate().font_medium().child(row.label)).child(quiet(String(row.count)));
    }
    const o = row.object;
    const active = sel?.connId === row.conn.id && sel?.db === row.db && sel?.table?.kind === o.kind && sel.table.name === o.name && sel.table.schema === o.schema && (sel.table.args ?? "") === (o.args ?? "") && (sel.table.table ?? "") === (o.table ?? "");
    const pending = a.rows.pendingCount(row.conn, row.db, o);
    const facts = o.partitions ? `${o.partitions} parts` : o.tag ? o.tag : o.kind === "table" && o.estRows != null && o.estRows >= 0 ? L.formatCount(o.estRows) : o.kind === "trigger" || o.kind === "index" ? o.table ?? "" : "";
    return press(base).pl(10 + row.depth * 12).when(active, (e) => e.bg(t.selected))
      .when(Boolean(o.comment || o.detail), (e) => e.tooltip([o.comment, o.detail].filter(Boolean).join(" · ")))
      .child(kindIcon(t, o.kind))
      .child(div().flex_1().min_w(0).truncate().text_color(active ? t.foreground : t.muted).child(o.kind === "function" && o.args ? `${o.name}(${o.args})` : o.name))
      .when(a.guard.isProtected(row.conn, row.db, o), (e) => e.child(quiet("protected")))
      .when(pending > 0, (e) => e.child(dot(t.ansi3, 6)))
      .when(Boolean(facts), (e) => e.child(div().flex_none().max_w(90).truncate().text_size(10).text_color(t.dim).child(facts)));
  }

  engineBadge(conn, t) {
    const label = conn.engine === "pg" ? "postgres" : conn.engine === "sqlite" ? "sqlite" : /maria/i.test(conn.image) ? "mariadb" : "mysql";
    return div().flex_none().px(5).rounded(3).text_size(9).bg(tint(t.foreground, "14")).text_color(t.muted).child(label);
  }

  render(t, busy) {
    const a = this.app;
    const rows = this.rows();
    this.index = new Map(rows.map((r) => [r.key, r]));
    const icon = svg("mods/workdeck-db-explorer/refresh.svg").size(14).flex_none().text_color(t.muted);
    const servers = a.conns.filter((c) => !c.saved && c.engine !== "sqlite");
    const canNew = Boolean(a.sel?.db);
    const problem = (text) => div().flex_none().px(12).py(6).text_size(11).text_color(t.ansi1).child(text);
    return v_flex().w(SIDEBAR_W).flex_none().h_full().min_h(0).bg(t.chrome).border_r(1).border_color(t.border)
      .on_drop((event, cx) => a.dropSqlite(event.paths, cx))
      .when(!a.inBar(), (e) => e.child(h_flex().h(42).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("DB Explorer"))
        .child(div().text_size(11).text_color(t.dim).tooltip("Containers that run, of all database containers").child(`${servers.filter((c) => c.running).length}/${servers.length} running`))
        .child(div().flex_1())
        .child(div().id("dbx-system").h(22).px(6).flex().items_center().rounded(5).text_size(10).cursor_pointer()
          .text_color(a.showSystem ? t.foreground : t.dim).hover((s) => s.bg(t.hover))
          .tooltip(a.showSystem ? "Hide system databases" : "Show system databases").on_click((_e, cx) => a.toggleSystem(cx)).child("sys"))
        .child(div().id("dbx-add").w(24).h(24).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer().text_size(16).text_color(t.muted)
          .hover((s) => s.bg(t.hover)).tooltip("Add connection").on_click((_e, cx) => a.openConn(null, cx)).child("+"))
        .child(div().id("dbx-refresh").w(24).h(24).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
          .hover((s) => s.bg(t.hover)).tooltip("Load again").on_click((_e, cx) => a.refresh(cx)).child(busy ? icon.spin(900) : icon))))
      .when(Boolean(a.target?.remote), (e) => e.child(a.targetBanner(t)))
      .when(Boolean(a.scope?.none) && !a.scope?.hidden, (e) => e.child(a.scopeBanner(t)))
      .child(h_flex().flex_none().px(8).py(6).border_b(1).border_color(t.border).child(inputBox(t, "filter", a.filterInput, { focused: a.typing.filter })))
      .children([a.connsError, a.savedError, a.sqliteError, a.guard.error].filter(Boolean).map(problem))
      .when(!a.connsError && a.discovering && !a.conns.length, (e) => e.child(div().flex_none().p(12).text_size(11).text_color(t.dim).child("Looking for database containers and SQLite files…")))
      .child(div().flex_1().min_h(0).relative().px(6).py(4)
        .child(v_virtual_list("dbx-tree", rows.length, ROW_H, (i) => rows[i]?.key ?? String(i),
          (range) => rows.slice(range.start, range.end).map((row) => this.row(row, t))).size_full()
          .on_item_click((key, cx) => a.clickTree(this.index.get(key), cx))
          .on_item_secondary_click((key, event, cx) => a.menus.forRow(this.index.get(key), event, cx)))
        .child(Scrollbar.vertical("dbx-tree").absolute().inset_0()))
      .child(h_flex().h(36).flex_none().px(8).items_center().border_t(1).border_color(t.border)
        .child(div().id("dbx-new").h(24).px(8).flex().items_center().rounded(6).text_size(12).text_color(canNew ? t.accent : t.dim)
          .tooltip(canNew ? "" : "Pick a database first")
          .when(canNew, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); a.menus.newObject(ev, cx); }))
          .child("+ New ▾")));
  }
}

