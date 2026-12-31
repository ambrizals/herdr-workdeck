// What the failure parts do: reading a kept output, copying, opening "Whole output", and asking an agent. The text goes
// to an agent the way the other tabs send theirs (workdeck-topbar puts it in the agent's input; the person presses Enter),
// and only after a press here. Methods of the Tests view (main.js adds them to it).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, appHome, exec, knownAgents, notify, readTextFile, run, setShared } from "herdr";
import * as api from "./api.js";
import { button, mono, tint } from "./ui.js";
import { linesOf, timesOf } from "./output-model.js";
import { findCase, when } from "./runs-model.js";
import { MODES, agentRows, groupsOf, markOf, sentJustNow, sentText } from "./send-model.js";
import { failure } from "./startup-model.js";
import { explain, explainEnded, explainStep } from "./why-model.js";

const KEPT = 40;
const RAN = ["running", "finished", "failed", "off"];
const title = (s) => div().flex_none().text_size(14).font_semibold().whitespace_normal().child(s);
const text = (t, s, color) => div().flex_none().text_size(12).text_color(color ?? t.muted).whitespace_normal().child(s);

export const sendActions = {
  /** Runs `fn` just after this drawing (something that may not be done while the screen is drawn), or after the press that has `cx`. */
  later(fn, cx = this.drawCx) { cx?.timer.after(0, fn); },

  // ---------------------------------------------------------------- outputs

  /** A file as text, read once and kept: { text } or { error }, null while it is read. `ask` false: only what is there. */
  fileText(path, ask = true) {
    this.files ??= new Map();
    const hit = this.files.get(path);
    if (hit || !ask) return hit?.loading ? null : hit ?? null;
    this.files.set(path, { loading: true });
    if (this.files.size > KEPT) this.files.delete(this.files.keys().next().value);
    this.later((cx) => cx.spawn(async (cx) => {
      let r;
      try { const t = await readTextFile(path); r = t === null ? { error: "the file is not there" } : { text: t }; } catch (e) { r = { error: String(e?.message ?? e) }; }
      this.files.set(path, r);
      cx.notify();
    }));
    return null;
  },

  /** The lines of a kept output: { lines } or { error }, null while it is read. */
  outputText(path, ask = true) {
    const f = this.fileText(path, ask);
    if (!f) return null;
    if (f.error) return f;
    f.lines ??= linesOf(f.text);
    return f;
  },

  /** The moments of a step's lines (the file the keeper writes beside its log), or null when there are none for them. */
  timesOf(path, count) {
    const f = this.fileText(`${path}.times`);
    return f?.text ? timesOf(f.text, count) : null;
  },

  copyText(what, said, cx) {
    cx.spawn(async () => {
      const r = await exec("/bin/sh", ["-c", 'if command -v pbcopy >/dev/null; then printf "%s" "$1" | pbcopy; elif command -v wl-copy >/dev/null; then printf "%s" "$1" | wl-copy; else printf "%s" "$1" | xclip -selection clipboard; fi', "sh", what]).catch(() => ({ code: 1 }));
      notify(r.code ? { title: "Not copied", body: "The clipboard did not take it.", level: "error" } : { title: "Copied", body: said, level: "success" });
    });
  },

  /** A whole file to the clipboard: it can be too long to pass as an argument. */
  copyFile(path, cx) {
    cx.spawn(async () => {
      const r = await exec("/bin/sh", ["-c", 'if command -v pbcopy >/dev/null; then pbcopy < "$1"; elif command -v wl-copy >/dev/null; then wl-copy < "$1"; else xclip -selection clipboard < "$1"; fi', "sh", path]).catch(() => ({ code: 1 }));
      notify(r.code ? { title: "Not copied", body: "The clipboard did not take it.", level: "error" } : { title: "Copied", body: "Every line of this output was copied. Secrets are dots.", level: "success" });
    });
  },

  // ---------------------------------------------------------------- what happened

  /** A case of a run, explained. */
  explainCase(run, c) {
    const sign = /sign-in (\S+?)(?::| answered| did not| needs)/.exec(c.message ?? "")?.[1];
    return explain(c, {
      environment: run.environment, api: run.addresses?.api ?? null, ui: run.addresses?.ui ?? null, cases: run.cases, before: c.before ?? null,
      startup: this.runContext?.startup, needs: sign ? run.cases.filter((x) => String(x.message ?? "").includes(`sign-in ${sign}`)).length : 0,
    });
  },

  /** A run that did not begin: its step that did not start, explained. null for another run. */
  explainBegun(run) {
    if (!run?.not_begun) return null;
    const steps = run.startup?.steps ?? [];
    const s = steps.find((x) => x.state === "failed") ?? { name: run.not_begun.step ?? "A step", message: run.not_begun.message };
    return { step: s, x: explainStep(s, failure(s, steps.slice(steps.indexOf(s) + 1).filter((x) => x.state === "off" || x.state === "waiting").map((x) => x.name)), run.not_begun.cases ?? 0) };
  },

  explainEnded(run) { const e = run?.stopped ?? run?.ended_early; return e ? explainEnded(e) : null; },

  // ---------------------------------------------------------------- whole output

  /**
   * Opens "Whole output". `o`: { run (the run shown, or null), id (a case of it), step (a startup step's name, to show
   * first or alone), env }. The choices: this case, the whole run, and one per startup step that ran.
   */
  openWhole(o, cx) {
    const runData = o.run ?? null, c = o.id && runData ? findCase(runData.cases, o.id) : null;
    const env = runData?.environment ?? o.env ?? this.environment()?.name;
    const sources = [];
    if (c) sources.push({ key: "case", label: "This case", path: c.output?.path ?? null, cut: c.output?.cut, why: "No output was kept for this case." });
    if (runData?.output?.file) sources.push({ key: "run", label: "Whole run", path: runData.output.path ?? null, cut: runData.output.cut, why: "The output of this run is not there any more." });
    const steps = runData ? (runData.startup?.steps ?? []).filter((s) => RAN.includes(s.state)).map((s) => s.name) : [];
    for (const name of new Set([...steps, ...(o.step ? [o.step] : [])])) sources.push({ key: `step:${name}`, label: name, step: name, path: null, why: "Looking for its output…" });
    if (!sources.length) return;
    const start = c?.at ? Date.parse(c.at) : NaN;
    const what = runData ? (runData.not_begun ? "A run that did not begin" : this.explainEnded(runData) ? "A run that ended early" : `The run of ${when(runData.started)}`) : `Startup on ${env}`;
    const ask = c && c.status !== "passed" ? (mode, cx) => this.askAgent({ mode, run: runData, cases: [c] }, cx)
      : o.step ? (mode, cx) => this.askAgent({ mode, run: runData, step: o.stepRow ?? { name: o.step }, env }, cx)
        : runData && this.explainEnded(runData) ? (mode, cx) => this.askAgent({ mode, run: runData, ended: true }, cx) : null;
    this.fields.release("whole-search");
    this.menu = null;
    this.whole = {
      sources, source: o.step && !c ? `step:${o.step}` : sources[0].key, query: "", onlyErrors: false, wrap: true, line: null, placed: null, cache: null, ask,
      title: [what, c ? `${c.id} ${c.title ?? ""}` : o.step ?? null].filter(Boolean).join("  ·  "),
      span: Number.isFinite(start) ? { start, end: start + (c.duration_ms ?? 0) } : null, spanOf: c?.id ?? null,
    };
    cx.notify();
    // Where each step keeps its output: asked once, and its file is read again (it grows while the step runs).
    cx.spawn(async (cx) => {
      for (const s of sources.filter((x) => x.step)) {
        try {
          const r = await api.command(this.folder, "startup", null, ["--json", "--env", env, "--lines", "1"], ["output", s.step]);
          if (r.ok && r.ran && r.file) { this.files?.delete(r.file); this.files?.delete(`${r.file}.times`); s.path = r.file; } else s.why = "Tests has not started it, so it has no output here.";
        } catch (e) { s.why = `Its output could not be found: ${String(e?.message ?? e)}`; }
        if (this.whole?.sources !== sources) return;
        cx.notify();
      }
    });
  },

  closeWhole(cx) { this.whole = null; this.fields.release("whole-search"); this.handle.focus(); cx.notify(); },

  pickSource(key, cx, line = null) {
    if (!this.whole) return;
    Object.assign(this.whole, { source: key, line, placed: line ? `${key}\n-2` : null, cache: null });
    if (line) this.later((cx) => { const w = this.whole, i = w?.cache?.firstRow.get(line); if (i !== undefined) this.wholeScroll.scroll_to_item(i, "center"); cx.notify(); }, cx);
    cx.notify();
  },

  // ---------------------------------------------------------------- an agent

  async loadSent(cx) {
    try { const r = await api.command(this.folder, "sent"); if (r.ok) this.sent = r.marks; } catch { /* the marks are a convenience */ }
    cx.notify();
  },

  agentThere(agent) { return agents().some((a) => a.address === agent.address); },
  goToAgent(agent, cx) { const a = agents().find((x) => x.address === agent.address); if (a) run("pane.focus", { pane: a.pane }); cx.notify(); },

  /** What would be sent: { text, ids, about } for `o` (see askAgent). */
  sendPlan(o) {
    const command = `sh "${appHome()}/mods/workdeck-tests/tests.sh"`, folder = this.data.folder, runFile = o.run?.file ?? null;
    const base = { mode: o.mode, command, folder, run: runFile, environment: o.run?.environment ?? o.env ?? this.environment()?.name };
    if (o.step) {
      const s = o.step, x = s.state === "failed" || s.message ? explainStep(s, failure(s, [])) : null;
      return { text: sentText({ ...base, step: { name: s.name, headline: x?.headline ?? `${s.name} did not start` } }), ids: [`step:${s.name}`], about: `the startup step ${s.name}` };
    }
    if (o.ended) return { text: sentText({ ...base, ended: { headline: this.explainEnded(o.run)?.sentence ?? "The run ended early." } }), ids: ["run"], about: "the run that ended early" };
    const cases = o.cases.map((c) => ({ id: c.id, title: c.title, headline: this.explainCase(o.run, c)?.headline ?? null }));
    const groups = cases.length > 1 ? groupsOf(o.cases).map((g) => ({ ...g, cases: g.cases.map((c) => ({ id: c.id })) })) : null;
    return { text: sentText({ ...base, cases, groups }), ids: cases.map((c) => c.id), groups: cases.length > 1 ? groupsOf(o.cases) : null, about: cases.length === 1 ? `${cases[0].id} ${cases[0].title ?? ""}`.trim() : `${cases.length} cases` };
  },

  /**
   * The question before anything is sent: which agent, and exactly what it gets. `o`: { mode: "explain" | "fix", run
   * (the run shown, with `file`), and one of cases: [case results], step: a startup step's row, ended: true }.
   */
  askAgent(o, cx) {
    const plan = this.sendPlan(o), rows = agentRows(agents(), this.space);
    const s = { to: rows.find((r) => r.here && !r.blocked)?.address ?? rows.find((r) => !r.blocked)?.address ?? null, fresh: null, busy: false };
    // "Already sent": only when all of this was sent a moment ago, about the same run.
    const marks = plan.ids.map((id) => markOf(this.sent, id, o.run?.file ?? null));
    const recent = marks.every((m) => m && sentJustNow(m) && (m.run ?? null) === (o.run?.file ?? null)) ? marks[0] : null;
    cx.spawn(async (cx) => {
      // The agents that can be started here, for "a new agent": the first that is installed.
      try { s.fresh = (await knownAgents()).find((a) => a.installed) ?? false; } catch { s.fresh = false; }
      if (!rows.length && s.fresh && s.to === null) s.to = "new";
      cx.notify();
    });
    const send = (to, cx) => {
      if (s.busy) return;
      s.busy = true;
      const row = rows.find((r) => r.address === to) ?? null;
      const agent = to === "new" ? { name: s.fresh.name, program: s.fresh.name, tab_name: "a new tab", fresh: true } : row ? { name: row.name, program: row.program, tab: row.tab, tab_name: row.tab_name, pane: row.pane, address: row.address } : null;
      cx.spawn(async (cx) => {
        // The mark first: sending brings the agent's tab to the front.
        try { const r = await api.command(this.folder, "sent-add", { ids: plan.ids, run: o.run?.file ?? null, mode: o.mode, agent }); if (r.ok) this.sent = r.marks; } catch { /* sent all the same */ }
        this.closeDialog(cx);
        if (to === "new") run("tab.new", { space: this.space, name: `${MODES[o.mode]}: ${plan.ids[0].replace(/^step:/, "")}`.slice(0, 40), folder: this.data.folder, argv: s.fresh.run, task: plan.text });
        else { setShared("workdeck-topbar.drawing", { do: "tell", agent: row?.address ?? null, words: plan.text, at: Date.now() }); run("workdeck-topbar.drawing"); }
        cx.notify();
      });
    };
    this.openDialog({
      width: 520,
      body: (t) => {
        const radio = (key, name, sub, off = false) => {
          const on = s.to === key;
          const e = h_flex().id(`agent-${key}`).flex_none().gap(11).px(11).py(8).items_center().rounded(9).when(on, (x) => x.bg(tint(t.foreground, "10")))
            .child(div().size(15).flex_none().flex().items_center().justify_center().rounded(8).border_1().border_color(on ? t.accent : t.dim).when(on, (x) => x.child(div().size(7).rounded(4).bg(t.accent))))
            .child(v_flex().flex_1().min_w(0).gap(2).child(div().truncate().text_size(13).font_medium().text_color(off ? t.dim : t.foreground).child(name)).child(div().truncate().text_size(11.5).text_color(off ? t.ansi3 : t.muted).child(sub)));
          return off ? e : this.tap(`agent-${key}`, e.cursor_pointer().hover((x) => x.bg(t.hover)), (cx) => { s.to = key; cx.notify(); });
        };
        const none = !rows.length && !s.fresh;
        return [
          title(`${MODES[o.mode]}: ${plan.about}`),
          text(t, o.mode === "fix" ? "An agent reads the case, the output and your code, tells you why, then fixes the cause and runs it again. You look at what it changed."
            : "An agent reads the case, the output and your code, and tells you why. It changes nothing."),
          plan.groups ? v_flex().id("send-groups").flex_none().max_h(92).overflow_y_scroll().gap(4).children(plan.groups.map((g, i) => h_flex().id(`send-group-${i}`).flex_none().gap(8).items_start().text_size(12)
            .child(div().flex_none().w(150).truncate().font_family(mono()).text_size(11.5).text_color(t.muted).child(g.cases.map((c) => c.id).join(", ")))
            .child(div().flex_1().min_w(0).whitespace_normal().child(g.words))
            .child(div().flex_none().text_size(11).text_color(t.dim).child(g.same ? "same cause" : "on its own")))) : null,
          plan.groups ? text(t, "Cases with the same first error are sent as one question.", t.dim) : null,
          div().flex_none().text_size(12).font_semibold().child(none ? "No agent is open in this space" : "Send to"),
          none ? text(t, "The same text can be copied: paste it in an agent's window.") : v_flex().id("send-to").flex_none().max_h(plan.groups ? 150 : 190).overflow_y_scroll().gap(2)
            .children(rows.map((r) => radio(r.address, r.name, r.blocked ? `${r.sub}: answer it first` : r.sub, r.blocked)))
            .when(Boolean(s.fresh), (x) => x.child(radio("new", "A new agent, in a new tab", s.fresh.name))),
          h_flex().flex_none().items_center().child(div().flex_1().text_size(12).font_semibold().child("What it gets"))
            .child(button(this, t, "send-copy", "Copy", (cx) => this.copyText(plan.text, "The text for an agent was copied.", cx), { height: 22 })),
          v_flex().id("send-text").flex_none().max_h(plan.groups ? 120 : 170).overflow_y_scroll().px(11).py(9).rounded(8).bg(t.background).border_1().border_color(t.border)
            .children(plan.text.split("\n").map((l, i) => div().id(`send-line-${i}`).whitespace_normal().font_family(mono()).text_size(11).text_color(i === 0 ? t.foreground : t.muted).child(l || " "))),
          recent ? text(t, `Already sent ${sentJustNow(recent)}${recent.agent ? ` to ${recent.agent.tab_name || recent.agent.name}` : ""}. Send it again?`, t.ansi3) : null,
          text(t, none ? "Names and paths only: secrets stay dots, and their values never leave the Keychain." : s.to === "new" ? "A new tab starts the agent with this as its first message. Secrets stay dots." : "It is put in the agent's input. You read it and press Enter. Secrets stay dots.", t.dim),
          h_flex().flex_none().gap(8).justify_end().flex_wrap().children([
            button(this, t, "cancel", "Cancel", (cx) => this.closeDialog(cx)),
            none || s.to === null ? button(this, t, "send-copy-for", "Copy for an agent", (cx) => send(null, cx), { kind: none ? "primary" : "plain" }) : null,
            none ? null : button(this, t, "send-now", recent ? "Send again" : "Send", (cx) => send(s.to, cx), { kind: "primary", disabled: s.to === null || s.busy }),
          ].filter(Boolean)),
        ].filter(Boolean);
      },
    }, cx);
  },

  /** A run went away without a result: what it left is kept as a run that ended early, and shown. */
  async keepEnded(dir, env, cx) {
    try {
      const r = await api.command(this.folder, "ended", null, ["--env", env], [dir]);
      return r.ok ? r.file : null;
    } catch { return null; }
  },

  /** Opens a case in the run of its last result (from the Overview). */
  openWhy(c, cx) {
    if (!c?.last?.run) return;
    this.store("view", "runs");
    this.openRun(c.last.run, cx);
    this.wantCase = c.id;
  },
};
