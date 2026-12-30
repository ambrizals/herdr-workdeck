// The Info view: about a database (its names, how careful to be with it, its connection) or about a table.
import { notify } from "herdr";
import * as L from "./logic.js";
import { databaseInfoSql, kindOf, parseDatabaseInfo, parseTableInfo, tableInfoSql } from "./catalog.js";
import { commentSql, ownerSql, renameDatabaseSql, renameSql, schemaSql } from "./ddl.js";
import { ENVIRONMENTS, RULES } from "./env.js";
import { changeSaved, messageOf, readSql } from "./connect.js";
import { changesBar } from "./rows-view.js";
import { box, button, div, dot, fact, field, h_flex, inputBox, notice, plural, tint, toggle, v_flex } from "./ui.js";
import { outcomeLine } from "./outcome.js";

const PROTECTION = [
  { key: "readOnly", title: "Open read-only", text: () => "Nothing can be changed until you turn editing on" },
  { key: "askName", title: "Ask for the database name", text: (name) => `Type ${name} to turn editing on` },
  { key: "showRowSql", title: "Always show the SQL first", text: () => "Also for changes to single rows" },
  { key: "offAfter", title: "Turn editing off by itself", text: () => "Or when you close the tab" },
  { key: "drop", title: "Block drop and empty table", text: () => "Not possible here, even with editing on" },
];

export class Info {
  constructor(app) { this.app = app; this.s = null; }

  load(cx) {
    const { connId, db, table } = this.app.sel;
    const conn = this.app.here();
    const key = `${connId}/${db}/${table ? `${table.kind}/${table.schema}/${table.name}` : ""}`;
    if (this.s?.key !== key) {
      this.s = { key, conn, db: db ?? conn.auth.database, table, info: null, draft: {}, load: 0 };
      this.fill();
    }
    const s = this.s;
    Object.assign(s, { conn, table });
    const load = ++s.load;
    s.error = null;
    s.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const start = Date.now();
      try {
        const about = await readSql(conn, s.db, databaseInfoSql(conn.engine, s.db));
        const ms = Date.now() - start;
        const own = table ? await readSql(conn, s.db, tableInfoSql(conn.engine, s.db, table)) : null;
        if (load !== s.load) return;
        s.about = parseDatabaseInfo(conn.engine, about);
        s.ms = ms;
        if (own !== null) s.info = parseTableInfo(conn.engine, own);
        this.fill();
      } catch (e) { if (load === s.load) s.error = messageOf(e); }
      if (load === s.load) s.loading = false;
      cx.notify();
    });
  }

  /** The fields take what was read, except those the person changed. */
  fill() {
    const s = this.s;
    const put = (name, key, value) => this.app.fieldInput(name, s.draft[key] === undefined ? value ?? "" : undefined, { change: (v, cx) => { if (v === (value ?? "")) delete s.draft[key]; else s.draft[key] = v; cx.notify(); } });
    if (s.table) { put("info-name", "name", s.table.name); put("info-comment", "comment", s.info?.comment ?? ""); } else put("info-conn-name", "name", s.conn.name ?? s.conn.id);
  }

  changes() { return Object.keys(this.s?.draft ?? {}).length; }
  discard(cx) { this.s.draft = {}; this.fill(); cx.notify(); }
  save(cx) { if (!this.changes()) return; if (this.s.table) this.saveTable(cx, false); else this.saveDatabase(cx); }
  review(cx) { if (this.changes() && this.s.table) this.saveTable(cx, true); }

  // ---------------------------------------------------------------- the database

  /** Environment and rules as they will be after saving. */
  chosen() {
    const { conn, draft } = this.s;
    const guard = this.app.guard;
    const env = draft.environment === undefined ? guard.env(conn) : draft.environment ? ENVIRONMENTS.find((e) => e.key === draft.environment) : guard.env(conn);
    // Another environment brings its own rules; the ones the person set by hand stay.
    const own = { ...guard.saved[conn.id]?.rules, ...draft.rules };
    return { env, own, rules: { ...RULES[env.key], ...own } };
  }

  setRule(key, value, cx) {
    const { env, own } = this.chosen();
    const saved = this.app.guard.saved[this.s.conn.id]?.rules ?? {};
    const rules = { ...own, [key]: value };
    if (RULES[env.key][key] === value) delete rules[key];
    if (JSON.stringify(rules) === JSON.stringify(saved)) delete this.s.draft.rules; else this.s.draft.rules = rules;
    cx.notify();
  }

  async store(conn, change) {
    const a = this.app;
    await a.guard.change(conn.id, change);
    // Other rules now: editing starts again from what they say.
    a.guard.on.delete(conn.id);
    a.guard.off.delete(conn.id);
    a.guard.apply(a.conns);
    a.conns = a.sortConns(a.conns);
  }

  setEnvironment(conn, key, cx) {
    cx.spawn(async (cx) => {
      try {
        await this.store(conn, (e) => { const next = { ...e }; if (key) next.environment = key; else delete next.environment; return next; });
        if (this.s) delete this.s.draft.environment;
      } catch (e) { notify({ title: "Could not save the environment", body: messageOf(e), level: "error" }); }
      cx.notify();
    });
  }

  saveDatabase(cx) {
    const s = this.s;
    const { conn, draft } = s;
    s.saving = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const name = draft.name?.trim();
        if (draft.name !== undefined && conn.saved) {
          if (!name) throw new Error("Give the connection a name.");
          await changeSaved((list) => list.map((e) => (e.id === conn.saved.id ? { ...e, name } : e)));
          conn.saved.name = name;
          conn.found.name = name;
        }
        await this.store(conn, (e) => {
          const next = { ...e };
          if (draft.name !== undefined && !conn.saved) { if (name && name !== (conn.found.name ?? conn.id)) next.name = name; else delete next.name; }
          if (draft.project !== undefined) { next.project = draft.project || ""; next.noProject = draft.project === ""; }
          if (draft.environment !== undefined) next.environment = draft.environment;
          if (draft.rules !== undefined) { if (Object.keys(draft.rules).length) next.rules = draft.rules; else delete next.rules; }
          return next;
        });
        s.draft = {};
        this.fill();
        s.error = null;
      } catch (e) { s.error = messageOf(e); }
      s.saving = false;
      cx.notify();
    });
  }

  askRenameDatabase(cx) {
    const { conn, db } = this.s;
    this.app.structure.askName(`Rename the database ${db}`, db, "Rename", null, (name, cx) => {
      if (name === db) return;
      const out = renameDatabaseSql(conn.engine, db, name);
      // A database can't be renamed from inside itself.
      this.app.guard.run({
        conn, db: db === "postgres" ? "template1" : "postgres", scripts: [out.sql], check: false, action: { type: "columns" },
        review: { title: `Rename ${db} to ${name}?`, confirm: "Rename", ...out },
        done: (_x, cx) => { this.app.sel = null; this.app.open[conn.id] = { expanded: true, dbs: {} }; this.app.loadDatabases(conn, cx); notify({ title: `${db} is now ${name}`, level: "success" }); },
      }, cx);
    }, cx);
  }

  copyDetails(cx) {
    const { conn, db, about } = this.s;
    const e = conn.saved;
    this.app.copy([`Name: ${conn.name ?? conn.id}`, `Database: ${db}`, e ? `Host: ${e.host}\nPort: ${e.port}\nUser: ${e.user}` : conn.engine === "sqlite" ? `File: ${conn.path}` : `Container: ${conn.id}\nImage: ${conn.image}\nUser: ${conn.auth.user}`, about ? `Version: ${about.version}` : ""].filter(Boolean).join("\n"), cx);
  }

  database(t, wide) {
    const s = this.s;
    const a = this.app;
    const { conn, db, about, draft } = s;
    const { env, own, rules } = this.chosen();
    const file = conn.engine === "sqlite";
    const color = { red: t.ansi1, amber: t.ansi3 };
    const title = (text, note = "") => h_flex().items_center().child(div().flex_1().text_size(12.5).font_semibold().child(text)).child(div().text_size(10.5).text_color(t.dim).child(note));
    const shown = (value, tail) => h_flex().h(28).px(8).gap(6).items_center().rounded(6).border_1().border_color(t.border).bg(t.surface).text_size(12).child(div().flex_1().min_w(0).truncate().child(value || " ")).when(Boolean(tail), (e) => e.child(tail));
    const projects = [...new Set(a.conns.map((c) => c.found?.project ?? c.project).concat(a.scope?.project ?? []).filter(Boolean))].sort();
    const project = draft.project === undefined ? conn.project : draft.project ?? conn.found.project;
    const chip = (e) => {
      const on = env.key === e.key, c = color[e.tone] ?? t.muted;
      return h_flex().id(`dbx-env-${e.key}`).h(30).flex_1().gap(7).items_center().justify_center().rounded(7).border_1().border_color(on ? c : t.border).bg(on ? tint(c, "26") : t.background).text_size(12).text_color(on ? t.foreground : t.muted)
        .when(on, (x) => x.font_medium()).cursor_pointer().hover((h) => h.bg(on ? tint(c, "26") : t.hover))
        .on_click((_e, cx) => { if (a.guard.env(conn).key === e.key && !a.guard.env(conn).guessed) delete draft.environment; else draft.environment = e.key; cx.notify(); }).child(dot(c)).child(e.label);
    };
    const rule = (r) => {
      const v = rules[r.key];
      const on = r.key === "drop" ? v === "blocked" : Boolean(v);
      const flip = (cx) => this.setRule(r.key, r.key === "drop" ? (on ? "ask" : "blocked") : r.key === "offAfter" ? (on ? 0 : RULES[env.key].offAfter || 15) : !on, cx);
      const time = r.key === "offAfter" && on;
      return h_flex().id(`dbx-rule-${r.key}`).px(10).py(7).gap(10).items_center().cursor_pointer().hover((h) => h.bg(t.hover)).on_click((_e, cx) => flip(cx))
        .child(v_flex().flex_1().min_w(0).child(div().text_size(12).child(time ? `Turn editing off after ${v} minutes` : r.title)).child(div().text_size(11).text_color(t.muted).child(r.text(a.guard.nameOf(conn, db)))))
        .when(time, (e) => e.child(div().id("dbx-rule-time").px(6).h(20).flex().items_center().rounded(5).text_size(11).text_color(t.muted).border_1().border_color(t.border)
          .on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); a.openMenu(ev, [5, 15, 30, 60, 240].map((m) => ({ label: `${m} minutes`, checked: m === v, run: (cx) => this.setRule("offAfter", m, cx) })), cx, { width: 140 }); }).on_click((_e, cx) => cx.stop_propagation()).child("change")))
        .child(toggle(t, on));
    };
    const names = v_flex().gap(10).child(title("Names"))
      .child(field(t, "Connection name", "only in Herdr", h_flex().child(inputBox(t, "info-conn-name", a.fields["info-conn-name"].state, { focused: a.typing["info-conn-name"] }))))
      .child(field(t, file ? "File" : "Database name", file ? "on this Mac" : conn.engine === "pg" ? "in Postgres" : "in MySQL",
        shown(file ? conn.path : db, conn.engine === "pg" ? button(t, "dbx-rename-db", "Rename", (cx) => this.askRenameDatabase(cx), { height: 20 }) : null)))
      .child(field(t, "Project", "shown first in this project", h_flex().id("dbx-project").h(28).px(8).items_center().rounded(6).border_1().border_color(t.border).bg(t.background).text_size(12).cursor_pointer().hover((h) => h.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); const set = (v) => (cx) => { if ((v ?? conn.found.project ?? "") === (conn.project ?? "")) delete draft.project; else draft.project = v; cx.notify(); }; a.openMenu(e, [...projects.map((p) => ({ label: p, checked: p === project, run: set(p) })), null, { label: "No project", checked: !project, run: set("") }, { label: "As found", run: set(null) }], cx, { width: 240 }); })
        .child(div().flex_1().text_color(project ? t.foreground : t.dim).child(project || "No project")).child(div().text_size(10).text_color(t.dim).child("▾"))));
    const guessed = draft.environment === undefined && a.guard.env(conn).guessed;
    const protection = v_flex().gap(8).child(title("Environment"))
      .child(h_flex().gap(6).children(ENVIRONMENTS.map(chip)))
      .child(div().text_size(11).text_color(t.dim).child(guessed ? "Guessed from the name. Your choice here always wins." : "It is for the whole connection, so for every database on it."))
      .child(div().h(4))
      .child(title("Protection", Object.keys(own).length ? "changed by you" : `set by ${env.label}`))
      .child(box(t, PROTECTION.map(rule)))
      .when(Object.keys(own).length > 0, (e) => e.child(h_flex().child(button(t, "dbx-rules-back", `Back to the rules of ${env.label}`, (cx) => { if (Object.keys(a.guard.saved[conn.id]?.rules ?? {}).length) draft.rules = {}; else delete draft.rules; cx.notify(); }, { kind: "link" }))));
    const e = conn.saved;
    const connection = v_flex().gap(8).child(title("Connection"))
      .child(box(t, (e ? [["Host", e.host], ["Port", String(e.port)], ["User", e.user], ["Password", e.password ? "in the macOS Keychain" : "none"], ["SSL", e.ssl ? "always" : "when the server offers it"]]
        : file ? [["File", L.shortFolder(conn.path)], ["Reads and writes", "with Python on this Mac"]]
          : [["Container", conn.id], ["Image", conn.image], ["Reads as", L.signedInAs(conn)], ["Changes as", conn.auth.user]]).map(([k, v]) => fact(t, k, v))))
      .child(h_flex().gap(8).items_center().text_size(12).child(dot(s.error ? t.ansi1 : about ? t.ansi2 : t.dim)).child(div().flex_1().min_w(0).truncate().child(s.loading ? "Connecting…" : s.error ? "Not connected" : `Connected in ${s.ms} ms`))
        .child(button(t, "dbx-again", "Test again", (cx) => this.load(cx)))
        .when(!file, (x) => x.child(button(t, "dbx-edit-conn", e ? "Edit connection" : "Other sign-in", (cx) => a.openSignin(conn, cx))))
        .child(button(t, "dbx-copy-conn", "Copy", (cx) => this.copyDetails(cx), { tooltip: "Copy the details, without the password" })));
    const facts = about ? [["Version", about.version], ["Size", L.formatBytes(about.bytes)], about.schemas?.length ? ["Schemas", String(about.schemas.length)] : null,
      ["Tables", `${about.tables ?? 0}${about.views ? `, and ${plural(about.views, "view")}` : ""}`], ["Text encoding", about.encoding], ["Time zone", about.timezone],
      about.connections != null ? ["Open connections", `${about.connections}${about.maxConnections ? ` of ${about.maxConnections}` : ""}`] : null, ["You can", about.youCan]].filter((x) => x && x[1]) : [];
    const aboutBox = v_flex().gap(8).child(title("About", "read from the database")).child(facts.length ? box(t, facts.map(([k, v]) => fact(t, k, v))) : div().text_size(12).text_color(t.dim).child(s.loading ? "Loading…" : ""));
    const left = v_flex().flex_1().min_w(0).gap(18).child(names).child(protection);
    const right = v_flex().flex_1().min_w(0).gap(18).child(connection).child(aboutBox);
    return wide ? h_flex().w_full().max_w(960).items_start().gap(24).child(left).child(right) : v_flex().w_full().gap(18).child(left).child(right);
  }

  // ---------------------------------------------------------------- a table

  saveTable(cx, always) {
    const s = this.s;
    const { conn, db, table, draft } = s;
    const steps = [];
    let now = { ...table };
    try {
      if (draft.comment !== undefined) steps.push(commentSql(conn.engine, now, draft.comment));
      if (draft.owner !== undefined) steps.push(ownerSql(conn.engine, now, draft.owner));
      if (draft.schema !== undefined) { steps.push(schemaSql(conn.engine, now, draft.schema)); now = { ...now, schema: draft.schema }; }
      if (draft.name !== undefined) { const name = draft.name.trim(); if (!name) throw new Error("Give it a name."); steps.push(renameSql(conn.engine, now, name, { usedBy: s.info?.usedBy })); now = { ...now, name }; }
    } catch (e) { s.error = messageOf(e); cx.notify(); return; }
    this.app.guard.run({
      conn, db, scripts: steps.map((x) => x.sql), action: { type: "columns", table },
      review: { title: `Save ${plural(steps.length, "change")} to ${table.name}?`, always, lines: steps.flatMap((x) => x.lines), warnings: steps.flatMap((x) => x.warnings), atomic: steps.length === 1 && steps[0].atomic },
      done: (_x, cx) => {
        s.draft = {};
        if (now.name !== table.name || now.schema !== table.schema) this.app.structure.renamed(conn, db, table, now, cx);
        else { this.app.changed(conn, db, cx); this.load(cx); }
      },
      failed: (o, cx) => { s.error = outcomeLine(o); if (o.done) { s.draft = {}; this.app.changed(conn, db, cx); } },
    }, cx);
  }

  setProtected(on, cx) {
    const { conn, db, table } = this.s;
    const name = `${db}:${table.schema ?? ""}.${table.name}`;
    cx.spawn(async (cx) => {
      try { await this.app.guard.change(conn.id, (e) => { const list = (e.protected ?? []).filter((x) => x !== name); if (on) list.push(name); const next = { ...e, protected: list }; if (!list.length) delete next.protected; return next; }); } catch (e) { notify({ title: "Could not save", body: messageOf(e), level: "error" }); }
      cx.notify();
    });
  }

  table(t) {
    const s = this.s;
    const a = this.app;
    const { conn, db, table, info, about, draft } = s;
    const pg = conn.engine === "pg";
    const one = kindOf(table.kind)?.one ?? "table";
    const pick = (id, key, value, options) => {
      const v = draft[key] ?? value;
      return h_flex().id(id).h(28).flex_1().min_w(0).px(8).items_center().rounded(6).border_1().border_color(draft[key] !== undefined ? t.ansi3 : t.border).bg(t.background).text_size(12).text_color(draft[key] !== undefined ? t.ansi3 : t.foreground).cursor_pointer().hover((h) => h.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); a.openMenu(e, options.map((o) => ({ label: o, checked: o === v, run: (cx) => { if (o === value) delete draft[key]; else draft[key] = o; cx.notify(); } })), cx, { width: 200 }); })
        .child(div().flex_1().min_w(0).truncate().child(v ?? "")).child(div().text_size(10).text_color(t.dim).child("▾"));
    };
    const isProtected = a.guard.isProtected(conn, db, table);
    const linksIn = info?.linksIn ?? [];
    const blocked = isProtected ? "Not possible: you protected this table" : a.guard.rules(conn).drop === "blocked" ? "Not possible: blocked for this database" : "";
    const dropWhy = blocked || (linksIn.length ? `Not possible: ${linksIn.map((x) => x.name).join(", ")} ${linksIn.length === 1 ? "links" : "link"} here` : "");
    const rows = info?.estRows ?? table.estRows;
    const used = info?.usedBy ?? [];
    const danger = (title, text, label, why, run) => h_flex().px(10).py(8).gap(10).items_center()
      .child(v_flex().flex_1().min_w(0).child(div().text_size(12).child(title)).child(div().text_size(11).text_color(t.muted).child(why || text)))
      .child(button(t, `dbx-info-${label}`, label, run, { kind: "danger", disabled: Boolean(why) }));
    const facts = info ? [rows != null ? ["Rows", `about ${L.formatCount(rows)}`] : null, info.bytes != null ? ["Size", `${L.formatBytes(info.bytes)}${info.indexBytes ? `, ${L.formatBytes(info.indexBytes)} of it indexes` : ""}`] : null,
      table.kind === "table" ? ["Primary key", info.primaryKey?.join(", ") || "none"] : null, table.kind === "table" ? ["Links", `${info.linksOut?.length ?? 0} out, ${linksIn.length} in`] : null,
      used.length ? ["Used by", used.map((x) => x.name).join(", ")] : null, info.storage ? ["Storage", info.storage] : null, info.cleaned ? ["Last cleaned up", info.cleaned] : null].filter(Boolean) : [];
    const canName = !(conn.engine === "sqlite" && table.kind !== "table");
    return v_flex().w_full().max_w(560).gap(14)
      .when(canName, (e) => e.child(field(t, "Name", draft.name !== undefined ? `was ${table.name}` : "", h_flex().child(inputBox(t, "info-name", a.fields["info-name"].state, { focused: a.typing["info-name"], color: draft.name !== undefined ? t.ansi3 : null })))))
      .when(draft.name !== undefined, (e) => e.child(notice(t, pg && used.length ? `${used.map((x) => x.name).join(" and ")} ${used.length === 1 ? "keeps" : "keep"} working. Code that says ${table.name} will not.` : `Code that says ${table.name} will not find it any more.`, t.ansi3)))
      .when(pg && Boolean(info), (e) => e.child(h_flex().gap(12)
        .child(v_flex().flex_1().min_w(0).child(field(t, "Schema", "", h_flex().child(pick("dbx-info-schema", "schema", table.schema, about?.schemas ?? [table.schema])))))
        .child(v_flex().flex_1().min_w(0).child(field(t, "Owner", "", h_flex().child(pick("dbx-info-owner", "owner", info?.owner, about?.roles ?? [info?.owner])))))))
      .when(conn.engine !== "sqlite" && !(conn.engine === "mysql" && table.kind !== "table"), (e) => e.child(field(t, "Comment", "shown when you point at it", h_flex().child(inputBox(t, "info-comment", a.fields["info-comment"].state, { focused: a.typing["info-comment"], color: draft.comment !== undefined ? t.ansi3 : null })))))
      .when(facts.length > 0, (e) => e.child(box(t, facts.map(([k, v]) => fact(t, k, v)))))
      .when(!info && s.loading, (e) => e.child(div().text_size(12).text_color(t.dim).child("Loading…")))
      .when(table.kind === "table", (e) => e.child(box(t, [h_flex().id("dbx-protect").px(10).py(8).gap(10).items_center().cursor_pointer().hover((h) => h.bg(t.hover)).on_click((_e, cx) => this.setProtected(!isProtected, cx))
        .child(v_flex().flex_1().child(div().text_size(12).child("Protect this table")).child(div().text_size(11).text_color(t.muted).child("Always read-only in Herdr"))).child(toggle(t, isProtected))])))
      .child(box(t, [
        ...(table.kind === "table" ? [danger("Empty table", `Deletes ${rows != null ? `all ${rows > 1000 ? `${L.formatCount(rows)} ` : `${rows} `}` : "all "}rows, keeps the table`, "Empty", blocked, (cx) => a.menus.empty(conn, db, table, cx))] : []),
        danger(`Drop ${one}`, table.kind === "table" ? "Deletes the table and its rows" : `Deletes the ${one}`, "Drop", dropWhy, (cx) => a.menus.drop(conn, db, table, cx)),
      ]));
  }

  render(t) {
    const s = this.s;
    if (!s) return div();
    const n = this.changes();
    const room = (this.app.size?.width ?? 1000) / this.app.zoom() - 300;
    return v_flex().flex_1().min_h(0).min_w(0)
      .when(Boolean(s.error), (e) => e.child(this.app.errorBar(s.error, t)))
      .child(v_flex().id("dbx-info").flex_1().min_h(0).overflow_y_scrollbar().px(16).py(14).child(s.table ? this.table(t) : this.database(t, room > 640)))
      .when(n > 0, (e) => e.child(s.table ? changesBar(t, this, { title: plural(n, "change"), n: { all: n }, busy: s.saving })
        : h_flex().h(42).flex_none().px(12).gap(8).items_center().border_t(1).border_color(t.border).bg(t.surface)
          .child(div().flex_1().text_size(12).font_medium().child(plural(n, "change")))
          .child(button(t, "dbx-info-no", "Cancel", (cx) => this.discard(cx))).child(button(t, "dbx-info-yes", s.saving ? "Saving…" : "Save", (cx) => this.save(cx), { kind: "primary", hint: "⌘S" }))));
  }
}
