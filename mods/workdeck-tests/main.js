// The Tests tab of a space: its cases and the editor of one case. The files are read, checked, saved and run by
// tests.mjs; the logic of the draft is in model.js; workdeck-topbar draws the title, the environment and the Run buttons
// from shared "workdeck-tests.top" and sends back what was pressed. The tab has no header of its own.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, VirtualListScrollHandle } from "gpui-base";
import { checking, home, nextCommand, openOverlay, panes, props, run, setShared, settings, shared, spaces, theme, watchFolder, focused } from "herdr";
import * as api from "./api.js";
import * as M from "./model.js";
import { listView } from "./list-view.js";
import { editorView, footerView, messagesView } from "./editor-view.js";
import { scriptView } from "./script-view.js";
import { askNeed, askNew, askRemove, askLeave, askRun, drawDialog } from "./dialogs.js";
import { Fields, button, menu, notice } from "./ui.js";
import { underBar, underBox } from "./menu-place.js";
import { runsList, runPage } from "./runs-view.js";
import { overview } from "./overview-view.js";
import { runsActions } from "./runs-actions.js";
import { AddWindow } from "./add-window.js";
import { secretsActions } from "./secrets-actions.js";
import { secretsPage, stoppedCard } from "./secrets-view.js";
import { startupActions } from "./startup-actions.js";
import { askStartup } from "./startup-dialogs.js";
import { readStartup } from "./startup-model.js";
import { startupPage } from "./startup-view.js";
import { sendActions } from "./send-actions.js";
import { signInsActions } from "./signins-actions.js";
import { signInsPage } from "./signins-view.js";
import { wholeWindow } from "./output-window.js";

const TOP = "workdeck-tests.top"; // { space: what the top bar draws for that space's Tests tab }

export default class Tests extends View {
  init(_props, cx) {
    if (props()?.add) { this.adding = new AddWindow(this, cx); return; } // the window that adds Playwright
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    const active = spaces().find((s) => s.active);
    this.space = props()?.space ?? active?.id;
    const space = spaces().find((s) => s.id === this.space) ?? active;
    this.machine = space?.machine ?? null;
    this.folder = props()?.folder || space?.folder || home();
    this.hits = new Map();
    this.fields = new Fields(this);
    this.data = null;
    this.draft = null;
    this.original = null;
    this.meta = { file: "", seen: null, isNew: false };
    this.live = {}; // the states a run has told, over the last results
    this.running = null;
    this.query = "";
    this.folded = this.stored("folded") ?? {};
    this.env = this.stored("env");
    this.view = this.stored("view") ?? "overview";
    this.runs = null;
    this.runPage = "list";
    this.runData = null;
    this.runCase = null;
    this.runFilter = "all";
    this.scriptText = null;
    this.scriptState = "none";
    this.secrets = null;
    this.boot = null; // the startup steps of the chosen environment, with their state
    this.stepDraft = null;
    this.starting = null;
    this.stopped = null;
    this.signs = null; // the sign-ins, with the cases that use each
    this.signDraft = null;
    this.visible = true;
    this.codeScroll = VirtualListScrollHandle.new();
    this.wholeScroll = VirtualListScrollHandle.new();
    this.sent = null; // what was sent to an agent, newest first
    this.whole = null; // the "Whole output" window
    if (checking() || this.machine) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const [what, key, act, ...rest] = String(await nextCommand()).split(":");
        if (key !== this.space) continue;
        if (what === "top") this.fromBar(act, cx, rest);
        else if (what === "do" && act === "press") {
          const hit = this.hits.get(rest.join(":"));
          if (hit) hit(cx); else console.log(`workdeck-tests: nothing to press called ${rest.join(":")}; there is: ${[...this.hits.keys()].join(" ")}`);
        } else if (what === "do" && act === "type") {
          const f = this.fields.all.get(rest[0]);
          if (f) { f.state.set_value(rest.slice(1).join(":")); f.changed(cx); } else console.log(`workdeck-tests: no field ${rest[0]}; there is: ${[...this.fields.all.keys()].join(" ")}`);
        }
        cx.notify();
      }
    });
    cx.spawn(async (cx) => {
      await this.load(cx);
      if (this.data && !this.data.empty) { await this.loadSecrets(cx); await this.loadSent(cx); }
    });
  }

  async close() {
    this.closed = true;
    this.dialog?.onClose?.();
    this.watching?.cancel();
    for (const dir of [this.running?.dir, this.starting?.dir]) if (dir) await api.stop(dir).then(() => api.forget(dir)).catch(() => {});
  }

  stored(key) { try { const v = localStorage.getItem(`${key}:${this.folder}`); return v === null ? null : JSON.parse(v, (_k, x) => (x === "\u0000none" ? undefined : x)); } catch { return null; } }
  store(key, value) {
    const text = value === null ? null : JSON.stringify(value, function (_k, x) { return x === undefined && Array.isArray(this) ? "\u0000none" : x; });
    this.kept ??= {};
    if (this.kept[key] === text) return;
    this.kept[key] = text;
    try { if (text === null) localStorage.removeItem(`${key}:${this.folder}`); else localStorage.setItem(`${key}:${this.folder}`, text); } catch { /* a convenience */ }
  }

  // ---------------------------------------------------------------- reading

  /** Reads the files again. Calls made while one reads are answered by one more read after it. */
  load(cx) {
    if (this.reading) { this.again = true; return this.reading; }
    this.reading = (async () => {
      do {
        this.again = false;
        try {
          const data = await api.command(this.folder, "state", null, ["--brief"]);
          this.loadError = null;
          this.data = data;
          // With no case yet, the first one is written in Cases.
          if (!data.empty && !data.cases.length) this.view = "cases";
          if (!data.empty && this.view === "startup") this.loadStartup(cx);
          else if (!data.empty && this.view === "signins") this.loadSignIns(cx);
          else if (!data.empty && this.view !== "cases" && this.view !== "secrets") await this.loadRuns(cx);
          if (!data.empty) {
            this.reconcile();
            await this.readScript();
            this.watch(cx);
          }
        } catch (e) { this.loadError = String(e?.message ?? e); }
        cx.notify();
      } while (this.again);
      this.reading = null;
    })();
    return this.reading;
  }

  watch(cx) {
    if (this.watching || this.closed) return;
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          this.watching = watchFolder(`${this.data.folder}/tests`);
          const paths = await this.watching;
          if (!paths.length || this.closed) break;
          await this.load(cx);
          // The files changed: the names in them may have too.
          await this.loadSecrets(cx);
        }
      } catch { /* the folder cannot be watched: it is read when the tab is shown again */ }
      this.watching = null;
    });
  }

  shaOf(file) { return this.data.features.find((f) => f.file === file)?.sha ?? null; }
  saved() { return this.draft && !this.meta.isNew ? this.data?.cases?.find((c) => c.id === this.draft.id) ?? null : null; }
  dirty() { return Boolean(this.draft) && (this.meta.isNew || M.isDirty(this.draft, this.original)); }
  statusOf(c) { return this.live[c.id] ?? c.last?.status ?? "none"; }

  /** The draft beside what was just read: kept when the user changed it, and a choice when the file changed too. */
  reconcile() {
    if (!this.draft) {
      const kept = this.stored("draft");
      // Changes that were not saved are shown again: in Cases.
      if (kept) { Object.assign(this, { draft: kept.draft, original: kept.original, meta: kept.meta, conflict: kept.conflict }); this.view = "cases"; this.fields.clear(); }
      else return this.openFirst(this.stored("selected"));
    }
    if (this.meta.isNew) { this.meta.seen = this.shaOf(this.meta.file) ?? this.meta.seen; return; }
    const c = this.data.cases.find((x) => x.id === this.draft.id);
    if (!c) {
      if (this.dirty()) this.conflict = { gone: true };
      else { this.draft = null; this.openFirst(); }
    } else if (M.same(c.edit, this.original)) {
      this.meta.file = c.file;
      this.meta.seen = this.shaOf(c.file);
      this.conflict = null;
    } else if (!this.dirty() || M.same(M.toCase(this.draft, c.edit), c.edit)) this.open(c);
    else this.conflict = { gone: false };
  }

  openFirst(id = null) {
    const c = this.data.cases.find((x) => x.id === id) ?? this.data.cases[0];
    if (c) this.open(c);
  }

  open(c) {
    const same = this.draft?.id === c.id;
    this.fields.clear();
    this.draft = M.fromCase(c.edit);
    this.original = c.edit;
    this.meta = { file: c.file, seen: this.shaOf(c.file), isNew: false };
    this.conflict = null;
    if (!same) { this.messages = null; this.scroll.scroll_to_item(0); }
    this.store("selected", c.id);
  }

  /** A draft that is not in a file yet. `after`: the case it goes after; `feature`: the name of a new feature file. */
  openNew(c, meta) {
    this.fields.clear();
    this.draft = M.fromCase(c);
    this.original = c;
    this.meta = { seen: this.shaOf(meta.file), isNew: true, ...meta };
    this.conflict = null;
    this.messages = null;
    this.scriptState = "none";
    this.showScript = false;
    this.scroll.scroll_to_item(0);
  }

  async readScript() {
    const c = this.saved(), path = c?.script?.path ?? (this.draft?.type === "api" ? this.draft.script : "");
    const at = path && !path.includes("..") ? path : "";
    const text = at ? await api.script(this.data.folder, at) : null;
    this.scriptText = typeof text === "string" ? text : null;
    this.scriptState = typeof text === "string" ? "text" : text?.bad ? "large" : at ? "missing" : "none";
  }

  /** A press on an element, which the command `workdeck-tests.do:<space>:press:<id>` can do too. */
  tap(id, element, fn) {
    this.hits.set(id, fn);
    return element.on_click((_e, cx) => { cx.stop_propagation(); fn(cx); });
  }

  // ---------------------------------------------------------------- editing

  edit(cx, change) { change(); cx.notify(); }

  setType(type, cx) {
    this.draft.type = type;
    cx.spawn(async (cx) => { await this.readScript(); cx.notify(); });
    cx.notify();
  }

  /** Runs `then` now, or after the question what to do with the unsaved changes. */
  leave(cx, then) {
    if (!this.dirty()) then(cx); else askLeave(this, then, cx);
  }

  pick(id, cx) {
    if (this.draft && !this.meta.isNew && this.draft.id === id) { this.showScript = false; return cx.notify(); }
    this.leave(cx, (cx) => {
      const c = this.data.cases.find((x) => x.id === id);
      if (!c) return;
      this.open(c);
      this.showScript = false;
      cx.spawn(async (cx) => { await this.readScript(); cx.notify(); });
      cx.notify();
    });
  }

  fold(file, cx) {
    this.folded = { ...this.folded, [file]: !this.folded[file] };
    this.store("folded", this.folded);
    cx.notify();
  }

  discard(cx) {
    const back = this.meta.isNew ? this.meta.after : this.draft.id;
    this.store("draft", null);
    this.draft = null;
    this.messages = null;
    this.openFirst(back ?? this.stored("selected"));
    cx.spawn(async (cx) => { await this.readScript(); cx.notify(); });
    cx.notify();
  }

  keepMine(cx) {
    const c = this.data.cases.find((x) => x.id === this.draft.id);
    if (c) { this.original = c.edit; this.meta.file = c.file; this.meta.seen = this.shaOf(c.file); }
    else this.meta = { ...this.meta, seen: this.shaOf(this.meta.file), isNew: true, after: null, feature: null };
    this.conflict = null;
    cx.notify();
  }

  loadNew(cx) {
    this.conflict = null;
    this.meta.isNew = false;
    this.discard(cx);
  }

  duplicate(cx) {
    this.leave(cx, (cx) => {
      const c = this.saved();
      if (!c) return;
      const copy = JSON.parse(JSON.stringify(c.edit));
      copy.id = M.nextId(this.data.cases.map((x) => x.id), this.data.cases.filter((x) => x.file === c.file).map((x) => x.id), c.feature);
      copy.title = `${c.title} (copy)`;
      this.openNew(copy, { file: c.file, after: c.id });
      cx.spawn(async (cx) => { await this.readScript(); cx.notify(); });
      cx.notify();
    });
  }

  askNew(cx) { this.leave(cx, (cx) => askNew(this, cx)); }
  askNeed(cx) { askNeed(this, cx); }
  askRemove(cx) { askRemove(this, cx); }

  openDialog(dialog, cx) { this.menu = null; this.stopped = null; this.dialog?.onClose?.(cx); this.dialog = dialog; cx.notify(); }
  closeDialog(cx) { this.dialog?.onClose?.(cx); this.dialog = null; this.handle.focus(); cx.notify(); }

  openMenu(event, items, cx, width = 220) {
    const zoom = settings().zoom || 1, from = this.origin ?? { x: 0, y: 0 };
    // Under the control that was pressed (its `bounds`, or `box` for a button's click). Without one: at the pointer.
    const at = underBox(event.bounds ?? event.box, this.origin, zoom) ?? event.at ?? (event.position ? { x: (event.position.x - from.x) / zoom, y: (event.position.y - from.y) / zoom } : null);
    this.menu = { at, items, width };
    cx.notify();
  }

  // ---------------------------------------------------------------- saving

  async save(cx) {
    if (!this.dirty() || this.saving || this.conflict) return false;
    const problems = M.draftProblems(this.draft);
    if (problems.length) { this.messages = { title: "Not saved", lines: problems }; cx.notify(); return false; }
    const next = M.toCase(this.draft, this.original), meta = this.meta;
    this.saving = true;
    this.messages = null;
    cx.notify();
    let ok = false;
    try {
      const send = () => (!meta.isNew ? api.command(this.data.folder, "save", { file: meta.file, id: next.id, seen: meta.seen, next })
        : meta.feature ? api.command(this.data.folder, "new-feature", { file: meta.file, feature: meta.feature, next })
          : api.command(this.data.folder, "add", { file: meta.file, seen: meta.seen, after: meta.after ?? undefined, next }));
      let r = await send();
      if (!r.ok && r.reason === "changed") {
        await this.load(cx);
        // Only other cases of the file changed: this one can be saved as it is.
        if (!this.conflict) r = await send();
      }
      if (r.ok) {
        ok = true;
        this.original = next;
        this.meta = { file: meta.file.replace(/^(tests\/cases\/)?/, "tests/cases/"), seen: r.sha, isNew: false };
        this.store("selected", next.id);
        this.messages = r.messages?.length ? { ok: true, title: "Saved. These comments went with the change:", lines: r.messages } : null;
        await this.load(cx);
      } else if (r.reason === "changed") this.conflict ??= { gone: false };
      else this.messages = { title: "Not saved", lines: r.messages ?? [r.reason] };
    } catch (e) { this.messages = { title: "Not saved", lines: [String(e?.message ?? e)] }; }
    this.saving = false;
    cx.notify();
    return ok;
  }

  remove(cx) {
    const c = this.saved();
    if (!c) return;
    cx.spawn(async (cx) => {
      try {
        const r = await api.command(this.data.folder, "remove", { file: c.file, id: c.id, seen: this.meta.seen });
        if (r.ok) {
          this.draft = null;
          this.store("draft", null);
          this.messages = null;
          await this.load(cx);
          if (r.messages?.length) this.messages = { ok: true, title: `Removed ${c.id}. These comments went with it:`, lines: r.messages };
        } else {
          this.messages = { title: `${c.id} was not removed`, lines: r.messages ?? [r.reason] };
          if (r.reason === "changed") await this.load(cx);
        }
      } catch (e) { this.messages = { title: `${c.id} was not removed`, lines: [String(e?.message ?? e)] }; }
      cx.notify();
    });
  }

  confirm(cx) {
    const c = this.saved();
    if (!c || this.dirty()) return;
    cx.spawn(async (cx) => {
      try {
        const r = await api.command(this.data.folder, "confirm", { id: c.id });
        if (!r.ok) this.messages = { title: "Not confirmed", lines: r.messages ?? [r.reason] };
      } catch (e) { this.messages = { title: "Not confirmed", lines: [String(e?.message ?? e)] }; }
      await this.load(cx);
    });
  }

  setUp(cx) {
    this.settingUp = true;
    cx.spawn(async (cx) => {
      try { await api.init(this.folder); } catch (e) { this.loadError = String(e?.message ?? e); }
      this.settingUp = false;
      await this.load(cx);
    });
  }

  openScript(path, cx) { this.openFile(`${this.data.folder}/${path}`, cx); }

  openFile(path, cx) {
    const tab = focused()?.tab ?? null;
    setShared("workdeck-topbar.open-file", { path, on: null, tab, cwd: this.data.folder, at: Date.now() });
    run("workdeck-topbar.open-file");
  }

  // ---------------------------------------------------------------- running

  environment() {
    const list = this.data?.environments ?? [];
    const allowed = (name) => list.find((e) => e.name === name && e.allowed);
    return allowed(this.env) ?? allowed("local") ?? list.find((e) => e.allowed) ?? list[0] ?? null;
  }

  // `where`: the x and the width of the top bar's button, in the window's px, when the bar knows them.
  fromBar(what, cx, where = []) {
    if (!this.data || this.data.empty) return;
    const under = where.length > 1 ? underBar(Number(where[0]), Number(where[1]), this.origin, settings().zoom || 1) : null;
    if (what === "env") return this.envMenu(cx, under);
    if (what === "stop") return this.stopRun(cx);
    if (what.startsWith("view-")) return this.setView(what.slice(5), cx);
    if (what === "all-runs") return this.setView("runs", cx);
    if (what === "run-again") return this.rerun("again", cx);
    if (what === "run-failed") return this.rerun("failed", cx);
    if (what === "run-all") return this.rerun("all", cx);
    if (what === "new-secret") return this.newSecret(cx);
    if (what === "new-signin") return this.newSign(cx);
    if (what === "stop-all") return this.stopSteps(null, cx);
    if (what === "views") return this.viewsMenu(cx, under);
    if (what !== "run-case" && what !== "run-feature") return;
    if (this.view !== "cases") return;
    const d = this.draft, env = this.environment();
    if (this.running || !d || !env?.allowed || (what === "run-case" && this.meta.isNew)) return;
    const off = this.offRuns();
    if (what === "run-case" ? off.case : off.feature) return;
    const file = this.meta.file.replace(/^tests\/cases\//, "");
    const args = ["--env", env.name, ...(what === "run-case" ? ["--case", this.saved()?.id ?? d.id] : ["--feature", file.replace(/\.ya?ml$/, "")])];
    if (this.dirty()) askRun(this, args, cx); else this.start(args, cx);
  }

  /** Why the two Run buttons are off for lack of a program: { case, feature }, each null when it can run. */
  offRuns() {
    const d = this.data, mine = d.cases.filter((c) => c.file === this.meta.file);
    return { case: M.whyNotCase(this.saved(), d.tools), feature: M.whyNotCases(mine, d.tools) };
  }

  /** The views as a menu, for a narrow top bar. */
  viewsMenu(cx, under = null) {
    const n = this.unset().length;
    this.menu = { at: under ?? { x: 6, y: 4 }, width: 180, items: [["overview", "Overview"], ["cases", "Cases"], ["runs", "Runs"], ["signins", "Sign-ins"], ["startup", "Startup"], ["secrets", "Secrets"]]
      .map(([key, label]) => ({ label, hint: key === "secrets" && n ? String(n) : "", checked: this.view === key, run: (cx) => this.setView(key, cx) })) };
    cx.notify();
  }

  envMenu(cx, under = null) {
    if (this.menu?.env) { this.menu = null; return cx.notify(); }
    const chosen = this.environment()?.name;
    const items = this.data.environments.map((e) => ({
      label: e.name, checked: e.name === chosen, disabled: !e.allowed,
      sub: [`UI ${e.ui ?? "-"}`, `API ${e.api ?? "-"}`, ...Object.entries(e.apis).map(([n, a]) => `${n} ${a}`), ...(e.allowed ? [] : [e.why])].join("\n"),
      run: (cx) => { this.env = e.name; this.store("env", e.name); if (this.view === "startup") { this.stepDraft = null; this.loadStartup(cx); } cx.notify(); },
    }));
    this.menu = { env: true, at: under, items, width: 320 };
    cx.notify();
  }

  /** `checked`: the secrets the run needs have been looked at (checkRun), so it starts. */
  start(args, cx, checked = false) {
    this.startedOnly = null;
    if (this.running) return;
    if (!checked) return this.checkRun(args, cx);
    const at = args.indexOf("--env");
    const now = this.running = { dir: api.runDir(), done: 0, total: 0, current: null, order: [], stopping: false, env: at >= 0 ? args[at + 1] : "local", startup: null };
    // The Runs view follows the run.
    if (this.view === "runs") { this.runPage = "live"; this.runCase = null; this.runFilter = "all"; }
    this.live = {};
    this.runMessage = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let e = null, seen = null, second = 0;
      try {
        await api.start(this.data.folder, now.dir, args);
        for (;;) {
          const r = await api.look(now.dir);
          // Nothing new was said: nothing is drawn again, but for the seconds of a step that is starting.
          const tick = Math.floor(Date.now() / 1000);
          if (r.events === seen && r.alive && !(tick !== second && now.startup?.some((s) => s.state === "starting"))) continue;
          seen = r.events; second = tick;
          e = M.readEvents(r.events);
          now.startup = readStartup(r.events).steps;
          const was = now.current;
          Object.assign(now, { done: e.done, total: e.total, current: e.current, order: e.order });
          // While the live page shows the case that was running, it goes on to the next one.
          if (this.runPage === "live" && (this.runCase === null || this.runCase === was)) this.runCase = e.current;
          this.live = { ...e.states };
          cx.notify();
          if (e.end || !r.alive) break;
        }
        if (e.end?.code === 2 && e.end.permission) { /* asked below */ }
        else if (e.end?.code === 2 && e.end.file) {
          // A step did not start, or the runner stopped. Runs shows the run and Startup shows the step; elsewhere it is said here.
          const file = e.end.file.replace(/^.*\//, ""), said = String(e.end.message ?? "").split("\n");
          const stopped = said.find((l) => l.startsWith("Stopped: "));
          if (stopped && this.view !== "runs") this.runMessage = { title: "The run ended early", lines: [stopped.slice(9)], run: file };
          else if (this.view !== "runs" && this.view !== "startup") this.runMessage = { title: "The run did not begin", lines: said.filter((l) => /did not start|^ {4}/.test(l)).slice(0, 8), run: file };
        }
        else if (e.end?.code === 2) this.runMessage = { title: "Nothing was run", lines: this.data.problems.length ? ["Fix the problems in the test files first."] : String(e.end.message ?? "").split("\n").filter(Boolean) };
        else if (!e.end && now.stopping) this.runMessage = { ok: true, title: `Run stopped after ${e.done} of ${e.total}.`, lines: ["The results of a stopped run are not kept."] };
        else if (!e.end) {
          // The runner went away without a result: what it left is kept as a run, so it can be read whole and explained.
          const printed = (await api.errorsOf(now.dir)).split("\n").filter((l) => l.trim());
          const kept = await this.keepEnded(now.dir, now.env, cx);
          if (kept) e.end = { code: 2, file: kept, ended: true };
          if (!kept || this.view !== "runs") this.runMessage = { title: `The run ended early, after ${e.done} of ${e.total || "its"} cases`, lines: printed.length ? [printed.find((l) => /error|exception|cannot|not found/i.test(l)) ?? printed.at(-1)] : ["The runner printed nothing."], run: kept };
        }
      } catch (err) { this.runMessage = { title: "The run could not start", lines: [String(err?.message ?? err)] }; }
      await api.forget(now.dir).catch(() => {});
      for (const [id, s] of Object.entries(this.live)) if (s === "running") delete this.live[id];
      this.running = null;
      if (now.startup) cx.spawn(async (cx) => { await this.loadStartup(cx); await this.showFailed(cx); });
      if (e?.end?.permission) this.askAgain(args, e.end.permission, cx);
      if (e?.end?.file) { await this.load(cx); this.live = {}; if (this.view === "overview") await this.loadRuns(cx); }
      if (this.view === "runs" && this.runPage === "live") {
        if (e?.end?.file) { await this.loadRuns(cx); this.openRun(e.end.file.replace(/^.*\//, ""), cx); } else this.runPage = "list";
      }
      cx.notify();
    });
  }

  /** A run said that startup commands wait for the person: they are shown, and with a yes the run starts again. */
  askAgain(args, names, cx) {
    cx.spawn(async (cx) => {
      await this.loadStartup(cx);
      const steps = (this.boot?.steps ?? []).filter((s) => names.includes(s.name)).map((s) => ({ name: s.name, kind: s.kind, command: s.command, in: s.in, env: s.env, file: s.file, was: s.changed ?? null }));
      if (!steps.length) { this.runMessage = { title: "Nothing was run", lines: [`Startup needs your permission: ${names.join(", ")}. Allow them in Startup.`] }; return cx.notify(); }
      askStartup(this, { environment: this.boot.environment, steps }, { allow: (cx) => this.start(args, cx, true), without: (cx) => this.start([...args, "--no-start"], cx, true) }, cx);
    });
  }

  stopRun(cx) {
    if (!this.running) return;
    this.running.stopping = true;
    cx.spawn(async () => { await api.stop(this.running?.dir ?? "").catch(() => {}); });
    cx.notify();
  }

  // ---------------------------------------------------------------- the top bar, and being shown

  tellBar(cx) {
    let state = { key: this.space, ready: false };
    if (this.data && !this.data.empty) {
      const env = this.environment(), d = this.draft;
      const page = this.view !== "runs" ? this.view : this.runPage === "list" ? "runs" : this.runPage === "live" ? "live" : "run";
      const bad = page === "run" && this.runData ? this.runData.cases.filter((c) => c.status !== "passed").length : 0;
      state = {
        key: this.space, ready: true, view: this.view, page,
        all: page === "runs" || page === "overview" || page === "startup" ? { off: (env?.allowed ? null : env?.why ?? "No environment") ?? M.whyNotCases(this.data.cases, this.data.tools), count: this.data.cases.length } : null,
        again: page === "run" ? { off: this.rerunOff("again"), bad, badOff: bad ? this.rerunOff("failed") : null } : null,
        env: env && { name: env.name, ui: M.shortAddress(env.ui), api: M.shortAddress(env.api), ok: env.allowed, why: env.why },
        feature: d ? this.data.features.find((f) => f.file === this.meta.file)?.feature ?? this.meta.feature ?? null : null,
        caseReady: Boolean(d) && !this.meta.isNew, off: this.offRuns(),
        unset: this.unset().length,
        startup: page === "startup" ? { on: this.stepsShown().filter((s) => s.state === "running" || s.state === "starting").length, stopping: Boolean(this.stoppingSteps), busy: Boolean(this.starting) } : null,
        run: this.running && { done: this.running.done, total: this.running.total, current: this.running.current, stopping: this.running.stopping },
      };
    }
    const text = JSON.stringify(state);
    if (text === JSON.stringify(shared(TOP)?.[this.space] ?? null) || this.telling === text) return;
    this.telling = text;
    cx.timer.after(0, () => {
      this.telling = null;
      const here = new Set(spaces().map((s) => s.id));
      setShared(TOP, { ...Object.fromEntries(Object.entries(shared(TOP) ?? {}).filter(([k]) => here.has(k))), [this.space]: state });
    });
  }

  /** The files are read again each time the tab comes back to the front. */
  seen(cx) {
    const space = spaces().find((s) => s.active);
    const tab = space?.tabs.find((x) => x.active)?.id;
    const visible = space?.id === this.space && panes().some((p) => p.tab === tab && p.mod === "workdeck-tests");
    if (visible && !this.visible && this.data) cx.timer.after(0, (cx) => { this.load(cx); });
    // Another environment was chosen while Startup is shown: its steps are read.
    const env = this.view === "startup" && this.data && !this.data.empty ? this.environment()?.name : null;
    if (env && this.boot?.environment !== env && !this.bootReading && this.bootAsked !== env) { this.bootAsked = env; cx.timer.after(0, (cx) => { this.loadStartup(cx); }); }
    this.visible = visible;
  }

  onKey(e, cx) {
    const held = e.modifiers.platform || e.modifiers.control;
    if (held && e.key === "s") { cx.stop_propagation(); this.save(cx); }
    else if (held && e.key === "enter") { cx.stop_propagation(); this.fromBar("run-case", cx); }
    else if (e.key === "escape" && (this.menu || this.dialog || this.stopped || this.whole)) {
      cx.stop_propagation();
      if (this.menu) { this.menu = null; cx.notify(); } else if (this.stopped) { this.stopped = null; cx.notify(); } else if (this.dialog) this.closeDialog(cx); else this.closeWhole(cx);
    }
  }

  // ---------------------------------------------------------------- drawing

  render(cx) {
    if (this.adding) return this.adding.render();
    const t = theme();
    this.drawCx = cx;
    this.hits = new Map();
    const zoom = settings().zoom || 1;
    const size = this.size ? { width: this.size.width / zoom, height: this.size.height / zoom } : { width: 1000, height: 700 };
    this.narrow = size.width < 1200;
    const root = v_flex().id("tests").relative().size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .on_size_change((s, cx) => { this.size = s; cx.notify(); })
      .on_mouse_move((e) => { if (e.bounds) this.origin = { x: e.bounds.x, y: e.bounds.y }; })
      .on_mouse_down("left", (e) => { this.lastAt = e.position && this.origin ? { x: (e.position.x - this.origin.x) / zoom, y: (e.position.y - this.origin.y) / zoom } : null; })
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.onKey(e, cx));
    const middle = (title, text, more = null) => root.child(v_flex().size_full().items_center().justify_center().gap(10).p(24)
      .child(div().text_size(17).font_semibold().child(title))
      .child(div().max_w(460).whitespace_normal().text_size(12.5).text_color(t.muted).child(text))
      .when(Boolean(more), (x) => x.child(more)));
    if (this.machine) return middle("Tests run on this computer only", "This space is on another machine. Open a space with a folder on this computer.");
    if (!checking()) { this.seen(cx); this.tellBar(cx); }
    if (this.loadError && !this.data) return middle("The tests could not be read", this.loadError, button(this, t, "reload", "Try again", (cx) => this.load(cx)));
    if (!this.data) return middle("Reading the tests…", this.folder);
    if (this.data.empty) return middle("No tests yet", `Tests live in the tests/ folder of a project. Setting them up adds a config, two helper files and an empty tests/cases folder to ${this.folder.replace(home(), "~")}.`,
      v_flex().gap(8).items_center()
        .child(button(this, t, "init", this.settingUp ? "Setting up…" : "Set up tests", (cx) => this.setUp(cx), { kind: "primary", disabled: this.settingUp }))
        .when(Boolean(this.loadError), (x) => x.child(div().max_w(460).whitespace_normal().text_size(12).text_color(t.ansi1).child(this.loadError))));

    this.store("draft", this.draft && this.dirty() ? { draft: this.draft, original: this.original, meta: this.meta, conflict: this.conflict } : null);
    const listWidth = size.width >= 760 ? 250 : 190;
    const wide = size.width >= 940;
    const scriptWidth = Math.round(Math.min(380, Math.max(300, size.width * 0.28)));
    const only = !wide && this.showScript;
    this.codeShown = false;
    this.editorWidth = size.width - listWidth;
    if (this.view !== "cases") {
      const inner = { width: size.width, height: size.height };
      const page = this.view === "overview" ? overview(this, t, inner) : this.view === "secrets" ? secretsPage(this, t, inner) : this.view === "startup" ? startupPage(this, t, inner) : this.view === "signins" ? signInsPage(this, t, inner) : this.runPage !== "list" ? runPage(this, t, inner) : runsList(this, t, inner);
      root.child(v_flex().size_full().min_h(0).child(this.banners(t)).child(page));
      if (this.stopped) root.child(stoppedCard(this, t));
      if (this.whole) root.child(wholeWindow(this, t, size));
      if (this.dialog) root.child(drawDialog(this, t, size));
      if (this.menu) root.child(menu(this, t, this.menu, size, (cx) => { this.menu = null; cx.notify(); }));
      this.codeAt = null;
      this.applyLater(t, cx);
      return root;
    }
    const editor = v_flex().flex_1().min_w(0).h_full().min_h(0)
      .child(this.banners(t))
      .when(!this.draft, (x) => x.child(v_flex().flex_1().items_center().justify_center().gap(8).p(20)
        .child(div().text_size(15).font_semibold().child(this.data.cases.length ? "Pick a case" : "No cases yet"))
        .child(div().max_w(380).whitespace_normal().text_size(12).text_color(t.muted).child(this.data.cases.length ? "Choose one in the list." : "Write the first one: what to do and what you expect to see."))
        .when(!this.data.cases.length, (y) => y.child(button(this, t, "first-case", "New case", (cx) => this.askNew(cx), { kind: "primary" })))))
      .when(Boolean(this.draft), (x) => x
        .child(only ? v_flex().flex_1().min_h(0).child(scriptView(this, t, 0, cx)) : editorView(this, t))
        .when(Boolean(this.conflict || this.messages), (y) => y.child(messagesView(this, t)))
        .child(footerView(this, t, wide)));
    root.child(h_flex().size_full().min_h(0)
      .child(listView(this, t, listWidth))
      .child(editor)
      .when(wide && Boolean(this.draft), (x) => x.child(scriptView(this, t, scriptWidth, cx))));
    if (this.stopped) root.child(stoppedCard(this, t));
    if (!this.codeShown) this.codeAt = null; // drawn again later, it scrolls to the case again
    if (this.whole) root.child(wholeWindow(this, t, size));
    if (this.dialog) root.child(drawDialog(this, t, size));
    if (this.menu) root.child(menu(this, t, this.menu, size, (cx) => { this.menu = null; cx.notify(); }));
    this.applyLater(t, cx);
    return root;
  }

  /** Problems of the files, missing programs, and what the last run said. */
  banners(t) {
    const d = this.data, out = [];
    if (d.problems.length) out.push(v_flex().id("problems").flex_none().max_h(150).overflow_y_scroll()
      .child(notice(t, t.ansi1, `${d.problems.length} problem${d.problems.length === 1 ? "" : "s"} in the test files. Nothing runs until ${d.problems.length === 1 ? "it is" : "they are"} fixed.`, d.problems.map((p) => `${p.file}: ${p.message}`))));
    if (!d.tools.k6 && d.cases.some((c) => c.type === "api")) out.push(notice(t, t.ansi3, "k6 is not installed, so API cases cannot run.", ["Install k6 (brew install k6), then open this tab again."]));
    if (!d.tools.playwright && d.cases.some((c) => c.type === "ui")) out.push(this.playwrightBanner(t, d.tools.ui ?? { state: "missing", fix: "add" }));
    if (d.environments.length && !d.environments.some((e) => e.allowed)) out.push(notice(t, t.ansi3, "No environment may be run.", d.environments.map((e) => e.why)));
    if (this.loadError) out.push(notice(t, t.ansi1, "The files could not be read again.", [this.loadError]));
    const m = this.runMessage;
    if (m) out.push(v_flex().id("run-message").flex_none().max_h(130).overflow_y_scroll().child(notice(t, m.ok ? t.ansi3 : t.ansi1, m.title, m.lines, [
      // A run that was kept can say why: its page has the explanation, the whole output and the buttons for an agent.
      ...(m.run ? [button(this, t, "run-message-why", "Why", (cx) => { const file = m.run; this.runMessage = null; this.store("view", "runs"); this.openRun(file, cx); }, { kind: "link", height: 18 })] : []),
      button(this, t, "close-run-message", "Close", (cx) => { this.runMessage = null; cx.notify(); }, { kind: "link", height: 18 })])));
    return out.length ? v_flex().flex_none().gap(6).px(10).pt(10).children(out) : div();
  }

  /** UI cases can't run: why, and the window that would fix it. */
  playwrightBanner(t, p) {
    const download = p.fix === "download";
    const title = download ? "Chromium for Playwright is not downloaded, so UI cases cannot run."
      : p.state === "unusable" ? "Playwright needs to be added to this project, so UI cases cannot run." : "Playwright is not installed in this project, so UI cases cannot run.";
    // The title has said the first half already.
    const more = download ? (p.version ? `Playwright ${p.version} runs pages in it.` : "")
      : p.state === "unusable" ? (p.why ?? "").replace(/^Playwright is not installed in this project\. /, "") : "";
    return notice(t, t.ansi3, title, more ? [more] : [],
      [button(this, t, "add-playwright", download ? "Download Chromium" : "Add Playwright", () => openOverlay({ mod: "workdeck-tests", kind: "dialog", frame: "none", width: 520, props: { add: { root: this.data.folder, space: this.space, kind: p.fix, own: (shared("space.windows")?.ids ?? []).includes(this.space) } } }), { kind: "link", height: 18 })]);
  }

  /** After a drawing: the fields it asked for. */
  applyLater(t, cx) {
    if (this.applying || !this.fields.wanted.length) return;
    this.applying = true;
    cx.timer.after(0, (cx) => {
      this.applying = false;
      this.fields.apply();
      cx.notify();
    });
  }
}

Object.assign(Tests.prototype, runsActions, secretsActions, startupActions, sendActions, signInsActions);
