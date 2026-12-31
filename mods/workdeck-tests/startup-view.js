// The Startup view: what runs before the tests on one environment, top to bottom, and the form of the chosen step.
// Also what Startup adds to Runs: "Getting ready" at the head of a run, and a run that did not begin. The words and
// the logic are in startup-model.js; what is pressed is done in startup-actions.js.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { button, iconButton, mark, mono, segments, tint } from "./ui.js";
import { andList, bars, cap, envWords, failure, plain, progress, sinceWords, stateWords } from "./startup-model.js";
import { explainStep } from "./why-model.js";
import { sentRows, stepLines, whatHappened } from "./why-view.js";

const tone = (t, k) => ({ ok: t.ansi2, run: t.ansi3, was: t.ansi4, fail: t.ansi1, ask: t.ansi3 }[k] ?? t.dim);
const dot = (color) => div().size(7).flex_none().rounded(4).bg(color);
const label = (t, s, body) => v_flex().flex_1().min_w(0).gap(5).child(div().text_size(11.5).text_color(t.muted).child(s)).child(body);
const card = (t, id) => v_flex().id(id).flex_none().rounded(10).border_1().border_color(t.border).bg(t.surface ?? tint(t.foreground, "06"));

/** The state of a step in one line: a dot, the word, and what goes with it. */
export function stateLine(t, s, now) {
  const w = stateWords(s, now), color = tone(t, w.tone);
  return h_flex().flex_none().min_w(0).gap(6).items_center().text_size(11.5)
    .child(dot(color))
    .child(div().flex_1().min_w(0).truncate().text_color(["run", "fail", "ask"].includes(w.tone) ? color : t.muted).child(`${w.words}${w.extra ? `  ·  ${w.extra}` : ""}`));
}

const tag = (t, kind) => {
  const color = kind === "task" ? t.ansi5 : t.ansi4;
  return div().flex_none().px(6).py(1).rounded(4).text_size(9.5).font_semibold().bg(tint(color, "26")).text_color(color).child(kind === "task" ? "Task" : "Service");
};
const number = (t, n, on) => div().size(22).flex_none().flex().items_center().justify_center().rounded(11).bg(tint(t.foreground, "14")).text_size(11).font_semibold().text_color(on ? t.foreground : t.muted).child(String(n));

function stepCard(view, t, s, i, on, now) {
  const e = h_flex().id(`step-${i}`).flex_none().gap(12).px(14).py(11).items_start().rounded(10).border_1().border_color(on ? t.accent : t.border)
    .bg(on ? tint(t.accent, "12") : t.surface ?? tint(t.foreground, "06")).cursor_pointer().hover((x) => x.bg(on ? tint(t.accent, "18") : t.hover))
    .child(number(t, i + 1, on))
    .child(v_flex().flex_1().min_w(0).gap(5)
      .child(h_flex().gap(8).items_center().child(div().min_w(0).truncate().text_size(13).font_medium().child(s.name)).child(tag(t, s.kind))
        .when(s.for === "api" || s.for === "ui", (x) => x.child(div().flex_none().text_size(10.5).text_color(t.dim).child(s.for === "ui" ? "UI cases only" : "API cases only"))))
      .child(div().w_full().truncate().font_family(mono()).text_size(11.5).text_color(t.muted).child(plain(s.command)))
      .child(stateLine(t, s, now)));
  return view.tap(`step:${s.name}`, e, (cx) => view.pickStep(s.name, cx));
}

const check = (view, t, id, words, on, flip) => view.tap(id, h_flex().id(id).flex_none().gap(8).items_center().cursor_pointer()
  .child(div().size(15).flex_none().flex().items_center().justify_center().rounded(4).border_1().border_color(on ? t.accent : t.dim).when(on, (x) => x.bg(t.accent))
    .when(on, (x) => x.child(div().text_size(9.5).font_semibold().text_color(t.accent_foreground).child("✓"))))
  .child(div().text_size(12.5).child(words)), flip);

const output = (t, id, lines) => v_flex().id(id).flex_none().gap(3).px(12).py(10).rounded(8).bg(t.background).border_1().border_color(tint(t.foreground, "10")).font_family(mono()).text_size(11)
  .children(lines.filter((l) => l.trim()).map((l, i, lines) => div().id(`${id}-${i}`).whitespace_normal().text_color(i === lines.length - 1 ? t.foreground : t.muted).child(l || " ")));

/** A step that did not start: what happened, its last lines, and what can be done. */
function failCard(view, t, s, after) {
  const f = failure(s, after), env = view.environment();
  const act = {
    again: button(view, t, "step-again", "Try again", (cx) => view.startSteps({ step: view.startedOnly }, cx), { kind: "primary" }),
    edit: null,
    wait: button(view, t, "step-wait-more", `Try again, wait ${(s.wait ?? 60) * 2} s`, (cx) => view.startSteps({ step: view.startedOnly, wait: (s.wait ?? 60) * 2 }, cx), { kind: "primary" }),
    output: button(view, t, "fail-output", "Open output", (cx) => view.openOutput(s.name, cx)),
  };
  return v_flex().id("step-failed").flex_none().gap(8).px(12).py(11).rounded(9).bg(tint(t.ansi1, "12")).border_1().border_color(tint(t.ansi1, "40"))
    .child(h_flex().gap(9).items_center().child(mark(t, "failed")).child(div().flex_1().min_w(0).whitespace_normal().text_size(13).font_semibold().child(f.title)))
    .child(div().whitespace_normal().text_size(12).text_color(t.muted).child(f.why))
    .when(Boolean(s.lines?.length), (x) => x.child(stepLines(t, "fail-lines", s.lines)))
    .child(h_flex().flex_none().gap(8).px(10).py(7).items_start().rounded(8).bg(tint(t.foreground, "0a"))
      .child(div().flex_none().text_size(11).font_semibold().text_color(t.dim).child("Try")).child(div().flex_1().min_w(0).whitespace_normal().text_size(12).child(explainStep(s, f).try)))
    .child(h_flex().gap(8).justify_end().flex_wrap()
      .when(Boolean(env?.allowed) && view.data.cases.length > 0, (x) => x.child(button(view, t, "fail-without", "Run without startup", (cx) => view.runWithout(cx), { kind: "link", disabled: view.busy() })))
      .children(f.actions.map((a) => act[a]).filter(Boolean)))
    // The same two buttons as on a case: an agent can say why it did not start.
    .child(div().flex_none().h(1).bg(tint(t.foreground, "14")))
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(div().flex_1().min_w(80).text_size(12).text_color(t.muted).child("Ask an agent"))
      .child(button(view, t, "fail-whole", "Whole output", (cx) => view.openWhole({ step: s.name, stepRow: s, env: env?.name }, cx)))
      .child(button(view, t, "fail-explain", "Explain", (cx) => view.askAgent({ mode: "explain", step: s, env: env?.name }, cx)))
      .child(button(view, t, "fail-fix", "Explain and fix", (cx) => view.askAgent({ mode: "fix", step: s, env: env?.name }, cx), { kind: "primary" })))
    .children(sentRows(view, t, `step:${s.name}`));
}

function editor(view, t, s, width) {
  const e = view.stepDraft, d = e.d, fields = view.fields, ro = e.local;
  const set = (key) => (v, cx) => { d[key] = v; view.stepErrors = null; cx.notify(); };
  const busy = view.busy(), dirty = view.stepDirty();
  const two = width >= 440;
  const row = (a, b) => (two ? h_flex().flex_none().gap(12).items_start().child(a).child(b) : v_flex().flex_none().gap(12).child(a).child(b));
  const live = s && ["running", "starting"].includes(s.state);
  const head = h_flex().flex_none().gap(8).items_center().flex_wrap()
    .when(view.narrowStartup, (x) => x.child(button(view, t, "step-back", "‹ Steps", (cx) => view.pickStep(null, cx), { height: 26 })))
    .child(div().min_w(0).truncate().text_size(15).font_semibold().child(e.isNew ? "New step" : e.from))
    .when(Boolean(s), (x) => x.child(h_flex().flex_1().min_w(80).gap(6).items_center().text_size(11.5)
      .child(dot(tone(t, stateWords(s).tone))).child(div().flex_1().min_w(0).truncate().text_color(t.muted).child([stateWords(s).words, sinceWords(s)].filter(Boolean).join("  ·  ")))))
    .when(!s, (x) => x.child(div().flex_1()))
    .when(Boolean(s) && !e.isNew, (x) => x
      .child(button(view, t, "step-start", live ? "Restart" : "Start", (cx) => view.startSteps({ step: s.name, restart: live }, cx), { height: 26, disabled: busy || dirty, tooltip: dirty ? "Save the changes first" : live ? "Stops it and starts it again" : "Starts only this step" }))
      .when(live, (y) => y.child(button(view, t, "step-stop", "Stop", (cx) => view.stopSteps(s.name, cx), { kind: "danger", height: 26, disabled: view.stoppingSteps }))));
  const body = [head];
  if (s?.state === "failed") body.push(failCard(view, t, s, view.stepsShown().slice(view.stepsShown().findIndex((x) => x.name === s.name) + 1).filter((x) => x.state === "off").map((x) => x.name)));
  if (s?.state === "not_allowed") body.push(h_flex().id("step-ask").flex_none().flex_wrap().gap(9).px(12).py(9).items_center().rounded(9).bg(tint(t.ansi3, "14")).border_1().border_color(tint(t.ansi3, "40"))
    .child(dot(t.ansi3)).child(div().flex_1().min_w(150).whitespace_normal().text_size(12).child(s.changed ? "This command has changed since you allowed it. It runs only after you allow it again." : "This command is new. It runs only after you allow it."))
    .child(button(view, t, "step-allow", "Look and allow", (cx) => view.askAllowSteps([s], cx), { height: 26 })));
  if (s?.state === "was_running") body.push(div().flex_none().whitespace_normal().text_size(11.5).text_color(t.muted).child("It was already running when Tests looked. Tests uses it as it is, and never stops or restarts it."));
  if (ro) body.push(div().flex_none().whitespace_normal().text_size(11.5).text_color(t.ansi3).child("This step is written in tests/config.local.yaml, for this Mac only. Change it in that file."));
  else if (s?.local?.length) body.push(div().flex_none().whitespace_normal().text_size(11.5).text_color(t.muted).child(`On this Mac, tests/config.local.yaml changes ${andList(s.local.filter((k) => k !== "name"))}. Below is what the team's file says.`));
  const box = (name, value, change, o = {}) => (ro ? h_flex().h(28).px(8).items_center().rounded(7).border_1().border_color(t.border).child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).when(Boolean(o.code), (x) => x.font_family(mono())).child(value || " "))
    : fields.box(t, name, value, change, o));
  body.push(row(label(t, "Name", box("step-name", d.name, set("name"), { placeholder: "Backend" })), label(t, "Folder", box("step-in", d.in, set("in"), { placeholder: "the project's folder", code: true }))));
  body.push(label(t, "Command", box("step-command", d.command, set("command"), { placeholder: "npm run dev", code: true })).flex_none());
  if (!ro) {
    body.push(label(t, "It is a", h_flex().child(segments(view, t, "step-kind", [["service", two ? "Service: keeps running" : "Service"], ["task", two ? "Task: runs and ends" : "Task"]], d.kind, (k, cx) => { d.kind = k; view.stepErrors = null; cx.notify(); }))).flex_none());
  }
  const wait = label(t, d.kind === "task" ? "It may take" : "Wait at most", h_flex().gap(8).items_center().child(box("step-wait", d.wait, set("wait"), { width: 64 })).child(div().text_size(12).text_color(t.muted).child("seconds"))).flex_none();
  if (d.kind === "service") {
    if (!ro) body.push(label(t, "Ready when", h_flex().child(segments(view, t, "step-ready", [["http", two ? "Address answers" : "Address"], ["port", two ? "Port opens" : "Port"], ["text", two ? "Text appears" : "Text"]], d.ready, (k, cx) => { d.ready = k; view.stepErrors = null; cx.notify(); }))).flex_none());
    const how = d.ready === "http" ? label(t, "Address", box("step-address", d.address, set("address"), { placeholder: "http://localhost:8080/health", code: true }))
      : d.ready === "port" ? label(t, "Port", box("step-port", d.port, set("port"), { placeholder: "5432", code: true }))
        : label(t, "Text in its output", box("step-text", d.text, set("text"), { placeholder: "Listening on", code: true }));
    body.push(two ? h_flex().flex_none().gap(12).items_start().child(how).child(wait) : v_flex().flex_none().gap(12).child(how).child(wait));
  } else {
    body.push(div().flex_none().whitespace_normal().text_size(11.5).text_color(t.dim).child("A task is ready when it ends without an error. It runs in every run."));
    body.push(wait);
  }
  body.push(label(t, "Needed for", h_flex().gap(18).flex_wrap()
    .child(ro ? div().text_size(12.5).child(d.api && d.ui ? "API and UI cases" : d.api ? "API cases" : "UI cases") : check(view, t, "step-for-api", "API cases", d.api, (cx) => { d.api = !d.api; view.stepErrors = null; cx.notify(); }))
    .when(!ro, (x) => x.child(check(view, t, "step-for-ui", "UI cases", d.ui, (cx) => { d.ui = !d.ui; view.stepErrors = null; cx.notify(); })))).flex_none());
  if (Object.keys(d.env ?? {}).length) body.push(label(t, "Environment variables", div().whitespace_normal().font_family(mono()).text_size(11.5).text_color(t.muted).child(plain(envWords(d.env)))).flex_none(),
    div().flex_none().whitespace_normal().text_size(11).text_color(t.dim).child("Written in the file as env. $NAME is a secret: its value is dots in the output."));
  if (!e.isNew) {
    const out = view.stepOut?.name === e.from ? view.stepOut : null;
    body.push(h_flex().flex_none().items_center().child(div().flex_1().text_size(11.5).text_color(t.muted).child("Output"))
      .child(button(view, t, "step-output", "Open output", (cx) => view.openOutput(e.from, cx), { height: 24, disabled: !out?.ran, tooltip: out?.ran ? "Opens the whole output as a file. Secrets are dots." : "Tests has not started it yet" })));
    body.push(out?.lines?.length ? output(t, "step-lines", out.lines) : div().flex_none().text_size(11.5).text_color(t.dim).child(out?.ran ? "It has printed nothing." : s?.state === "was_running" ? "Tests did not start it, so it has no output here." : "No output yet."));
  }
  if (view.stepErrors?.length) body.push(v_flex().id("step-errors").flex_none().gap(3).px(12).py(9).rounded(8).bg(tint(t.ansi1, "14"))
    .children(view.stepErrors.map((l, i) => div().id(`step-error-${i}`).whitespace_normal().text_size(12).child(l))));
  const foot = h_flex().flex_none().min_h(44).px(16).py(8).gap(8).items_center().flex_wrap().border_t(1).border_color(t.border)
    .child(div().flex_1().min_w(60).truncate().font_family(mono()).text_size(11).text_color(t.dim).child(ro ? "tests/config.local.yaml" : "tests/config.yaml"))
    .when(!ro && !e.isNew && !dirty, (x) => x
      .child(iconButton(view, t, "step-up", "up", "Move up: it starts earlier", (cx) => view.moveStep(-1, cx), busy || !view.canMove(-1)))
      .child(iconButton(view, t, "step-down", "down", "Move down: it starts later", (cx) => view.moveStep(1, cx), busy || !view.canMove(1)))
      .child(button(view, t, "step-remove", "Remove", (cx) => view.askRemoveStep(cx), { kind: "danger", height: 26, disabled: busy }))
      .child(div().flex_none().text_size(11.5).text_color(t.muted).child("Saved")))
    .when(!ro && (dirty || e.isNew), (x) => x
      .child(button(view, t, "step-discard", e.isNew ? "Cancel" : "Discard", (cx) => view.discardStep(cx), { height: 26 }))
      .child(button(view, t, "step-save", view.savingStep ? "Saving…" : "Save", (cx) => view.saveStep(cx), { kind: "primary", height: 26, disabled: Boolean(view.savingStep) })));
  return v_flex().flex_1().min_w(0).h_full().min_h(0)
    .child(v_flex().id("step-editor").flex_1().min_h(0).overflow_y_scroll().px(16).py(14).gap(12).children(body))
    .child(foot);
}

/** No step yet: it is optional, and what could be done. */
function empty(view, t, env) {
  const found = view.found;
  const n = found?.length ?? 0;
  return v_flex().id("startup-empty").flex_1().min_h(0).overflow_y_scroll().items_center().justify_center().p(20)
    .child(card(t, "startup-first").w_full().max_w(440).p(18).gap(10)
      .child(div().text_size(15).font_semibold().child("What has to run first?"))
      .child(div().whitespace_normal().text_size(12.5).text_color(t.muted).child(`Your tests need an app that is running. Tests can start it for you before each run on ${cap(env)}, and wait until it is ready.`))
      .child(div().whitespace_normal().text_size(12.5).child("Optional. If you start your app yourself, you don't need this."))
      .when(found !== null && found !== undefined, (x) => x.child(h_flex().gap(9).px(11).py(8).items_center().rounded(8).bg(tint(n ? t.accent : t.foreground, n ? "18" : "0c")).text_size(12)
        .child(dot(n ? t.accent : t.dim)).child(div().flex_1().min_w(0).whitespace_normal().child(n ? `Found ${n} command${n === 1 ? "" : "s"} in this project` : "No commands were found in this project"))))
      .child(h_flex().gap(8).justify_end().flex_wrap()
        .child(button(view, t, "startup-by-hand", "Add by hand", (cx) => view.addStep(cx)))
        .child(button(view, t, "startup-look", "Look at them", (cx) => view.lookFound(cx), { kind: "primary", disabled: found !== null && found !== undefined && !n }))));
}

export function startupPage(view, t, size) {
  const env = view.environment(), boot = view.boot;
  const middle = (words, color) => v_flex().flex_1().items_center().justify_center().p(20).child(div().max_w(460).whitespace_normal().text_size(12).text_color(color ?? t.dim).child(words));
  if (!env) return middle("There is no environment in tests/config.yaml yet.");
  if (!boot || boot.environment !== env.name) return middle(view.bootError ?? "Looking what runs…", view.bootError ? t.ansi1 : null);
  const steps = view.stepsShown(), now = Date.now();
  const narrow = view.narrowStartup = size.width < 760;
  const e = view.stepDraft;
  if (!steps.length && !e) {
    // Startup belongs to one environment: say so when another one has steps.
    const other = view.data.startup?.environment && view.data.startup.environment !== env.name ? view.data.startup.environment : null;
    if (!env.allowed) return middle(`Nothing to start here: ${env.why}.`);
    return other ? v_flex().flex_1().min_h(0)
      .child(div().flex_none().px(16).pt(14).whitespace_normal().text_size(12).text_color(t.muted).child(`Nothing to start on ${cap(env.name)}. Startup belongs to one environment, and the steps you have are for ${cap(other)}.`))
      .child(empty(view, t, env.name)) : empty(view, t, env.name);
  }
  const started = steps.filter((s) => s.state === "running" || s.state === "starting").length;
  const busy = view.busy(), listWidth = narrow ? size.width : Math.round(Math.min(420, Math.max(320, size.width * 0.4)));
  const ask = steps.filter((s) => s.state === "not_allowed");
  const list = v_flex().w(listWidth).flex_none().h_full().min_h(0).when(!narrow, (x) => x.border_r(1).border_color(t.border))
    .child(v_flex().id("startup-steps").flex_1().min_h(0).overflow_y_scroll().px(16).py(14).gap(9)
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).font_semibold().child(`Before the tests, on ${cap(env.name)}`))
        .child(button(view, t, "startup-try", view.starting ? "Starting…" : "Try it", (cx) => view.startSteps({}, cx), { height: 26, disabled: busy || !steps.length, tooltip: "Starts the steps now, without tests" }))
        .child(button(view, t, "startup-add", "+ Add", (cx) => view.addMenu(cx), { height: 26 })))
      .child(div().flex_none().whitespace_normal().text_size(11.5).text_color(t.muted).child("Top to bottom. Each one waits until the one above is ready."))
      .when(ask.length > 0, (x) => x.child(h_flex().id("startup-ask").flex_none().flex_wrap().gap(9).px(12).py(9).items_center().rounded(9).bg(tint(t.ansi3, "14")).border_1().border_color(tint(t.ansi3, "40"))
        .child(dot(t.ansi3)).child(div().flex_1().min_w(150).whitespace_normal().text_size(12).child(`${ask.length === 1 ? "1 command needs" : `${ask.length} commands need`} your permission before ${ask.length === 1 ? "it runs" : "they run"}.`))
        .child(button(view, t, "startup-allow", "Look and allow", (cx) => view.askAllowSteps(ask, cx), { height: 26 }))))
      .children(steps.map((s, i) => stepCard(view, t, s, i, !narrow && e?.from === s.name && !e.isNew, now)))
      .child(div().flex_none().px(14).pt(2).text_size(11.5).text_color(t.dim).child(narrow ? "Then: sign-ins, then the cases. Press a step to edit it." : "Then: sign-ins, then the cases"))
      .when(started > 0 && !view.starting && !view.running, (x) => x.child(v_flex().id("startup-on").flex_none().mt(6).gap(4).px(12).py(10).rounded(9).bg(tint(t.foreground, "08"))
        .child(h_flex().items_center().child(div().flex_1().text_size(12).font_medium().child(`Started by Tests: ${started}`))
          .child(button(view, t, "startup-stop-all", "Stop all", (cx) => view.stopSteps(null, cx), { kind: "danger", height: 22, disabled: view.stoppingSteps })))
        .child(div().whitespace_normal().text_size(11.5).text_color(t.dim).child("They stay on so the next run begins at once. They stop when you press Stop or close Herdr.")))))
    .child(h_flex().flex_none().min_h(48).px(16).py(8).gap(8).items_center().flex_wrap().border_t(1).border_color(t.border)
      .child(div().flex_1().min_w(70).text_size(12).text_color(t.muted).child("After a run"))
      .child(segments(view, t, "after-run", [["keep", "Keep running"], ["stop", "Stop"]], boot.after_run, (k, cx) => view.setAfterRun(k, cx))));
  if (narrow) return e ? editor(view, t, steps.find((s) => s.name === e.from && !e.isNew) ?? null, size.width) : list;
  return h_flex().id("tests-startup").flex_1().min_w(0).min_h(0)
    .child(list)
    .child(e ? editor(view, t, steps.find((s) => s.name === e.from && !e.isNew) ?? null, size.width - listWidth)
      : v_flex().flex_1().items_center().justify_center().child(div().text_size(12).text_color(t.dim).child("Press a step to edit it.")));
}

// ---------------------------------------------------------------- in Runs

/** The head of a run that is starting what it needs: each step, its state and how long it took. */
export function gettingReady(view, t, steps, width) {
  const now = Date.now(), p = progress(steps), all = bars(steps, now);
  const first = Math.min(...steps.filter((s) => s.since).map((s) => s.since), now);
  const track = Math.max(60, Math.round((width - 52) * 0.5));
  const wide = width >= 620;
  const current = steps.find((s) => s.state === "starting") ?? steps.find((s) => s.state === "failed");
  return v_flex().flex_none().px(12).pt(12).child(card(t, "getting-ready")
    .child(h_flex().flex_none().gap(9).px(14).pt(12).pb(8).items_center()
      .child(mark(t, "running")).child(div().text_size(13.5).font_semibold().child("Getting ready"))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(`${p.ready} of ${p.of}  ·  ${Math.max(0, Math.round((now - first) / 1000))} s`))
      .when(Boolean(current), (x) => x.child(button(view, t, "ready-output", "Open output", (cx) => view.openOutput(current.name, cx), { height: 24 }))))
    .children(steps.map((s, i) => h_flex().id(`ready-${i}`).flex_none().h(34).px(14).gap(12).items_center().border_t(1).border_color(tint(t.foreground, "10"))
      .child(div().w(wide ? 130 : 96).flex_none().truncate().text_size(12.5).font_medium().text_color(s.state === "not_needed" ? t.dim : t.foreground).child(s.name))
      .child(div().flex_1().min_w(0).child(stateLine(t, s, now)))
      .when(wide, (x) => x.child(h_flex().w(track).flex_none().items_center()
        .child(div().w(Math.round(all[i].from * track)).flex_none())
        .child(all[i].dot ? div().size(6).flex_none().rounded(3).bg(t.ansi4) : div().w(Math.max(all[i].size ? 4 : 0, Math.round(all[i].size * track))).h(6).flex_none().rounded(3).bg(tone(t, stateWords(s).tone))))))));
}

/** A saved run that stopped in startup: no case ran. What happened first, then every step as it was. */
export function notBegun(view, t, run) {
  const n = run.not_begun.cases, step = run.not_begun.step;
  const env = view.environment(), b = view.explainBegun(run);
  return v_flex().id("not-begun").flex_1().min_h(0).overflow_y_scroll().p(14).gap(10)
    .child(div().flex_none().max_w(760).child(whatHappened(view, t, b.x, {
      id: "begun", ask: (mode, cx) => view.askAgent({ mode, run, step: b.step }, cx),
      more: [button(view, t, "begun-output", "Whole output", (cx) => view.openWhole({ run, step: b.step.name, stepRow: b.step }, cx))],
    })))
    .children(sentRows(view, t, `step:${b.step.name}`).map((e) => div().flex_none().max_w(760).child(e)))
    .when(Boolean(b.step.lines?.length), (x) => x.child(div().flex_none().max_w(760).child(stepLines(t, "begun-lines", b.step.lines))).child(div().flex_none().text_size(11.5).text_color(t.dim).child(`Some of the last lines of ${b.step.name}, from its first error. "Whole output" has all of them.`)))
    .child(card(t, "not-begun-card").max_w(760).p(14).gap(9)
      .child(h_flex().gap(9).items_center().child(mark(t, "blocked")).child(div().flex_1().min_w(0).whitespace_normal().text_size(13).font_semibold().child("This run did not begin"))
        .child(div().flex_none().px(7).py(1).rounded(4).text_size(10).font_semibold().bg(tint(t.ansi4, "24")).text_color(t.ansi4).child("Blocked")))
      .child(div().whitespace_normal().text_size(12.5).text_color(t.muted).child(`${step ?? "A step"} did not start, so ${n} case${n === 1 ? " was" : "s were"} not run. None of them counts as failed, and earlier results stay.`))
      .child(v_flex().gap(4).children((run.startup?.steps ?? []).map((s, i) => h_flex().id(`begun-${i}`).gap(10).items_center()
        .child(div().w(130).flex_none().truncate().text_size(12).child(s.name)).child(div().flex_1().min_w(0).child(stateLine(t, s))))))
      .child(h_flex().gap(8).justify_end().flex_wrap()
        .when(Boolean(env?.allowed), (x) => x.child(button(view, t, "begun-without", "Run without startup", (cx) => view.runWithout(cx), { kind: "link", disabled: view.busy() })))
        .child(button(view, t, "open-startup", "Open Startup", (cx) => view.openStartup(step, cx), { kind: "primary" }))));
}
