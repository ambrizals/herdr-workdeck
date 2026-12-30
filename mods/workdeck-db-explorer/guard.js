// What may change a database, and when. Every write in DB Explorer goes through `Guard.run`: it asks the
// rules of the connection (env.js), turns editing on first when that is needed, shows the SQL when the
// rules say so, runs it, and checks that it reached its end. Nothing else calls writeSql.
import { appHome, exec, notify, readTextFile, writeTextFile } from "herdr";
import { ENVIRONMENTS, editingOver, environmentOf, mayRun, parseSettings, rulesOf } from "./env.js";
import { explainError, wasSaved } from "./edit.js";
import { messageOf, writeSql } from "./connect.js";
import { UNSURE, outcomeOf, reviewNote, toRun } from "./outcome.js";
import { button, dialog, div, field, h_flex, inputBox, notice, sqlLines, tag, toneColor, v_flex } from "./ui.js";

const settingsFile = () => `${appHome()}/data/workdeck-db-explorer/environments.json`;

// Marks that ddl.js puts in its checks, in words.
const SAID = {
  DBX_TABLE_CHANGED: "Someone changed this table while it was open here. Load it again.",
  DBX_BROKEN_LINKS: "Some rows would point to a row that is not there.",
  DBX_VIEW_TRIGGERS: "This view has triggers, which would be lost. Change it in the SQL tab.",
};
const inWords = (engine, text) => SAID[Object.keys(SAID).find((k) => text.includes(k))] ?? explainError(engine, text);

export class Guard {
  constructor(app) {
    this.app = app;
    this.saved = {}; // environments.json: what the person chose for each connection, never a password
    this.on = new Map(); // connection id → when editing was turned on (ms)
    this.off = new Set(); // connections that open for editing, where the person pressed Stop
    this.error = null;
  }

  // ---------------------------------------------------------------- settings

  async load() {
    try { this.saved = parseSettings(await readTextFile(settingsFile())); this.error = null; } catch (e) { this.error = `Environments: ${messageOf(e)}`; }
  }

  /** Changes the settings of one connection. change(entry) → the new entry, or null to forget it. */
  async change(connId, change) {
    if (this.error) throw new Error(`${this.error} Nothing was saved.`);
    await exec("mkdir", ["-p", `${appHome()}/data/workdeck-db-explorer`]);
    const old = await readTextFile(settingsFile());
    const all = { ...parseSettings(old) };
    const next = change({ ...all[connId] });
    // Only what was chosen goes in the file: the reader fills the rest with empty values.
    for (const [k, v] of Object.entries(next ?? {})) if (!v || (typeof v === "object" && !Object.keys(v).length)) delete next[k];
    if (next && Object.keys(next).length) all[connId] = next; else delete all[connId];
    await writeTextFile(settingsFile(), JSON.stringify(all, null, 2), old);
    await exec("chmod", ["600", settingsFile()]).catch(() => {});
    this.saved = all;
  }

  /** Puts the chosen names, projects and environments on the connections just found. */
  apply(conns) {
    for (const conn of conns) {
      const own = this.saved[conn.id];
      conn.looksProduction ??= Boolean(conn.production);
      conn.found ??= { name: conn.name, project: conn.project };
      conn.name = own?.name || conn.found.name;
      conn.project = own?.noProject ? null : own?.project || conn.found.project;
      // Asked before the first look only while it is a guess. Someone who chose Production knows what it is.
      const env = this.env(conn);
      conn.production = env.key === "production" && env.guessed;
    }
    return conns;
  }

  env(conn) {
    const e = environmentOf({ ...conn, production: conn.looksProduction ?? conn.production }, this.saved);
    return { ...ENVIRONMENTS.find((x) => x.key === e.key), guessed: e.guessed };
  }

  rules(conn) { return rulesOf({ ...conn, production: conn.looksProduction ?? conn.production }, this.saved); }

  envColor(t, conn) { return { red: t.ansi1, amber: t.ansi3 }[this.env(conn).tone] ?? t.muted; }

  /** The tables of a database the person marked as always read-only: ["schema.table"]. */
  protectedIn(conn, db) {
    const at = `${db}:`;
    return (this.saved[conn.id]?.protected ?? []).filter((x) => x.startsWith(at)).map((x) => x.slice(at.length));
  }
  isProtected(conn, db, table) { return this.protectedIn(conn, db).includes(`${table.schema ?? ""}.${table.name}`); }

  // ---------------------------------------------------------------- editing on and off

  editing(conn) {
    if (!conn) return false;
    const since = this.on.get(conn.id);
    if (since !== undefined) return !editingOver(this.rules(conn), since, Date.now());
    return !this.rules(conn).readOnly && !this.off.has(conn.id);
  }

  /** Minutes left, or null when editing does not turn itself off. */
  left(conn) {
    const since = this.on.get(conn.id), rules = this.rules(conn);
    return since === undefined || !rules.offAfter ? null : Math.max(1, Math.ceil(rules.offAfter - (Date.now() - since) / 60000));
  }

  /** Called every few seconds. True when something to draw changed. */
  tick() {
    let changed = false;
    // Where editing starts by itself but has a time limit, the time counts from when the database was opened.
    const here = this.app.here();
    if (here && !this.on.has(here.id) && !this.off.has(here.id) && !this.rules(here).readOnly && this.rules(here).offAfter) { this.on.set(here.id, Date.now()); changed = true; }
    for (const [id, since] of this.on) {
      const conn = this.app.conn(id);
      if (!conn) { this.on.delete(id); continue; }
      if (editingOver(this.rules(conn), since, Date.now())) {
        this.on.delete(id);
        this.off.add(id);
        changed = true;
        notify({ title: "Editing turned off", body: `${conn.name ?? conn.id} is read-only again. Changes you did not save are still here.`, level: "info" });
      } else if (this.rules(conn).offAfter) changed = true;
    }
    return changed;
  }

  stop(conn, cx) { this.on.delete(conn.id); this.off.add(conn.id); cx.notify(); }

  /** Turns editing on. The rules may ask for the name of the database first. `then` runs once it is on. */
  turnOn(conn, db, cx, then = null) {
    const start = (cx) => { this.off.delete(conn.id); this.on.set(conn.id, Date.now()); this.app.dialog = null; cx.notify(); then?.(cx); };
    const verdict = mayRun(this.rules(conn), { editing: false, named: false, reviewed: false }, { type: "editing", engine: conn.engine });
    if (verdict.ok) { start(cx); return; }
    if (verdict.needs !== "name") { notify({ title: "Editing stays off", body: verdict.why, level: "warning" }); return; }
    const name = this.nameOf(conn, db);
    const input = this.app.fieldInput("guard-name", "");
    const good = () => input.value().trim() === name;
    let wrong = false;
    const go = (cx) => { if (good()) start(cx); else { wrong = true; cx.notify(); } };
    const minutes = this.rules(conn).offAfter;
    this.app.openDialog({
      id: "dbx-turn-on",
      enter: go,
      render: (t, size) => dialog(t, "dbx-turn-on", size, { width: 440, edge: this.envColor(t, conn) }, [v_flex().p(16).gap(12)
        .child(h_flex().gap(8).items_center().child(div().flex_1().text_size(14).font_semibold()
          .child(this.env(conn).key === "production" ? (this.env(conn).guessed ? "This looks like production" : "This is production") : `Turn on editing for ${name}?`))
          .child(tag(this.env(conn).short, this.envColor(t, conn))))
        .child(div().text_size(12).text_color(t.muted).whitespace_normal()
          .child(`Editing is off here until you turn it on. It turns off again ${minutes ? `after ${minutes} minutes, or ` : ""}when you close the tab.`))
        .child(field(t, "Type the database name to turn on editing", wrong ? `Type ${name}` : "", inputBox(t, "guard-name", input, { focused: true, code: true, color: wrong ? t.ansi1 : null }), t.ansi1))
        .child(h_flex().gap(8).justify_end()
          .child(button(t, "dbx-stay", "Stay read-only", (cx) => this.app.closeDialog(cx)))
          .child(button(t, "dbx-on", "Turn on editing", go, { kind: "dangerSolid" })))]),
    }, cx);
    input.focus();
  }

  /** What the person types: the database, or the file's name for SQLite. */
  nameOf(conn, db) { return conn.engine === "sqlite" ? conn.path.split("/").at(-1) : db || conn.auth.database || conn.id; }

  // ---------------------------------------------------------------- the one way to write

  /** What the rules say about an action, without doing it. */
  verdict(conn, db, action, reviewed = false) {
    const on = this.editing(conn);
    return mayRun(this.rules(conn), { editing: on, named: on, reviewed }, { engine: conn.engine, protected: this.protectedIn(conn, db), ...action });
  }

  /**
   * Runs SQL that changes something.
   *   conn, db, action    where, and what kind of change (env.js mayRun)
   *   scripts             the SQL to run, in order; each is all or nothing
   *   review              { title, lines, warnings, confirm, danger, always, note }: the review dialog
   *   check               false for free SQL, which has no mark at its end
   *   done(outs, cx)      it worked
   *   failed(outcome, cx) it did not (outcome.js says what is saved); without it the review or a message says so.
   *                       Passing the same job to run again goes on where it stopped.
   */
  run(job, cx) { this.step(job, false, cx); }

  step(job, reviewed, cx) {
    const { conn, db, action, review } = job;
    const v = this.verdict(conn, db, { sql: job.scripts.join("\n"), ...action }, reviewed);
    if (!v.ok) {
      if (v.needs === "editing" || v.needs === "name") { this.turnOn(conn, db, cx, (cx) => this.step(job, reviewed, cx)); return; }
      if (v.needs === "review") { this.review(job, cx); return; }
      const why = v.why || "The rules of this database do not allow it.";
      if (job.failed) job.failed(new Error(why), cx); else notify({ title: "Not possible here", body: why, level: "warning" });
      return;
    }
    if (review?.always && !reviewed) { this.review(job, cx); return; }
    this.execute(job, cx);
  }

  /** Runs the scripts of a job. A new try goes on after the last one that is saved, and does not run what may be saved. */
  execute(job, cx) {
    if (job.running) return;
    const before = job.outcome?.done ?? 0;
    const scripts = toRun(job.scripts, job.outcome);
    if (!scripts.length) { this.loadAgain(job, cx); return; }
    job.running = true;
    job.outcome = null;
    job.started?.(cx);
    cx.notify();
    cx.spawn(async (cx) => {
      const outs = [];
      try {
        for (const sql of scripts) {
          const out = await writeSql(job.conn, job.db, sql);
          if (job.check !== false && !wasSaved(job.conn.engine, out)) throw new Error(UNSURE);
          outs.push(out);
          job.progress?.(before + outs.length, cx);
          await cx.sleep(1); // many scripts, as in an import, leave the window room to draw
        }
        job.running = false;
        if (this.app.dialog?.job === job) this.app.dialog = null;
        job.done?.(outs, cx);
      } catch (e) {
        job.running = false;
        const o = job.outcome = outcomeOf({ done: before + outs.length, total: job.scripts.length, text: inWords(job.conn.engine, messageOf(e)), atomic: job.review?.atomic !== false || job.scripts.length > 1 });
        const inReview = this.app.dialog?.job === job;
        if (job.failed) { if (inReview) this.app.dialog = null; job.failed(o, cx); }
        else if (!inReview) notify({ title: o.title, body: o.text, level: "error", action: o.state === "nothing" ? undefined : { name: `workdeck-db-explorer.top:${this.app.pane}:refresh` } });
      }
      cx.notify();
    });
  }

  /** Shows what is in the database now, after a change that may be there. */
  loadAgain(job, cx) {
    if (this.app.dialog?.job === job) this.app.dialog = null;
    this.app.changed(job.conn, job.db, cx);
    if (this.app.sel?.connId === job.conn.id && this.app.sel.db === job.db) this.app.reload(cx);
    cx.notify();
  }

  review(job, cx) {
    const r = job.review ?? {};
    const lines = r.lines ?? job.scripts.join("\n").split("\n").map((text) => ({ text, tone: "plain" }));
    const go = (cx) => this.step(job, true, cx);
    this.app.openDialog({
      id: "dbx-review", job, enter: null, primary: go,
      render: (t, size) => dialog(t, "dbx-review", size, { width: 560, edge: this.env(job.conn).key === "production" ? t.ansi1 : null }, [
        h_flex().flex_none().px(16).pt(14).pb(10).gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(14).font_semibold().whitespace_normal().child(r.title ?? "Run these changes?"))
          .child(tag(this.nameOf(job.conn, job.db), this.envColor(t, job.conn))),
        v_flex().id("dbx-review-body").flex_1().min_h(0).overflow_y_scrollbar().px(16).gap(10)
          .children((r.warnings ?? []).map((w) => notice(t, w.title, w.tone === "note" ? t.muted : toneColor(t, w.tone), w.text)))
          .child(sqlLines(t, "dbx-review-sql", lines, { maxHeight: Math.max(120, (size?.height ?? 600) - 320) }))
          .child(div().text_size(11.5).text_color(t.muted).whitespace_normal().child([r.note, reviewNote(job.scripts.length, r.atomic)].filter(Boolean).join(" ")))
          .when(Boolean(job.outcome), (e) => e.child(notice(t, job.outcome.title, t.ansi1, job.outcome.text))),
        h_flex().flex_none().px(16).py(14).gap(8).items_center()
          .child(button(t, "dbx-review-copy", "Copy SQL", (cx) => this.app.copy(job.scripts.join("\n"), cx), { kind: "quiet" }))
          .child(button(t, "dbx-review-open", "Open in SQL tab", (cx) => { this.app.dialog = null; this.app.openSql(job.conn, job.db, job.scripts.join("\n"), cx); }, { kind: "quiet" }))
          .child(div().flex_1())
          .child(button(t, "dbx-review-no", "Cancel", (cx) => this.app.closeDialog(cx)))
          .child(button(t, "dbx-review-yes", job.running ? "Running…" : job.outcome?.state === "unsure" ? "Load again" : job.outcome?.done ? "Run the rest" : r.confirm ?? "Save", go, { kind: r.danger && job.outcome?.state !== "unsure" ? "dangerSolid" : "primary", disabled: Boolean(job.running) }))]),
    }, cx);
  }
}
