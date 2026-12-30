// DB Explorer: browse and query the MySQL, MariaDB and Postgres databases in your Docker containers.
// The sidebar layout and the table grid follow herdr-postgres by Thies Edeling (MIT).
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, EditorState, Editor } from "gpui-base";
import { appHome, checking, exec, home, layout, nextCommand, notify, panes, props, readTextFile, run, setShared, settings, shared, spaces, theme, writeTextFile } from "herdr";
import * as L from "./logic.js";
import * as K from "./saved.js";
import { allowedFile, changeSaved, connectionsFile, docker, dockerWith, gate, keyringClear, keyringStore, messageOf, python, readSignins, readSql, runSaved, secretFile, sqliteFilesFile, writeSignins } from "./connect.js";
import { Diagram } from "./diagram-view.js";
import { catalogSql, parseCatalog } from "./catalog.js";
import { effectsOf } from "./env.js";
import { drawGrid, emptyGrid, makeGrid } from "./grid.js";
import { Guard } from "./guard.js";
import { Info } from "./info-view.js";
import { Menus } from "./menus.js";
import { ObjectView } from "./object-view.js";
import { Rows } from "./rows-view.js";
import { kindIcon, Sidebar } from "./sidebar.js";
import { Structure } from "./structure-view.js";
import { Transfer } from "./transfer-view.js";
import { hasRows } from "./tree.js";
import { button, inputBox, menu, mono, tag, toggle } from "./ui.js";
import { installVersion, openLink, skipVersion, stopChecking } from "./update.js";

const STARTER_SQL = "-- Ctrl+Enter runs the statement under the cursor.\n-- Changes run only while editing is on.\n";

const TOP = "workdeck-db-explorer.top"; // {pane: what the top bar (workdeck-topbar) draws for it}
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is a convenience */ } },
};

// The views of each kind of object, in the order of the tabs. SQL, Diagram and Info belong to the database and always show.
const VIEWS = {
  table: [["data", "Data"], ["structure", "Structure"]],
  view: [["data", "Data"], ["structure", "Columns"], ["definition", "Definition"]],
  matview: [["data", "Data"], ["structure", "Columns"], ["definition", "Definition"]],
  foreign: [["data", "Data"], ["structure", "Columns"], ["definition", "Server"]],
  virtual: [["data", "Data"], ["structure", "Columns"], ["definition", "Definition"]],
  type: [["values", "Values"], ["definition", "Definition"]],
};
const OTHER_VIEWS = [["definition", "Definition"]];
export default class DbExplorer extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.conns = [];
    this.connsError = null;
    this.discovering = false;
    this.open = {};
    this.listIndex = new Map();
    this.showSystem = store.get("showSystem", false);
    this.sel = null;
    this.tab = "data";
    this.sql = { grid: emptyGrid(), loading: false, error: null, info: "" };
    this.loads = { sql: 0 };
    this.typing = {};
    this.folds = store.get("folds", {});
    this.dialog = null; // the open dialog: { render(t, size), enter(cx), primary(cx) }
    this.menu = null; // the open menu: { at, items, width }
    this.fields = {}; // the input boxes of dialogs and panels, by name
    this.guard = new Guard(this);
    this.sidebar = new Sidebar(this);
    this.menus = new Menus(this);
    this.structure = new Structure(this);
    this.rows = new Rows(this);
    this.object = new ObjectView(this);
    this.info = new Info(this);
    this.transfer = new Transfer(this);
    this.diagram = new Diagram();
    readTextFile(`${appHome()}/mods/workdeck-draw/mod.json`).then((s) => { this.diagram.canDraw = s !== null; }, () => {});
    this.runner = readSql;

    this.filterInput = this.input("filter", "Filter by name", { change: (v) => { this.filter = v; } });
    this.filter = "";
    // The sign-in form, for when the automatic sign-in does not work.
    this.signin = null;
    this.connForm = null; // the form for a saved connection
    this.form = {
      name: this.input("f-name", "", {}),
      host: this.input("f-host", "", {}),
      port: this.input("f-port", "", {}),
      user: this.input("f-user", "", {}),
      password: this.input("f-password", "", { submit: (_v, cx) => (this.connForm ? this.testConn(cx) : this.testSignin(cx)) }),
      database: this.input("f-database", "", {}),
    };
    this.form.password.set_masked(true);
    this.secretDir = `${appHome()}/data/workdeck-db-explorer/secrets/${Math.random().toString(36).slice(2, 10)}`;
    this.keyring = { available: false, mac: false };
    this.remember = false;
    if (!checking()) {
      exec("sh", ["-c", 'command -v secret-tool >/dev/null && echo yes; uname -s']).then((r) => {
        this.keyring = { available: r.stdout.includes("yes"), mac: r.stdout.includes("Darwin") };
      }).catch(() => {});
    }
    if (!checking()) {
      // Private files of tabs that ended without closing (a crash) go after a day.
      exec("sh", ["-c", 'd="$1"; [ -d "$d" ] && find "$d" -mindepth 1 -maxdepth 1 -mtime +0 -exec rm -rf {} + ; true', "sh", `${appHome()}/data/workdeck-db-explorer/secrets`]).catch(() => {});
    }

    const t = theme();
    this.editor = EditorState.new({
      language: "sql",
      value: STARTER_SQL,
      font_family: settings().font_family ?? undefined,
      line_numbers: true,
      folding: false,
      tab_size: 2,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, number: t.ansi3, function: t.ansi4, operator: t.muted, punctuation: t.muted, type: t.ansi6, constant: t.ansi3, boolean: t.ansi3 },
    });
    this.editor.on("change", () => { if (this.sqlKey) store.set(this.sqlKey, this.editor.value()); });
    this.editor.on("submit", (_e, cx) => this.runQuery(cx));
    this.editor.on("focus", (_e, cx) => { this.typing.editor = true; cx.notify(); });
    this.editor.on("blur", (_e, cx) => { this.typing.editor = false; cx.notify(); });

    if (!checking()) this.discover(cx);
    if (!checking()) {
      this.joinTopBar(cx);
      cx.timer.every(5000, (cx) => { if (this.guard.tick()) cx.notify(); });
    }
    // A changed copy of db-explorer: no update check, because an update would replace the changes.
    this.update = null;
  }

  input(name, placeholder, { change, submit, blur }) {
    const state = InputState.new({ placeholder });
    if (change) state.on("change", (_e, cx) => { change(state.value(), cx); cx.notify(); });
    if (submit) state.on("submit", (_e, cx) => submit(state.value(), cx));
    state.on("focus", (_e, cx) => { this.typing[name] = true; cx.notify(); });
    state.on("blur", (_e, cx) => { this.typing[name] = false; blur?.(cx); cx.notify(); });
    return state;
  }

  /** An input box of a dialog or a panel, by name. It is made once and used again. */
  fieldInput(name, value, { placeholder = "", change = null, submit = null, blur = null } = {}) {
    let f = this.fields[name];
    if (!f) {
      f = this.fields[name] = {};
      f.state = this.input(name, placeholder, {
        change: (v, cx) => { if (!f.quiet) f.change?.(v, cx); },
        submit: (v, cx) => (f.submit ? f.submit(v, cx) : this.dialog?.enter?.(cx)),
        blur: (cx) => f.blur?.(cx),
      });
    }
    Object.assign(f, { change, submit, blur });
    if (value !== undefined) { f.quiet = true; f.state.set_value(value ?? ""); f.quiet = false; }
    return f.state;
  }

  openDialog(dialog, cx) { this.menu = null; this.dialog = dialog; cx.notify(); }
  closeDialog(cx) { const d = this.dialog; this.dialog = null; d?.closed?.(cx); this.handle.focus(); cx.notify(); }

  /** Opens a menu at the pointer (event) or at a point of this pane ({ at: {x, y} }). */
  openMenu(event, items, cx, options = {}) {
    const zoom = settings().zoom || 1;
    const from = this.origin ?? { x: 0, y: 0 };
    const at = event.at ?? { x: (event.position.x - from.x) / zoom, y: (event.position.y - from.y) / zoom };
    this.menu = { at, items: items.filter((it) => it !== false), ...options };
    this.lastMenuAt = at; // a menu that opens another one opens it at the same place
    cx.notify();
  }

  // ---------------------------------------------------------------- loading

  // The saved connections, first in the list. One already confirmed as production stays so.
  async withSaved(others) {
    this.savedError = null;
    let saved = [];
    try {
      saved = K.parseSaved(await readTextFile(connectionsFile())).map((e) => {
        const conn = K.savedConnection(e);
        const old = this.conns.find((c) => c.id === conn.id);
        if (old?.confirmed && old.image === conn.image) conn.confirmed = true;
        return conn;
      });
    } catch (e) { this.savedError = `Saved connections: ${messageOf(e)}`; }
    return [...saved.sort((a, b) => a.name.localeCompare(b.name)), ...others.filter((c) => !c.saved)];
  }

  sortConns(list) {
    return [...list].sort((a, b) => (!a.saved) - (!b.saved) || (a.project || "~").localeCompare(b.project || "~")
      || (a.engine === "sqlite") - (b.engine === "sqlite") || a.id.localeCompare(b.id));
  }

  discover(cx) {
    this.discovering = true;
    cx.spawn(async (cx) => {
      try {
        // Saved connections do not wait for docker.
        await this.guard.load();
        if (!checking()) { this.conns = this.guard.apply(await this.withSaved(this.conns)); cx.notify(); }
        // Where docker talks to. A server, not this computer, needs a yes before any query.
        const target = checking() ? null : await exec("sh", ["-c", L.DOCKER_TARGET_SCRIPT], { timeout: 15000 }).catch(() => null);
        this.target = L.parseDockerTarget(target?.stdout ?? "");
        const allowed = JSON.parse((await readTextFile(allowedFile()).catch(() => null)) || "[]");
        this.target.allowed = !this.target.remote || allowed.includes(this.target.key);
        gate.blocked = this.target.allowed ? null
          : `Docker talks to "${this.target.name}" (${this.target.host}), not to this computer. Allow it in the sidebar first.`;
        let containers = [];
        let dockerError = null;
        try {
          const ids = (await docker(["ps", "-aq"], 20000)).stdout.split(/\s+/).filter(Boolean);
          const inspect = ids.length ? (await docker(["inspect", ...ids], 20000)).stdout : "[]";
          containers = L.parseContainers(inspect);
        } catch (e) {
          dockerError = messageOf(e);
        }
        const files = await this.findSqlite(containers).catch((e) => { this.sqliteError = messageOf(e); return []; });
        for (const c of [...containers, ...files]) if (this.conn(c.id)?.confirmed) c.confirmed = true;
        this.conns = this.sortConns(this.guard.apply(await this.withSaved([...containers, ...files])));
        for (const saved of await readSignins()) {
          const conn = this.conns.find((c) => c.id === saved.container);
          if (!conn) continue;
          try {
            conn.autoAuth = conn.auth;
            conn.auth = L.manualAuth({ ...saved, password: saved.password ? "keyring" : "" });
            conn.secret = saved.password ? { dir: this.secretDir, password: null, keyring: { container: conn.id, user: saved.user } } : null;
            conn.remembered = true;
          } catch { /* an entry that no longer passes the checks is ignored */ }
        }
        this.connsError = this.conns.length ? null : dockerError ?? "No MySQL, MariaDB or Postgres containers and no SQLite files found. Click + above to add a connection.";
        const wanted = props()?.container;
        // The first time: show the databases of the project you work in, or say that there is none.
        if (!this.scope && !wanted) this.scope = this.findScope();
        const mine = this.scope?.project ? this.conns.filter((c) => c.project === this.scope.project) : [];
        const first = this.conns.find((c) => c.id === wanted) ?? mine.find((c) => c.running)
          ?? (this.conns.filter((c) => c.running && !c.saved).length === 1 ? this.conns.find((c) => c.running && !c.saved) : null);
        // (A file counts as running: it opens on its own when it is the only database, or in your project.)
        if (first && !this.open[first.id]) this.toggleConn(first, cx);
        // A file just dropped on the sidebar opens.
        const dropped = this.afterDiscover && this.conns.find((c) => c.id === this.afterDiscover);
        this.afterDiscover = null;
        if (dropped && !this.open[dropped.id]?.expanded) this.toggleConn(dropped, cx);
        if (first && props()?.signin) this.openSignin(first, cx);
      } catch (e) {
        this.connsError = messageOf(e);
      }
      this.discovering = false;
      cx.notify();
    });
  }

  // The SQLite files in the folders of the spaces and terminals on this computer, and the files
  // dropped on the sidebar. A file in a project's folder belongs to that project.
  async findSqlite(containers) {
    if (checking()) return [];
    this.sqliteError = null;
    let folders = [];
    let projects = [];
    try {
      const local = spaces().filter((sp) => !sp.machine);
      const tabs = new Set(local.flatMap((sp) => sp.tabs.map((tb) => tb.id)));
      folders = [...local.map((sp) => sp.folder), ...panes().filter((p) => tabs.has(p.tab) && p.cwd).map((p) => p.cwd)].filter(Boolean);
    } catch { /* no window information */ }
    const places = L.sqlitePlaces(folders, home());
    // A project is a container's project with its folder, or else the folder of a space, by its name.
    const seen = new Set();
    for (const c of containers) if (c.project && c.folder && !seen.has(c.folder)) { seen.add(c.folder); projects.push({ project: c.project, folder: c.folder }); }
    for (const p of places) if (!seen.has(p)) { seen.add(p); projects.push({ project: p.split("/").at(-1), folder: p }); }
    this.droppedSqlite = JSON.parse((await readTextFile(sqliteFilesFile()).catch(() => null)) || "[]");
    const look = [...places, ...this.droppedSqlite];
    if (!look.length) return [];
    const r = await python(L.sqliteFindArgs(look), 20000);
    if (r.code !== 0) throw new Error(L.errorText(r.stderr) ?? r.stderr.trim());
    return L.sqliteConnections(JSON.parse(r.stdout || "[]"), projects, home());
  }

  // Files dropped on the sidebar: the SQLite ones are kept, and show from now on.
  dropSqlite(paths, cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await python(L.sqliteFindArgs(paths, 0), 20000);
        const found = JSON.parse(r.stdout || "[]").map(([path]) => path);
        if (!found.length) { notify({ title: "Not a SQLite file", body: paths.length === 1 ? paths[0] : `${paths.length} files`, level: "warning" }); return; }
        await exec("mkdir", ["-p", `${appHome()}/data/workdeck-db-explorer`]);
        const old = await readTextFile(sqliteFilesFile()).catch(() => null);
        const list = [...new Set([...JSON.parse(old || "[]"), ...found])];
        await writeTextFile(sqliteFilesFile(), JSON.stringify(list, null, 2), old);
        this.afterDiscover = `sqlite:${found[0]}`;
        this.refresh(cx);
      } catch (e) {
        notify({ title: "Could not add the file", body: messageOf(e), level: "error" });
      }
      cx.notify();
    });
  }

  // Removes a dropped file from the list. The file itself stays.
  forgetSqlite(conn, cx) {
    cx.spawn(async (cx) => {
      const old = await readTextFile(sqliteFilesFile()).catch(() => null);
      const list = JSON.parse(old || "[]").filter((p) => p !== conn.path);
      await writeTextFile(sqliteFilesFile(), JSON.stringify(list, null, 2), old).catch(() => {});
      if (this.sel?.connId === conn.id) this.sel = null;
      this.refresh(cx);
    });
  }

  // The folders you work in: the shown space's folder and the folders of its terminals.
  findScope() {
    let places = [];
    let label = "";
    try {
      const space = spaces().find((s) => s.active);
      if (space && !space.machine) {
        places = L.scopePlaces(space, panes());
        label = space.name;
      }
    } catch { /* no window information: show everything */ }
    const m = L.matchProject(this.conns.filter((c) => !c.saved), places, home());
    const short = (p) => (p ?? "").replace(home(), "~");
    if (m) return { project: m.project, folder: short(m.folder), place: short(m.place) };
    return { none: true, place: short(places[0] ?? ""), space: label };
  }

  // ---------------------------------------------------------------- the top bar
  // This setup's top bar draws the title, the tabs and the buttons. A copy is not told its pane, but commands reach
  // only the copies on screen: the one that gets "claim" is the DB Explorer of the tab in front.
  joinTopBar(cx) {
    this.born = Date.now();
    const alone = () => {
      const tab = spaces().find((s) => s.active)?.tabs?.find((x) => x.active)?.id;
      const mine = panes().filter((p) => p.tab === tab && p.mod === "workdeck-db-explorer");
      return mine.length === 1 ? mine[0].pane : null;
    };
    const ask = () => { const pane = this.pane ? null : alone(); if (pane) run(`workdeck-db-explorer.claim:${pane}`); };
    cx.spawn(async (cx) => {
      for (;;) {
        const [what, pane, act] = String(await nextCommand()).split(":");
        if (what === "claim" && !this.pane && pane && alone() === pane) { this.pane = pane; cx.notify(); }
        if ((what !== "top" && what !== "do") || !pane || pane !== this.pane) continue;
        this.act(act, cx);
        cx.notify();
      }
    });
    cx.timer.after(60, ask);
    cx.timer.every(400, (cx) => {
      ask();
      const has = JSON.stringify(layout() ?? null).includes('"workdeck-topbar"');
      if (has !== this.hasBar || (!this.pane && !this.late && Date.now() - this.born > 2000)) { this.hasBar = has; this.late = Date.now() - this.born > 2000; cx.notify(); }
    });
    this.hasBar = JSON.stringify(layout() ?? null).includes('"workdeck-topbar"');
  }

  /** What the top bar and keys.json can ask: `workdeck-db-explorer.do:<pane>:<act>`. */
  act(act, cx) {
    const table = this.sel?.table;
    if (act === "add") this.openConn(null, cx);
    else if (act === "refresh") this.refresh(cx);
    else if (act === "sys") this.toggleSystem(cx);
    else if (!this.sel) return;
    else if (this.tabsOf().some(([id]) => id === act)) this.showTab(act, cx);
    else if (act === "editing") { if (this.guard.editing(this.here())) this.guard.stop(this.here(), cx); else this.guard.turnOn(this.here(), this.sel.db, cx); }
    else if (act === "save") this.save(cx);
    else if (act === "review") this.pendingView()?.review(cx);
    else if (act === "discard") this.pendingView()?.discard(cx);
    else if (act === "undo") this.pendingView()?.undo?.(cx);
    else if (act === "copy-create") this.object.copyCreate(this.here(), this.sel.db, table, cx);
    else if (act === "export" && hasRows(table)) this.transfer.askExport(this.sel, cx);
    else if (act === "import" && table?.kind === "table") this.transfer.importCsv(this.sel, cx);
    else if (["add-row", "duplicate-row", "delete-rows", "row-panel"].includes(act) && this.tab === "data") this.rows.act(act, cx);
  }

  /** The view with changes to save: rows, columns, values or information. */
  pendingView() { return { data: this.rows, structure: this.structure, values: this.object, definition: this.object, info: this.info }[this.tab] ?? null; }
  save(cx) { this.pendingView()?.save(cx); }

  zoom() { return settings().zoom || 1; }
  here() { return this.sel ? this.conn(this.sel.connId) : null; }

  tabsOf(sel = this.sel) {
    if (!sel) return [];
    const making = this.structure.making;
    return [...(!sel.table ? [] : sel.table.kind === "type" && sel.table.tag !== "enum" ? OTHER_VIEWS : VIEWS[sel.table.kind] ?? OTHER_VIEWS), ...(making?.conn.id === sel.connId && making.db === sel.db ? [["new", "New table"]] : []), ["sql", "SQL"], ["diagram", "Diagram"], ["info", "Info"]];
  }

  toggleSystem(cx) { this.showSystem = !this.showSystem; store.set("showSystem", this.showSystem); cx.notify(); }

  /** Whether the top bar has the title and tabs, so none are drawn here. */
  inBar() { return Boolean(this.hasBar && (this.pane || !this.late)); }

  tellBar(busy, cx) {
    if (!this.pane) return;
    const conn = this.sel && !this.connForm && !this.signin ? this.conn(this.sel.connId) : null;
    const tb = conn ? this.sel.table : null;
    const own = this.conns.filter((c) => !c.saved && c.engine !== "sqlite");
    const state = {
      path: conn ? [conn.project, conn.name ?? conn.id, conn.engine === "sqlite" ? null : this.sel.db].filter(Boolean) : [],
      table: tb ? L.tableLabel(conn.engine, tb) : null,
      facts: tb ? [tb.partitions ? `${tb.partitions} partitions` : "", tb.estRows != null ? `≈ ${L.formatCount(tb.estRows)} rows` : "", tb.bytes ? L.formatBytes(tb.bytes) : ""].filter(Boolean).join(" · ") : "",
      tab: conn ? this.tab : null, tabs: conn ? this.tabsOf() : [], conn: conn ? conn.name ?? conn.id : "", kind: tb?.kind ?? null,
      env: conn ? { key: this.guard.env(conn).key, short: this.guard.env(conn).short } : null,
      editing: conn ? this.guard.editing(conn) : false, left: conn ? this.guard.left(conn) : null, sys: this.showSystem, busy: Boolean(busy),
      running: own.length ? `${own.filter((c) => c.running).length}/${own.length} running` : "",
    };
    const text = JSON.stringify(state);
    if (text === this.told) return;
    this.told = text;
    cx.timer.after(0, () => {
      const here = new Set(panes().map((p) => p.pane));
      setShared(TOP, { ...Object.fromEntries(Object.entries(shared(TOP) ?? {}).filter(([pane]) => here.has(pane))), [this.pane]: state });
    });
  }

  refresh(cx) {
    this.discover(cx);
    for (const conn of this.conns) {
      const cs = this.open[conn.id];
      if (!cs?.expanded) continue;
      this.loadDatabases(conn, cx);
      for (const [db, ds] of Object.entries(cs.dbs ?? {})) if (ds.items) this.loadItems(conn, db, cx);
    }
    if (this.sel?.table) this.reload(cx);
    if (this.tab === "info") this.info.load(cx);
    this.diagram.invalidate();
    if (this.tab === "diagram" && this.sel) this.diagram.load(this.conn(this.sel.connId), this.sel.db, readSql, cx);
    cx.notify();
  }

  conn(id) { return this.conns.find((c) => c.id === id); }

  toggleConn(conn, cx) {
    const cs = this.open[conn.id];
    if (cs) { cs.expanded = !cs.expanded; cx.notify(); return; }
    this.open[conn.id] = { expanded: true, dbs: {} };
    if (conn.running && (!conn.production || conn.confirmed)) this.loadDatabases(conn, cx);
    cx.notify();
  }

  confirmProduction(conn, cx) {
    conn.confirmed = true;
    if (conn.running) this.loadDatabases(conn, cx);
    cx.notify();
  }

  // Remembers a remote Docker connection as allowed, in the mod's data folder.
  allowTarget(cx) {
    const key = this.target?.key;
    if (!key) return;
    cx.spawn(async (cx) => {
      try {
        await exec("mkdir", ["-p", `${appHome()}/data/workdeck-db-explorer`]);
        const old = await readTextFile(allowedFile()).catch(() => null);
        const list = JSON.parse(old || "[]");
        if (!list.includes(key)) list.push(key);
        await writeTextFile(allowedFile(), JSON.stringify(list, null, 2), old);
        this.target.allowed = true;
        gate.blocked = null;
        for (const conn of this.conns) if (this.open[conn.id]?.expanded && conn.running) this.loadDatabases(conn, cx);
      } catch (e) {
        notify({ title: "Could not save", body: messageOf(e), level: "error" });
      }
      cx.notify();
    });
  }

  forgetTarget(cx) {
    const key = this.target?.key;
    cx.spawn(async (cx) => {
      const old = await readTextFile(allowedFile()).catch(() => null);
      const list = JSON.parse(old || "[]").filter((k) => k !== key);
      await writeTextFile(allowedFile(), JSON.stringify(list, null, 2), old).catch(() => {});
      this.target.allowed = false;
      gate.blocked = `Docker talks to "${this.target.name}" (${this.target.host}), not to this computer. Allow it in the sidebar first.`;
      cx.notify();
    });
  }

  loadDatabases(conn, cx) {
    const cs = this.open[conn.id];
    cs.loading = true;
    cs.error = null;
    cx.spawn(async (cx) => {
      try {
        const out = await readSql(conn, conn.auth.database, L.databasesSql(conn.engine));
        cs.databases = L.parseOutput(conn.engine, out).rows.map((r) => r[0]);
        const db = props()?.database ?? conn.auth.database;
        if (db && cs.databases.includes(db) && !cs.dbs[db]) this.toggleDb(conn, db, cx);
      } catch (e) {
        cs.error = messageOf(e);
      }
      cs.loading = false;
      cx.notify();
    });
  }

  startContainer(conn, cx) {
    const cs = this.open[conn.id];
    cs.loading = true;
    cs.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await docker(["start", conn.id], 60000);
        if (r.code !== 0) throw new Error(L.errorText(r.stderr) ?? r.stderr.trim());
        conn.running = true;
        conn.state = "running";
        // A database server needs a moment after the container starts.
        for (let i = 0; i < 15; i++) {
          try { await readSql(conn, conn.auth.database, "SELECT 1"); break; } catch { await cx.sleep(1000); }
        }
        this.loadDatabases(conn, cx);
      } catch (e) {
        cs.error = messageOf(e);
        cs.loading = false;
      }
      cx.notify();
    });
  }

  toggleDb(conn, db, cx) {
    const cs = this.open[conn.id];
    const ds = cs.dbs[db];
    this.selectContext(conn, db, null, cx);
    if (ds) { ds.expanded = !ds.expanded; cx.notify(); return; }
    cs.dbs[db] = { expanded: true };
    this.loadItems(conn, db, cx);
  }

  /** Reads everything in a database, for the list. */
  loadItems(conn, db, cx, then = null) {
    const ds = this.open[conn.id].dbs[db] ??= { expanded: true };
    ds.loading = true;
    ds.error = null;
    cx.spawn(async (cx) => {
      try {
        ds.items = parseCatalog(conn.engine, await readSql(conn, db, catalogSql(conn.engine, db)));
        // The open object takes the facts just read.
        if (this.sel?.connId === conn.id && this.sel.db === db && this.sel.table) this.sel.table = this.find(conn, db, this.sel.table) ?? this.sel.table;
        then?.(cx);
        const p = props();
        if (p?.table && p.container === conn.id && (p.database ?? conn.auth.database) === db && !this.openedFromProps) {
          const table = ds.items.find((x) => hasRows(x) && x.name === p.table);
          if (table) {
            this.openedFromProps = true;
            this.openTable({ connId: conn.id, db, table }, cx);
            if (p.diagram) this.diagram.mode = p.diagram;
            if (p.layout) this.diagram.style = p.layout;
            if (p.depth) this.diagram.depth = Number(p.depth);
            if (["min", "some", "all"].includes(p.columns)) this.diagram.columns = p.columns;
            if (p.help) this.diagram.help = true;
            if (p.tab) this.showTab(p.tab, cx);
            if (p.sql) { this.editor.set_value(p.sql); this.tab = "sql"; this.runQuery(cx); }
          }
        }
      } catch (e) {
        ds.error = messageOf(e);
      }
      ds.loading = false;
      cx.notify();
    });
  }

  items(conn, db) { return this.open[conn?.id]?.dbs?.[db]?.items ?? []; }

  /** An object of the list by name: find(conn, db, {name, schema, kind}). Without a kind: something with rows. */
  find(conn, db, o) {
    return this.items(conn, db).find((x) => x.name === o.name && (o.schema == null || (x.schema || "") === (o.schema || ""))
      && (o.kind ? x.kind === o.kind : hasRows(x)) && (!o.args || x.args === o.args) && (!o.table || x.table === o.table));
  }

  selectContext(conn, db, table, cx) {
    this.rows.leave(cx);
    this.sel = { connId: conn.id, db, table };
    const key = `sql:${conn.id}/${db}`;
    if (key !== this.sqlKey) {
      this.sqlKey = key;
      this.editor.set_value(store.get(key, STARTER_SQL));
      this.sql.grid = emptyGrid();
      this.sql.error = null;
      this.sql.info = "";
    }
    if (!this.tabsOf().some(([id]) => id === this.tab)) this.tab = this.tabsOf()[0][0];
    if (this.tab === "diagram") this.diagram.load(conn, db, readSql, cx);
    if (this.tab === "info") this.info.load(cx);
    cx.notify();
  }

  openTable({ connId, db, table }, cx, { reveal = true, tab = null } = {}) {
    const conn = this.conn(connId);
    if (!conn) return;
    const from = this.tab;
    this.selectContext(conn, db, table, cx);
    // In the diagram, a table picked in the list stays in the diagram, moved to the middle of the canvas.
    if (tab) this.tab = tab;
    else if (from === "diagram" && table.kind === "table") {
      this.diagram.pinMode();
      if (reveal) this.diagram.reveal = L.tableId(conn.engine, table.schema, table.name);
    } else if (["sql", "diagram"].includes(from)) this.tab = this.tabsOf()[0][0];
    if (tab === "info") this.info.load(cx);
    if (tab === "diagram") { this.diagram.reveal = L.tableId(conn.engine, table.schema, table.name); this.diagram.load(conn, db, readSql, cx); }
    if (hasRows(table)) { this.structure.open(cx); this.rows.open(cx); }
    if (table.kind !== "table") this.object.open(cx);
    cx.notify();
  }

  /** Reads the open object again. Changes that are not saved stay. */
  reload(cx) {
    const table = this.sel?.table;
    if (hasRows(table)) this.structure.load(cx); // and then the rows
    if (table && table.kind !== "table") this.object.open(cx);
  }

  /** After a change to what is in a database: the list and the diagram are read again. */
  changed(conn, db, cx, then = null) {
    this.diagram.invalidate(`${conn.id}/${db}`);
    if (this.open[conn.id]) this.loadItems(conn, db, cx, then); else then?.(cx);
    if (this.tab === "diagram") this.diagram.load(conn, db, readSql, cx);
  }

  /** The open object is gone: show the database instead. */
  closeObject(cx) { const { connId, db } = this.sel; this.selectContext(this.conn(connId), db, null, cx); }

  runQuery(cx) {
    if (!this.sel || this.sql.loading) return;
    const conn = this.conn(this.sel.connId);
    const text = this.editor.value();
    const range = this.editor.selected_range();
    const picked = range && range.end > range.start ? text.slice(range.start, range.end).trim() : L.statementAt(text, range?.start ?? text.length, conn.engine);
    const statement = picked.replace(/;\s*$/, "");
    if (!statement.trim() || !L.splitStatements(statement).length) { this.sql.error = "Write a statement first."; cx.notify(); return; }
    const db = this.sel.db;
    const effects = effectsOf(statement, conn.engine);
    const reads = L.isReadOnly(statement, conn.engine) && !effects.writes;
    const load = ++this.loads.sql;
    const started = Date.now();
    const show = (out) => {
      const ms = Date.now() - started;
      const r = L.parseOutput(conn.engine, out);
      const word = !r.rows.length && r.header.length === 1 && /^[A-Z][A-Z ]*\d*( \d+)*$/.test(r.header[0]);
      if (word || (!r.header.length && !r.rows.length)) {
        this.sql.grid = emptyGrid();
        this.sql.info = `${word ? r.header[0] : reads ? "No rows" : "Done"} · ${ms} ms`;
      } else {
        this.sql.grid = makeGrid(r.header, r.rows.slice(0, L.RESULT_LIMIT));
        const capped = reads && r.rows.length >= L.RESULT_LIMIT ? ` (limit ${L.RESULT_LIMIT})` : "";
        this.sql.info = `${r.rows.length} row${r.rows.length === 1 ? "" : "s"}${capped} · ${ms} ms`;
      }
    };
    const fail = (e) => { this.sql.error = messageOf(e); this.sql.grid = emptyGrid(); this.sql.info = ""; };
    if (!reads) {
      const danger = effects.drops || effects.empties;
      this.guard.run({
        conn, db, check: false, action: { type: "sql", sql: statement },
        scripts: [conn.engine === "mysql" ? L.runnable("mysql", statement) === statement ? `${statement};\nSELECT ROW_COUNT() AS affected_rows` : L.runnable("mysql", statement) : statement],
        review: {
          title: "Run this on the database?", confirm: "Run", danger, atomic: conn.engine === "pg",
          lines: statement.split("\n").map((text) => ({ text, tone: danger ? "drop" : "plain" })),
          warnings: danger ? [{ tone: "danger", title: effects.drops ? "This removes something from the database" : "This deletes all rows of a table", text: "This can't be undone." }] : [],
        },
        started: () => Object.assign(this.sql, { loading: true, error: null, info: "" }),
        done: (outs, cx) => { this.sql.loading = false; if (load === this.loads.sql) show(outs[0]); this.changed(conn, db, cx); if (this.sel?.table) this.reload(cx); },
        failed: (o) => { this.sql.loading = false; if (load === this.loads.sql) fail(o.state === "nothing" ? o.text : `${o.title}. ${o.text}`); },
      }, cx);
      return;
    }
    Object.assign(this.sql, { loading: true, error: null, info: "" });
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const out = await readSql(conn, db, statement, { limitRows: true });
        if (load === this.loads.sql) show(out);
      } catch (e) {
        if (load === this.loads.sql) fail(e);
      }
      if (load === this.loads.sql) this.sql.loading = false;
      cx.notify();
    });
  }

  /** Puts SQL at the end of the SQL tab's text, with the cursor in it. */
  openSql(conn, db, text, cx) {
    if (this.sel?.connId !== conn.id || this.sel.db !== db) this.selectContext(conn, db, null, cx);
    const before = this.editor.value().replace(/\s*$/, "");
    const all = `${before ? `${before}\n\n` : ""}${text.replace(/\s*$/, "")}\n`;
    this.editor.set_value(all);
    this.editor.set_selected_range({ start: all.length - 2, end: all.length - 2 });
    if (this.sqlKey) store.set(this.sqlKey, all);
    this.showTab("sql", cx);
    this.editor.focus();
  }

  queryTable(cx) {
    const conn = this.here();
    const t = this.sel.table;
    const name = conn.engine === "pg" ? `${L.ident("pg", t.schema)}.${L.ident("pg", t.name)}` : L.ident(conn.engine, t.name);
    this.openSql(conn, this.sel.db, `SELECT * FROM ${name} LIMIT 100;`, cx);
  }

  showTab(id, cx) {
    if (this.tab === "data" && id !== "data") this.rows.leave(cx);
    this.tab = id;
    if (id === "info") this.info.load(cx);
    if (id === "diagram" && this.sel) this.diagram.load(this.conn(this.sel.connId), this.sel.db, readSql, cx);
    cx.notify();
  }

  openFromDiagram(tb, cx) {
    const table = this.find(this.here(), this.sel.db, { name: tb.name, schema: tb.schema || "" }) ?? { name: tb.name, schema: tb.schema, kind: "table", estRows: null, bytes: null };
    const keep = this.tab;
    this.openTable({ connId: this.sel.connId, db: this.sel.db, table }, cx, { reveal: false });
    if (keep === "diagram") this.tab = "diagram";
    cx.notify();
  }

  // ---------------------------------------------------------------- events

  // Space is the diagram's hand tool, unless an input box or the SQL editor has the keyboard.
  diagramSpace(e, down, cx) {
    if (!down && e.key === "space" && this.diagram.space) { this.diagram.spaceKey(false, cx); return true; }
    if (this.tab !== "diagram" || e.key !== "space" || Object.values(this.typing).some(Boolean)) return false;
    if (down && e.modifiers && (e.modifiers.control || e.modifiers.alt || e.modifiers.platform)) return false;
    this.diagram.spaceKey(down, cx);
    cx.stop_propagation();
    return true;
  }

  onKey(e, cx) {
    const k = e.keystroke;
    const done = () => { cx.stop_propagation(); cx.notify(); };
    if (this.menu && e.key === "escape") { this.menu = null; done(); return; }
    if (this.dialog) {
      if (e.key === "escape") { this.closeDialog(cx); done(); } else if (k === "cmd-enter" && this.dialog.primary) { this.dialog.primary(cx); done(); }
      return;
    }
    if (this.diagramSpace(e, true, cx)) return;
    if ((k === "ctrl-enter" || k === "cmd-enter") && this.tab === "sql") { this.runQuery(cx); cx.stop_propagation(); return; }
    if (k === "cmd-s" && this.pendingView()) { this.save(cx); done(); return; }
    if (this.pendingView()?.key?.(e, cx)) { done(); return; }
    if (e.key === "escape") {
      if (this.tab === "diagram" && (this.diagram.closeMenu(cx) || this.diagram.closeHelp(cx) || this.diagram.clearSelection(cx) || this.diagram.exitAround(cx) || this.diagram.exitFull(cx))) { cx.stop_propagation(); return; }
      if (this.tab === "sql" && this.sql.grid.selected !== null) { this.sql.grid.selected = null; done(); }
    }
  }

  // ---------------------------------------------------------------- manual sign-in

  openSignin(conn, cx) {
    if (conn.saved) { this.openConn(conn, cx); return; }
    this.connForm = null;
    const f = this.form;
    const a = conn.auth;
    f.host.set_value(a.manual ? a.host : "");
    f.port.set_value(a.manual ? String(a.port || "") : "");
    f.user.set_value(a.manual ? a.user : L.signedInAs(conn));
    f.password.set_value("");
    f.database.set_value(a.database ?? "");
    this.signin = { connId: conn.id, testing: false, result: null };
    this.remember = Boolean(conn.remembered);
    cx.notify();
  }

  candidate() {
    const f = this.form;
    return L.manualAuth({ host: f.host.value(), port: f.port.value(), user: f.user.value(), password: f.password.value(), database: f.database.value() });
  }

  testSignin(cx) {
    const sg = this.signin;
    const conn = sg && this.conn(sg.connId);
    if (!conn || sg.testing) return;
    let auth;
    try { auth = this.candidate(); } catch (e) { sg.result = { ok: false, text: messageOf(e) }; cx.notify(); return; }
    sg.testing = true;
    sg.result = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (gate.blocked) throw new Error(gate.blocked);
        const secret = auth.password ? { dir: this.secretDir, password: this.form.password.value() } : null;
        const probe = { ...conn, auth };
        const r = await dockerWith(secret, L.dockerArgs(probe, auth.database, L.versionSql(conn.engine)), 20000);
        const err = L.errorText(r.stderr);
        if (err) throw new Error(err);
        const [version, who] = L.parseOutput(conn.engine, r.stdout).rows[0] ?? [];
        sg.result = { ok: true, text: `Connected: ${String(version ?? "").split(" ")[0]} as ${who ?? auth.user}` };
      } catch (e) {
        const m = messageOf(e);
        sg.result = { ok: false, text: L.isAuthError(m) ? `${m}. Check the user and the password.` : m };
      }
      sg.testing = false;
      cx.notify();
    });
  }

  useSignin(cx) {
    const sg = this.signin;
    const conn = sg && this.conn(sg.connId);
    if (!conn) return;
    let auth;
    try { auth = this.candidate(); } catch (e) { sg.result = { ok: false, text: messageOf(e) }; cx.notify(); return; }
    cx.spawn(async (cx) => {
      try {
        const password = this.form.password.value();
        const k = { container: conn.id, user: auth.user };
        if (conn.remembered && conn.auth.manual && (conn.auth.user !== auth.user || !this.remember)) await this.forgetSignin(conn);
        if (this.remember && this.keyring.available) {
          if (auth.password) await keyringStore(k, password, this.secretDir);
          await writeSignins((list) => [...list.filter((x) => x.container !== conn.id),
            { container: conn.id, host: auth.host, port: auth.port, user: auth.user, database: auth.database, password: Boolean(auth.password) }]);
          conn.remembered = true;
        }
        conn.secret = auth.password ? { dir: this.secretDir, password, keyring: conn.remembered ? k : null } : null;
        conn.autoAuth ??= conn.auth;
        conn.auth = auth;
        this.form.password.set_value("");
        this.signin = null;
        this.open[conn.id] = { expanded: true, dbs: {} };
        if (conn.running) this.loadDatabases(conn, cx);
      } catch (e) {
        sg.result = { ok: false, text: messageOf(e) };
      }
      cx.notify();
    });
  }

  automaticSignin(cx) {
    const conn = this.conn(this.signin?.connId);
    if (!conn?.autoAuth) return;
    conn.auth = conn.autoAuth;
    delete conn.autoAuth;
    delete conn.secret;
    if (conn.remembered) this.forgetSignin(conn);
    this.signin = null;
    this.open[conn.id] = { expanded: true, dbs: {} };
    if (conn.running) this.loadDatabases(conn, cx);
    cx.notify();
  }

  // Takes a remembered sign-in out of the keyring and the sign-ins file.
  async forgetSignin(conn) {
    const saved = (await readSignins()).find((x) => x.container === conn.id);
    if (saved) await keyringClear({ container: conn.id, user: saved.user });
    await writeSignins((list) => list.filter((x) => x.container !== conn.id)).catch(() => {});
    conn.remembered = false;
  }

  // The typed passwords leave with the tab: memory is dropped, and the private folder goes (it holds a
  // file only for the moment a command starts).
  async close() {
    this.rows.close();
    for (const conn of this.conns ?? []) delete conn.secret;
    await exec("rm", ["-rf", this.secretDir]).catch(() => {});
  }

  // "Remember": only with a system keyring. Without one, say what to install; nothing is saved then.
  rememberRow(t) {
    const kr = this.keyring;
    const on = this.remember && kr.available;
    const toggle = h_flex().id("dbx-remember").gap(8).items_center().px(6).h(28).rounded(6)
      .when(kr.available, (e) => e.cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => { this.remember = !this.remember; cx.notify(); }))
      .child(div().w(28).h(16).rounded(8).p(2).flex().bg(on ? t.accent : t.border).when(on, (e) => e.justify_end())
        .child(div().w(12).h(12).rounded(6).bg(t.background)))
      .child(div().text_size(12).text_color(kr.available ? t.foreground : t.dim).child("Remember in the system keyring"));
    const hint = kr.available
      ? (on ? "The password goes to your keyring (GNOME Keyring or KWallet); host, port, user and database go to a file without it." : "Off: the sign-in is forgotten when the tab closes.")
      : kr.mac
        ? "Remembering sign-ins is not available on macOS yet. The sign-in is forgotten when the tab closes."
        : "To remember sign-ins, install secret-tool: sudo apt install libsecret-tools (Fedora: sudo dnf install libsecret, Arch: sudo pacman -S libsecret), then open a new tab. Until then, the sign-in works and is forgotten when the tab closes.";
    return v_flex().gap(4).child(toggle).child(div().max_w(560).pl(6).text_size(11).text_color(kr.available ? t.dim : t.ansi3).child(hint));
  }

  signinView(t) {
    const sg = this.signin;
    const conn = this.conn(sg.connId);
    const field = (label, key, hint) => v_flex().gap(4)
      .child(h_flex().gap(8).items_baseline().child(div().text_size(11).text_color(t.muted).child(label)).when(Boolean(hint), (e) => e.child(div().text_size(10).text_color(t.dim).child(hint))))
      .child(this.inputBox(`f-${key}`, this.form[key], t, 360));
    const button = (id, label, onClick, primary = false) => div().id(id).h(28).px(12).flex().items_center().rounded(6).text_size(12)
      .border_1().border_color(primary ? t.accent : t.border).bg(primary ? t.accent : t.background)
      .text_color(primary ? t.accent_foreground : t.foreground).cursor_pointer().hover((s) => s.bg(primary ? t.accent : t.hover))
      .on_click((_e, cx) => onClick(cx)).child(label);
    const r = sg.result;
    return v_flex().id("dbx-signin").flex_1().min_w(0).h_full().overflow_y_scrollbar().p(28).gap(18)
      .child(v_flex().gap(6)
        .child(div().text_size(16).font_semibold().child(`Sign in to ${conn.id}`))
        .child(div().text_size(12).text_color(t.muted).child("Use this when the automatic sign-in does not work, or to connect as another user.")))
      .child(v_flex().gap(12)
        .child(field("Host", "host", "seen from inside the container; empty means its own server"))
        .child(field("Port", "port", conn.engine === "mysql" ? "empty means 3306" : "empty means 5432"))
        .child(field("User", "user"))
        .child(field("Password", "password", "Enter tests the connection"))
        .child(field("Database", "database", "optional")))
      .child(this.rememberRow(t))
      .child(h_flex().gap(8)
        .child(button("dbx-test", sg.testing ? "Testing…" : "Test connection", (cx) => this.testSignin(cx)))
        .child(button("dbx-use", "Use this sign-in", (cx) => this.useSignin(cx), true))
        .when(Boolean(conn.autoAuth), (e) => e.child(button("dbx-auto", "Back to automatic sign-in", (cx) => this.automaticSignin(cx))))
        .child(button("dbx-cancel", "Cancel", (cx) => { this.signin = null; cx.notify(); })))
      .when(Boolean(r), (e) => e.child(div().text_size(12).text_color(r.ok ? t.done : t.ansi1).child(r.text)))
      .child(div().text_size(11).text_color(t.dim).max_w(560).child("Unless it is remembered in the keyring, the password stays only in this tab's memory and is forgotten when the tab closes. For each query it passes through a private file that is deleted the moment it is read. It never appears in a command line. Sessions stay read-only unless you allow changes."));
  }

  // ---------------------------------------------------------------- saved connections

  // The form: empty for a new connection, filled for one to edit.
  openConn(conn, cx) {
    const e = conn?.saved ?? {};
    const f = this.form;
    f.name.set_value(e.name ?? "");
    f.host.set_value(e.host ?? "");
    f.port.set_value(e.port ?? "");
    f.user.set_value(e.user ?? "");
    f.password.set_value("");
    f.database.set_value(e.database ?? "");
    this.signin = null;
    this.connForm = { id: e.id ?? null, hadPassword: Boolean(e.password), ssl: Boolean(e.ssl), busy: null, result: null, removing: false };
    cx.notify();
  }

  // An empty password keeps the saved one.
  connCandidate() {
    const f = this.form;
    const cf = this.connForm;
    cf.newId ??= K.newId();
    const typed = f.password.value();
    const entry = K.savedEntry({
      id: cf.id ?? cf.newId, name: f.name.value(), host: f.host.value(), port: f.port.value(), user: f.user.value(),
      database: f.database.value(), ssl: cf.ssl, password: Boolean(typed) || cf.hadPassword,
    });
    return { entry, typed };
  }

  connAction(busy, cx, work) {
    const cf = this.connForm;
    if (!cf || cf.busy) return;
    cf.busy = busy;
    cf.result = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await work(cf, cx); } catch (e) {
        const m = messageOf(e);
        cf.result = { ok: false, text: L.isAuthError(m) ? `${m}. Check the user and the password.` : m };
      }
      cf.busy = null;
      cx.notify();
    });
  }

  testConn(cx) {
    this.connAction("test", cx, async (cf) => {
      const { entry, typed } = this.connCandidate();
      const out = await runSaved(entry, entry.database, L.versionSql("pg"), {}, typed ? { dir: this.secretDir, password: typed } : null);
      const [version, who] = L.parseOutput("pg", out).rows[0] ?? [];
      cf.result = { ok: true, text: `Connected: ${String(version ?? "").split(" ").slice(0, 2).join(" ")} as ${who ?? entry.user}` };
    });
  }

  saveConn(cx) {
    this.connAction("save", cx, async (cf, cx) => {
      const { entry, typed } = this.connCandidate();
      if (typed) {
        const r = await exec("sh", ["-c", K.KEYCHAIN_STORE, "sh", await secretFile(this.secretDir, typed), entry.id, K.keychainLabel(entry.name)], { timeout: 60000 });
        if (r.code !== 0) throw new Error("The Keychain did not take the password. Nothing was saved.");
      }
      try {
        await changeSaved((list) => (list.some((e) => e.id === entry.id) ? list.map((e) => (e.id === entry.id ? entry : e)) : [...list, entry]));
      } catch (e) {
        if (typed && !cf.id) await exec("security", K.keychainClearArgs(entry.id)).catch(() => {});
        throw e;
      }
      this.form.password.set_value("");
      if (this.connForm === cf) this.connForm = null;
      const id = `pg:${entry.id}`;
      if (this.sel?.connId === id) this.sel = null;
      delete this.open[id];
      this.conns = await this.withSaved(this.conns);
      this.connsError = null;
      this.diagram.invalidate();
      const conn = this.conn(id);
      if (conn) this.toggleConn(conn, cx);
    });
  }

  // The first click asks, the second removes the entry and its password.
  removeConn(cx) {
    if (!this.connForm.removing) { this.connForm.removing = true; cx.notify(); return; }
    this.connAction("remove", cx, async (cf) => {
      await changeSaved((list) => list.filter((e) => e.id !== cf.id));
      if (cf.hadPassword) await exec("security", K.keychainClearArgs(cf.id)).catch(() => {});
      this.connForm = null;
      const id = `pg:${cf.id}`;
      if (this.sel?.connId === id) this.sel = null;
      this.conns = await this.withSaved(this.conns.filter((c) => c.id !== id));
      delete this.open[id];
    });
  }

  connView(t) {
    const cf = this.connForm;
    const field = (label, key, hint, width = 360) => v_flex().gap(4)
      .child(h_flex().gap(8).items_baseline().child(div().text_size(11).text_color(t.muted).child(label)).when(Boolean(hint), (e) => e.child(div().text_size(10).text_color(t.dim).child(hint))))
      .child(this.inputBox(`f-${key}`, this.form[key], t, width));
    const button = (id, label, onClick, kind = "") => div().id(id).h(28).px(12).flex().items_center().rounded(6).text_size(12)
      .border_1().border_color(kind === "primary" ? t.accent : kind === "danger" ? t.ansi1 : t.border).bg(kind === "primary" ? t.accent : t.background)
      .text_color(kind === "primary" ? t.accent_foreground : kind === "danger" ? t.ansi1 : t.foreground).cursor_pointer().hover((s) => s.bg(kind === "primary" ? t.accent : t.hover))
      .on_click((_e, cx) => onClick(cx)).child(label);
    const r = cf.result;
    return v_flex().id("dbx-conn").flex_1().min_w(0).h_full().overflow_y_scrollbar().p(28).gap(18)
      .child(v_flex().gap(6)
        .child(div().text_size(16).font_semibold().child(cf.id ? "Edit connection" : "Add connection"))
        .child(div().text_size(12).text_color(t.muted).child("A PostgreSQL server on this Mac or another computer. It does not need Docker.")))
      .child(v_flex().gap(12)
        .child(field("Name", "name", "optional, shown in the sidebar"))
        .child(h_flex().gap(12).child(field("Host", "host", "", 260)).child(field("Port", "port", "empty: 5432", 88)))
        .child(field("User", "user"))
        .child(field("Password", "password", cf.hadPassword ? "empty keeps the saved one" : "Enter tests the connection"))
        .child(field("Database", "database", "optional; empty connects to postgres"))
        .child(h_flex().id("dbx-ssl").w(360).gap(8).items_center().px(6).h(28).rounded(6).cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip("Off: the connection is encrypted when the server offers it. On: it fails when the server does not.")
          .on_click((_e, cx) => { cf.ssl = !cf.ssl; cx.notify(); })
          .child(div().w(28).h(16).rounded(8).p(2).flex().bg(cf.ssl ? t.accent : t.border).when(cf.ssl, (e) => e.justify_end())
            .child(div().w(12).h(12).rounded(6).bg(t.background)))
          .child(div().text_size(12).child("Require encryption (SSL)"))))
      .child(h_flex().gap(8)
        .child(button("dbx-conn-test", cf.busy === "test" ? "Testing…" : "Test connection", (cx) => this.testConn(cx)))
        .child(button("dbx-conn-save", cf.busy === "save" ? "Saving…" : "Save", (cx) => this.saveConn(cx), "primary"))
        .child(button("dbx-conn-cancel", "Cancel", (cx) => { this.form.password.set_value(""); this.connForm = null; cx.notify(); }))
        .when(Boolean(cf.id), (e) => e.child(button("dbx-conn-remove", cf.removing ? "Click again to remove" : "Remove", (cx) => this.removeConn(cx), "danger"))))
      .when(Boolean(r), (e) => e.child(div().max_w(560).text_size(12).text_color(r.ok ? t.done : t.ansi1).child(r.text)))
      .child(div().text_size(11).text_color(t.dim).max_w(560).child("The password is saved in your macOS Keychain. The other details go to a file on this Mac without it. Sessions stay read-only unless you allow changes."));
  }

  clickTree(row, cx) {
    if (!row) return;
    this.menu = null;
    if (["conn", "db", "object"].includes(row.kind) && this.connForm && !this.connForm.busy) { this.form.password.set_value(""); this.connForm = null; }
    if (row.kind === "conn") {
      this.toggleConn(row.conn, cx);
      // A SQLite file is its own database.
      if (row.conn.engine === "sqlite") this.selectContext(row.conn, "main", null, cx);
    } else if (row.kind === "db") this.toggleDb(row.conn, row.db, cx);
    else if (row.kind === "schema" || row.kind === "group") {
      if (!this.filter.trim()) {
        if (row.expanded === row.start) this.folds[row.key] = !row.expanded; else delete this.folds[row.key];
        store.set("folds", this.folds);
        cx.notify();
      }
    } else if (row.kind === "object") this.openTable({ connId: row.conn.id, db: row.db, table: row.object }, cx);
    else if (row.kind === "start") this.startContainer(row.conn, cx);
    else if (row.kind === "confirm") this.confirmProduction(row.conn, cx);
    else if (row.kind === "signin") this.openSignin(row.conn, cx);
    else if (row.kind === "forget") this.forgetSqlite(row.conn, cx);
  }

  copy(text, cx) {
    cx.write_to_clipboard(text ?? "NULL");
    notify({ title: "Copied", level: "success", timeout: 1000 });
  }

  // ---------------------------------------------------------------- view parts

  inputBox(id, state, t, width) { return inputBox(t, id, state, { width, focused: this.typing[id] }); }

  // No database container belongs to the project you work in: say so, once, so the full list is no surprise.
  scopeBanner(t) {
    const s = this.scope;
    return h_flex().flex_none().gap(6).px(12).py(8).items_start().bg(t.raised).border_b(1).border_color(t.border).text_size(11)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().font_semibold().child("No database for this project"))
        .child(div().text_color(t.muted).child(s.place
          ? `No database container belongs to ${s.place}. All databases show.`
          : "This space has no project folder. All databases show.")))
      .child(div().id("dbx-scope-close").flex_none().px(6).rounded(5).text_color(t.muted).cursor_pointer().hover((x) => x.bg(t.hover))
        .tooltip("Hide this message").on_click((_e, cx) => { this.scope = { ...s, hidden: true }; cx.notify(); }).child("✕"));
  }

  // A newer release is on GitHub: what it is, and a way to install it, read about it, or hush.
  updateBanner(t) {
    const u = this.update;
    const link = (id, label, tooltip, onClick, solid = false) => div().id(id).flex_none().px(8).h(22).flex().items_center().rounded(5).text_size(11)
      .when(solid, (e) => e.bg(t.accent).text_color(t.accent_foreground).font_semibold())
      .when(!solid, (e) => e.text_color(t.muted).hover((s) => s.bg(t.hover)))
      .cursor_pointer().tooltip(tooltip).on_click((_e, cx) => onClick(cx)).child(label);
    const hide = (cx, fn) => { this.update = null; cx.notify(); cx.spawn(async () => { await fn(); }); };
    const body = u.done
      ? `Version ${u.latest} is installed. Open a new tab to use it.`
      : u.busy ? `Installing version ${u.latest}…`
        : u.kind === "link" ? `Version ${u.latest} is available (you have ${u.current}). This mod is a link to a folder: run "git pull" in ${u.target}.`
          : `Version ${u.latest} is available. You have ${u.current}.`;
    return v_flex().flex_none().gap(6).px(12).py(8).bg(t.raised).border_b(1).border_color(t.border).text_size(11)
      .child(div().font_semibold().child(u.done ? "DB Explorer is up to date" : "A new version of DB Explorer"))
      .child(div().text_color(t.muted).child(body))
      .when(Boolean(u.error), (e) => e.child(div().text_color(t.ansi1).child(u.error)))
      .when(!u.busy, (e) => e.child(h_flex().gap(4).flex_wrap()
        .when(Boolean(u.done), (e) => e
          .child(link("dbx-up-open", "Open a new tab", "Open DB Explorer again, with the new version", (cx) => { run("tab.new", { mod: "workdeck-db-explorer", name: "DB Explorer" }); this.update = null; cx.notify(); }, true)))
        .when(!u.done && u.kind !== "link", (e) => e
          .child(link("dbx-up-install", "Update", `Download release ${u.latest} from GitHub and install it in place of ${u.current}`, (cx) => this.installUpdate(cx), true)))
        .when(!u.done, (e) => e
          .child(link("dbx-up-notes", "What's new", u.notes, () => { openLink(u.notes); }))
          .child(link("dbx-up-skip", "Not now", `Say nothing until a version newer than ${u.latest}`, (cx) => hide(cx, () => skipVersion(u.latest))))
          .child(link("dbx-up-off", "Stop checking", "No more checks for new versions. Delete data/workdeck-db-explorer/updates.json to check again.", (cx) => hide(cx, stopChecking))))));
  }

  installUpdate(cx) {
    const u = this.update;
    if (!u || u.busy) return;
    u.busy = true;
    u.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await installVersion(u.latest);
        u.done = true;
        notify({ title: `DB Explorer ${u.latest} installed`, body: "Open a new DB Explorer tab to use it.", level: "success", timeout: 8000 });
      } catch (e) {
        u.error = `The update failed, nothing changed: ${messageOf(e)}`;
      }
      u.busy = false;
      cx.notify();
    });
  }

  // Docker talks to another machine: say so plainly, and ask before the first query.
  targetBanner(t) {
    const tg = this.target;
    const link = (id, label, onClick) => div().id(id).flex_none().px(8).h(22).flex().items_center().rounded(5).text_size(11).font_semibold()
      .bg(t.background).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover)).on_click((_e, cx) => onClick(cx)).child(label);
    return v_flex().flex_none().gap(6).px(12).py(8).bg(t.ansi1).text_color(t.accent_foreground).text_size(11)
      .child(div().font_semibold().child(`Docker talks to "${tg.name}", not to this computer`))
      .child(div().truncate().tooltip(tg.host).child(tg.host))
      .child(div().child(tg.allowed ? "Allowed. Queries run on that machine." : "The containers below are on that machine. Nothing runs until you allow it."))
      .child(h_flex().gap(6).child(tg.allowed ? link("dbx-forget", "Forget", (cx) => this.forgetTarget(cx)) : link("dbx-allow", "Allow this connection", (cx) => this.allowTarget(cx))));
  }

  grid(id, grid, t, emptyText) {
    const pick = (r, _i, _e, cx) => { grid.selected = grid.selected === r ? null : r; this.handle.focus(); cx.notify(); };
    return h_flex().flex_1().min_h(0).min_w(0).child(drawGrid(t, id, grid, { empty: emptyText, onCell: pick }))
      .when(grid.selected !== null && Boolean(grid.rows[grid.selected]), (e) => e.child(this.inspector(grid, t)));
  }

  inspector(grid, t) {
    const row = grid.rows[grid.selected];
    return v_flex().id("dbx-inspector").w(320).flex_none().h_full().min_h(0).border_l(1).border_color(t.border).bg(t.surface)
      .child(h_flex().h(32).flex_none().px(10).gap(6).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().text_size(12).child(`Row ${grid.selected + 1}`))
        .child(div().flex_1())
        .child(button(t, "dbx-copy-row", "Copy row", (cx) => this.copy(row.map((v) => v ?? "NULL").join("\t"), cx), { tooltip: "Copy as tab-separated values" }))
        .child(div().id("dbx-close-inspector").w(22).h(22).flex().items_center().justify_center().rounded(5).cursor_pointer()
          .hover((s) => s.bg(t.hover)).tooltip("Close (Esc)").on_click((_e, cx) => { grid.selected = null; cx.notify(); }).child("×")))
      .child(v_flex().id("dbx-inspector-body").flex_1().min_h(0).overflow_y_scrollbar().p(8).gap(6)
        .children(grid.header.map((name, i) => {
          const value = row[i];
          return v_flex().id(`dbx-field-${i}`).gap(2).p(6).rounded(5).cursor_pointer().hover((s) => s.bg(t.hover))
            .tooltip("Click to copy").on_click((_e, cx) => this.copy(value, cx))
            .child(div().text_size(10).text_color(t.dim).child(name))
            .child(div().text_size(12).font_family(mono())
              .text_color(value === null ? t.dim : t.foreground).child(value === null ? "NULL" : value.length > 2000 ? `${value.slice(0, 2000)}…` : value || " "));
        })));
  }

  tabs(t) {
    return h_flex().h(34).flex_none().px(6).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .children(this.tabsOf().map(([id, label]) => div().id(`dbx-tab-${id}`).h_full().px(12).flex().items_center().text_size(12)
        .border_b(2).border_color(this.tab === id ? t.accent : t.chrome).text_color(this.tab === id ? t.foreground : t.muted)
        .when(this.tab === id, (e) => e.font_semibold())
        .cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.showTab(id, cx)).child(label)));
  }

  /** The title line, only in a layout whose top bar does not draw it. */
  header(t) {
    const conn = this.here();
    const tb = this.sel.table;
    const env = this.guard.env(conn), on = this.guard.editing(conn), left = this.guard.left(conn);
    const parts = [conn.project, conn.name ?? conn.id, conn.engine === "sqlite" ? null : this.sel.db].filter(Boolean);
    return h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(on && env.key === "production" ? t.ansi1 : t.border)
      .child(div().flex_none().text_color(t.dim).text_size(12).child(parts.join("  ›  ")))
      .when(Boolean(tb), (e) => e.child(kindIcon(t, tb.kind)).child(div().min_w(0).truncate().font_semibold().child(L.tableLabel(conn.engine, tb))))
      .child(tag(env.short, this.guard.envColor(t, conn)))
      .child(div().flex_1())
      .child(div().flex_none().text_size(11.5).text_color(on ? this.guard.envColor(t, conn) : t.muted).child(on ? `Editing${left ? `, ${left} min left` : " on"}` : "Read-only"))
      .child(button(t, "dbx-editing", on ? "Stop" : "Turn on editing", (cx) => this.act("editing", cx)));
  }

  errorBar(text, t) {
    return div().flex_none().px(14).py(8).border_b(1).border_color(t.border).text_size(12).text_color(t.ansi1).child(text);
  }

  sqlView(t) {
    const q = this.sql;
    const conn = this.here();
    const writes = this.guard.editing(conn);
    const height = Math.max(140, Math.min(320, Math.round((this.size?.height ?? 700) * 0.32)));
    return v_flex().flex_1().min_h(0)
      .child(div().h(height).flex_none().border_b(1).border_color(this.typing.editor ? t.accent : t.border)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Editor.new(this.editor).size_full()))
      .child(h_flex().h(40).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border)
        .child(button(t, "dbx-run", q.loading ? "Running…" : "Run", (cx) => this.runQuery(cx), { kind: "primary", hint: "⌃↵", tooltip: "Run the selection, or the statement under the cursor" }))
        .child(h_flex().id("dbx-writes").gap(6).items_center().cursor_pointer().px(6).h(26).rounded(6).hover((s) => s.bg(t.hover))
          .tooltip(writes ? "Statements can change the database" : "Only statements that read run")
          .on_click((_e, cx) => { this.sql.error = null; this.act("editing", cx); cx.notify(); })
          .child(toggle(t, writes, this.guard.env(conn).key === "production" ? t.ansi1 : t.ansi3))
          .child(div().text_size(12).text_color(writes ? t.foreground : t.muted).child(writes ? "Editing on" : "Read-only")))
        .child(div().flex_1())
        .child(div().text_size(11).text_color(t.muted).child(q.info)))
      .when(Boolean(q.error), (e) => e.child(this.errorBar(q.error, t)))
      .child(this.grid("dbx-sql", q.grid, t, q.loading ? "Running…" : q.info ? q.info : "Results appear here."));
  }

  welcome(t) {
    const saved = this.conns.filter((c) => c.saved).length;
    const containers = this.conns.filter((c) => !c.saved && c.engine !== "sqlite");
    const running = containers.filter((c) => c.running).length;
    const files = this.conns.length - containers.length - saved;
    const found = [
      saved ? `${saved} saved connection${saved === 1 ? "" : "s"}.` : "",
      containers.length ? `${containers.length} database container${containers.length === 1 ? "" : "s"} found, ${running} running.` : "",
      files ? `${files} SQLite file${files === 1 ? "" : "s"} found.` : "",
    ].filter(Boolean).join(" ");
    return v_flex().flex_1().min_w(0).h_full().items_center().justify_center().gap(8).text_color(t.muted)
      .child(div().text_size(16).font_semibold().text_color(t.foreground).child("DB Explorer"))
      .child(div().text_size(12).child(found || (this.discovering ? "Looking for database containers and SQLite files…" : "No databases found.")))
      .child(div().text_size(12).text_color(t.dim).child("Pick a database on the left, or click + in the top bar to add a connection."))
      .child(div().text_size(12).text_color(t.dim).child("To add a SQLite file, drop it on the sidebar."));
  }

  render(cx) {
    const t = theme();
    const busy = this.discovering || Object.values(this.open).some((c) => c.loading || Object.values(c.dbs ?? {}).some((d) => d.loading));
    const main = this.connForm ? this.connView(t) : this.signin ? this.signinView(t) : !this.sel
      ? this.welcome(t)
      : v_flex().flex_1().min_w(0).h_full().min_h(0)
        .when(!(this.tab === "diagram" && this.diagram.full), (e) => (this.inBar() ? e : e.child(this.header(t)).child(this.tabs(t))))
        .child(this.tab === "data" ? this.rows.render(t, cx)
          : this.tab === "structure" ? this.structure.render(t, cx)
            : this.tab === "values" || this.tab === "definition" ? this.object.render(t, this.tab, cx)
              : this.tab === "info" ? this.info.render(t, cx)
                : this.tab === "new" ? this.structure.renderNew(t)
                : this.tab === "diagram" ? this.diagram.render(this, t, cx)
                  : this.sqlView(t));
    const full = this.sel && this.tab === "diagram" && this.diagram.full;
    this.tellBar(busy, cx);
    const zoom = settings().zoom || 1;
    const size = this.size && { width: this.size.width / zoom, height: this.size.height / zoom };
    return h_flex().id("dbx").relative().size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      // Where this pane starts in the window: menus open at the pointer.
      .on_mouse_move((e) => { if (e.bounds) this.origin = { x: e.bounds.x, y: e.bounds.y }; })
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx))
      .on_key_up((e, cx) => { this.diagramSpace(e, false, cx); })
      .when(!full, (e) => e.child(this.sidebar.render(t, busy)))
      .child(main)
      .when(Boolean(this.dialog), (e) => e.child(this.dialog.render(t, size)))
      .when(Boolean(this.menu), (e) => e.child(menu(t, "dbx-menu", this.menu.at, this.menu.items, size, (cx) => { this.menu = null; cx.notify(); }, this.menu)));
  }
}
