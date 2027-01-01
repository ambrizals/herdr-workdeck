// What Startup does: reading the steps and their state, saving the form into tests/config.yaml, asking before a
// command runs, starting and stopping. Methods of the Tests view (main.js adds them to it).
import * as api from "./api.js";
import * as S from "./startup-model.js";
import { askRemoveStep, askStartup, chooseFound, savedForEveryone } from "./startup-dialogs.js";

export const startupActions = {
  /** Reads the steps of the chosen environment with their state. One reading at a time. */
  async loadStartup(cx) {
    if (this.bootReading) { this.bootAgain = true; return this.bootReading; }
    this.bootReading = (async () => {
      do {
        this.bootAgain = false;
        const env = this.environment()?.name;
        if (!env) break;
        try {
          const r = await api.command(this.folder, "startup", null, ["--json", "--env", env]);
          if (r.ok) {
            this.boot = r;
            this.bootError = null;
            this.syncStep();
            if (!r.steps.length && this.found === undefined) this.findCommands(cx);
          } else { this.bootError = r.message; if (this.boot?.environment !== env) this.boot = null; }
        } catch (e) { this.bootError = String(e?.message ?? e); }
        cx.notify();
        if (this.stepDraft && !this.stepDraft.isNew) await this.loadOutput(cx);
      } while (this.bootAgain);
      this.bootReading = null;
    })();
    return this.bootReading;
  },

  findCommands(cx) {
    this.found = null;
    cx.spawn(async (cx) => {
      try { this.found = (await api.command(this.folder, "startup", null, ["--json", "--env", this.environment()?.name ?? "local"], ["find"])).found ?? []; } catch { this.found = []; }
      cx.notify();
    });
  },

  async loadOutput(cx) {
    const name = this.stepDraft?.from, env = this.boot?.environment;
    if (!name || !env) return;
    try {
      const r = await api.command(this.folder, "startup", null, ["--json", "--env", env, "--lines", "8"], ["output", name]);
      const next = r.ok ? { name, ran: r.ran, file: r.file, lines: r.lines } : null;
      if (JSON.stringify(next) !== JSON.stringify(this.stepOut ?? null)) { this.stepOut = next; cx.notify(); }
    } catch { /* the form says there is no output */ }
  },

  /** The steps with what a start or a run that goes on says about them just now. */
  stepsShown() {
    const live = this.starting?.rows ?? (this.running?.env === this.boot?.environment ? this.running?.startup : null);
    const steps = this.boot?.steps ?? [];
    if (!live) return steps;
    const by = new Map(live.map((r) => [r.name, r]));
    return steps.map((s) => (by.has(s.name) && by.get(s.name).state !== "not_needed" ? { ...s, ...by.get(s.name) } : s));
  },

  busy() { return Boolean(this.starting || this.running || this.checkingRun); },
  fileSteps() { return this.boot?.edit?.steps ?? []; },
  stepDirty() { const e = this.stepDraft; return Boolean(e) && !e.local && (e.isNew || !S.sameStep(e.d, e.was)); },

  /** The form beside what was just read: kept while it has changes, else filled again. */
  syncStep() {
    const e = this.stepDraft, steps = this.boot.steps;
    if (e?.isNew || (e && this.stepDirty() && steps.some((s) => s.name === e.from))) return;
    const name = e && steps.some((s) => s.name === e.from) ? e.from : this.narrowStartup ? null : steps[0]?.name ?? null;
    this.openStep(name);
  },

  openStep(name) {
    for (const f of ["step-name", "step-in", "step-command", "step-wait", "step-address", "step-port", "step-text"]) this.fields.release(f);
    this.stepErrors = null;
    const s = name ? this.boot?.steps.find((x) => x.name === name) : null;
    if (!s) { this.stepDraft = null; return; }
    const inFile = this.fileSteps().find((x) => x.name === name);
    // A step of config.local.yaml alone is shown as it is, and changed in that file.
    const d = S.fromFile(inFile ?? { name: s.name, [s.kind]: s.command, in: s.in, ready: s.ready, wait: s.wait, for: s.for, env: s.env });
    if (this.stepOut?.name !== name) this.stepOut = null;
    this.stepDraft = { from: name, d, was: JSON.parse(JSON.stringify(d)), isNew: false, local: !inFile };
  },

  pickStep(name, cx) {
    if (this.stepDirty() && name !== this.stepDraft.from) { this.stepErrors = ["Save or discard these changes first."]; return cx.notify(); }
    this.openStep(name);
    cx.spawn(async (cx) => { await this.loadOutput(cx); });
    cx.notify();
  },

  openStartup(step, cx) {
    this.setView("startup", cx);
    if (step && !this.stepDirty()) cx.spawn(async (cx) => { await this.loadStartup(cx); this.openStep(step); await this.loadOutput(cx); cx.notify(); });
  },

  addMenu(cx) {
    this.openMenu({ box: this.lastBox, at: this.lastAt }, [{ label: "Add by hand", run: (cx) => this.addStep(cx) }, { label: "Look in the project", sub: "package.json scripts and compose files", run: (cx) => this.lookFound(cx) }], cx, 250);
  },

  addStep(cx, from = null) {
    if (this.stepDirty()) { this.stepErrors = ["Save or discard these changes first."]; return cx.notify(); }
    this.openStep(null);
    const names = (this.boot?.steps ?? []).map((s) => s.name);
    const d = S.fromFile(from ?? { name: S.freeName("Step", names), service: "", ready: "" });
    this.stepDraft = { from: d.name, d, was: JSON.parse(JSON.stringify(d)), isNew: true, local: false };
    cx.notify();
  },

  discardStep(cx) {
    const e = this.stepDraft;
    this.stepQueue = [];
    this.stepDraft = null;
    this.openStep(e && !e.isNew ? e.from : this.narrowStartup ? null : this.boot?.steps[0]?.name ?? null);
    cx.notify();
  },

  /** Writes the steps (and what happens after a run) of this environment into tests/config.yaml. */
  async writeSteps(steps, cx, afterRun = undefined) {
    const send = () => api.command(this.folder, "startup-save", { environment: this.boot.environment, seen: this.boot.edit.seen, steps, ...(afterRun ? { after_run: afterRun } : {}) });
    let r;
    try { r = await send(); } catch (e) { r = { ok: false, messages: [String(e?.message ?? e)] }; }
    if (!r.ok && r.reason === "changed") this.stepErrors = ["tests/config.yaml was changed on disk meanwhile. It was read again: look, and save once more."];
    else if (!r.ok) this.stepErrors = r.messages ?? [r.reason];
    await this.load(cx);
    await this.loadStartup(cx);
    return r.ok;
  },

  saveStep(cx) {
    const e = this.stepDraft;
    if (!e || e.local || this.savingStep) return;
    const others = (this.boot.steps ?? []).map((s) => s.name).filter((n) => e.isNew || n !== e.from);
    const problems = S.draftProblems(e.d, others);
    if (problems.length) { this.stepErrors = problems; return cx.notify(); }
    const next = S.toFile(e.d), list = this.fileSteps();
    const steps = e.isNew ? [...list, next] : list.map((s) => (s.name === e.from ? next : s));
    const first = !this.boot.steps.length;
    this.savingStep = true;
    this.stepErrors = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const ok = await this.writeSteps(steps, cx);
      this.savingStep = false;
      if (ok) {
        this.stepDraft = null;
        const more = this.stepQueue?.shift();
        if (more) this.addStep(cx, more); else { this.openStep(next.name); if (first) savedForEveryone(this, true, cx); }
      }
      cx.notify();
    });
  },

  canMove(by) {
    const list = this.fileSteps(), i = list.findIndex((s) => s.name === this.stepDraft?.from);
    return i >= 0 && i + by >= 0 && i + by < list.length;
  },

  moveStep(by, cx) {
    const list = this.fileSteps(), i = list.findIndex((s) => s.name === this.stepDraft?.from);
    if (i < 0 || this.savingStep) return;
    cx.spawn(async (cx) => { await this.writeSteps(S.moved(list, i, by), cx); cx.notify(); });
  },

  askRemoveStep(cx) {
    const name = this.stepDraft?.from, list = this.fileSteps();
    if (!name) return;
    askRemoveStep(this, name, list.length === 1 && this.boot.steps.length === 1, (cx) => cx.spawn(async (cx) => {
      await this.stopNamed(name);
      this.stepDraft = null;
      await this.writeSteps(list.filter((s) => s.name !== name), cx);
      cx.notify();
    }), cx);
  },

  setAfterRun(key, cx) {
    if (key === this.boot.after_run || this.savingStep) return;
    this.boot = { ...this.boot, after_run: key };
    cx.spawn(async (cx) => { await this.writeSteps(this.fileSteps(), cx, key); cx.notify(); });
    cx.notify();
  },

  // ---------------------------------------------------------------- found in the project

  lookFound(cx) {
    cx.spawn(async (cx) => {
      let found = [];
      try { found = (await api.command(this.folder, "startup", null, ["--json", "--env", this.boot?.environment ?? "local"], ["find"])).found ?? []; } catch { /* nothing found */ }
      const have = new Set((this.boot?.steps ?? []).map((s) => `${s.command}\n${s.in}`));
      found = found.filter((c) => !have.has(`${c.command}\n${c.in}`));
      this.found = found;
      if (!found.length) { this.runMessage = { ok: true, title: "No more commands were found in this project.", lines: ["package.json scripts and compose files were looked at. Add a step by hand."] }; return cx.notify(); }
      chooseFound(this, found, (chosen, cx) => this.addFound(chosen, cx), cx);
    });
  },

  /** What can be saved as it is goes to the file; a service that still needs "ready when" opens in the form. */
  addFound(chosen, cx) {
    const names = (this.boot.steps ?? []).map((s) => s.name), steps = [];
    for (const c of chosen) { const name = S.freeName(c.name, [...names, ...steps.map((s) => s.name)]); steps.push(S.foundStep({ ...c, name })); }
    const whole = steps.filter((s) => s.task !== undefined || s.ready), open = steps.filter((s) => !whole.includes(s));
    const first = !this.boot.steps.length;
    cx.spawn(async (cx) => {
      const ok = whole.length ? await this.writeSteps([...this.fileSteps(), ...whole], cx) : true;
      if (!ok) { this.runMessage = { title: "The steps were not saved", lines: this.stepErrors ?? [] }; this.stepErrors = null; return cx.notify(); }
      this.stepQueue = open.slice(1);
      if (open.length) { this.addStep(cx, open[0]); this.stepErrors = [`Say when ${open[0].name} is ready, then save.`]; } else if (first) savedForEveryone(this, true, cx);
      cx.notify();
    });
  },

  // ---------------------------------------------------------------- permission

  /** Remembers that the person allowed these steps, exactly as they were shown. */
  allowSteps(environment, steps) {
    return api.allowStartup(this.folder, { project: this.data.folder, environment, steps: S.shownSteps(steps) });
  },

  /** The question for steps of the list (from the Startup view). `then` runs after they were allowed. */
  askAllowSteps(steps, cx, then = null) {
    const asked = steps.map((s) => ({ name: s.name, kind: s.kind, command: s.command, in: s.in, env: s.env, file: s.file, was: s.changed ?? null }));
    askStartup(this, { environment: this.boot.environment, steps: asked }, { words: then ? "Allow and run" : "Allow", allow: async (cx) => { await this.loadStartup(cx); await this.load(cx); if (then) then(cx); } }, cx);
  },

  // ---------------------------------------------------------------- starting and stopping

  /** Starts the steps without tests. { step: only this one, restart: stop it first, wait: seconds for this time } */
  startSteps({ step = null, restart = false, wait = null } = {}, cx) {
    if (this.busy() || !this.boot) return;
    const env = this.boot.environment;
    const ask = this.boot.steps.filter((s) => !s.allowed && (!step || s.name === step));
    if (ask.length) return this.askAllowSteps(ask, cx, (cx) => this.startSteps({ step, restart, wait }, cx));
    this.startedOnly = step; // "Try again" starts the same: one step, or all of them
    const now = this.starting = { dir: api.runDir(), rows: null, stopping: false };
    this.stepErrors = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let seen = "", second = 0, end = null;
      try {
        if (restart && step) await this.stopNamed(step);
        await api.start(this.data.folder, now.dir, ["--env", env, ...(step ? ["--step", step] : []), ...(wait ? ["--wait", String(wait)] : [])], ["startup", "start"]);
        for (;;) {
          const r = await api.look(now.dir);
          const tick = Math.floor(Date.now() / 1000);
          // Drawn again only when something was said, or for the seconds of a step that is starting.
          if (r.events !== seen || (tick !== second && now.rows?.some((x) => x.state === "starting"))) {
            const e = S.readStartup(r.events);
            seen = r.events; second = tick; end = e.end;
            if (e.steps) now.rows = e.steps;
            cx.notify();
          }
          if (end || !r.alive) break;
        }
        if (!end && !now.stopping) this.runMessage = { title: "Startup ended early", lines: (await api.errorsOf(now.dir)).split("\n").slice(-6) };
        else if (end?.code === 2 && !end.steps) this.runMessage = { title: "Nothing was started", lines: String(end.message ?? "").split("\n").filter(Boolean) };
      } catch (err) { this.runMessage = { title: "Startup could not begin", lines: [String(err?.message ?? err)] }; }
      await api.forget(now.dir).catch(() => {});
      this.starting = null;
      await this.loadStartup(cx);
      await this.showFailed(cx);
    });
  },

  /** The step that did not start is the one shown. */
  async showFailed(cx) {
    const bad = this.boot?.steps.find((s) => s.state === "failed");
    if (bad && this.view === "startup" && !this.stepDirty() && !this.narrowStartup) { this.openStep(bad.name); await this.loadOutput(cx); }
    cx.notify();
  },

  stopNamed(name) {
    return api.command(this.folder, "startup", null, ["--json", "--env", this.boot.environment, ...(name ? ["--step", name] : [])], ["stop"]).catch(() => null);
  },

  /** Stops one step, or (null) everything Tests started here; a start that goes on is stopped first. */
  stopSteps(name, cx) {
    if (this.stoppingSteps || !this.boot) return;
    this.stoppingSteps = true;
    if (this.starting) this.starting.stopping = true;
    cx.notify();
    cx.spawn(async (cx) => {
      if (this.starting) await api.stop(this.starting.dir).catch(() => {});
      await this.stopNamed(name);
      this.stoppingSteps = false;
      await this.loadStartup(cx);
      cx.notify();
    });
  },

  openOutput(name, cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await api.command(this.folder, "startup", null, ["--json", "--env", this.boot?.environment ?? this.environment()?.name, "--lines", "1"], ["output", name]);
        if (r.ok && r.file) return this.openFile(r.file, cx);
        this.runMessage = { ok: true, title: `${name} has no output yet.`, lines: ["Tests has not started it."] };
      } catch (e) { this.runMessage = { title: "The output could not be opened", lines: [String(e?.message ?? e)] }; }
      cx.notify();
    });
  },

  /** A run of every case that starts nothing: it tests what is already there. */
  runWithout(cx) {
    const env = this.environment();
    if (this.busy() || !env?.allowed) return;
    this.start(["--env", env.name, "--no-start"], cx);
  },
};
