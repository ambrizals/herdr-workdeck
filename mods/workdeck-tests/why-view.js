// What a failure shows of itself: the "What happened" box (headline, what came instead, the facts, and the two buttons
// for an agent), the mark of what was sent, and the output of a case from its first error. The words come from
// why-model.js, output-model.js and send-model.js; what is pressed is done in send-actions.js.
import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome } from "herdr";
import { button, mark, mono, segments, tint } from "./ui.js";
import { errorOf, excerpt, tailShown } from "./output-model.js";
import { beforeWords } from "./why-model.js";
import { markOf, markWords } from "./send-model.js";
import { when } from "./runs-model.js";

const fact = (t, name, value, code = false) => v_flex().flex_none().min_w(0).gap(2)
  .child(div().text_size(11).text_color(t.dim).child(name))
  .child(div().whitespace_normal().text_size(12.5).font_medium().when(code, (x) => x.font_family(mono()).text_size(12)).child(value));

/** The colour of a kind's tag: a failed check is the app's (red), a blocked one waits (blue), the rest is an error (yellow). */
const tagColor = (t, tag) => (tag === "Failed" ? t.ansi1 : tag === "Blocked" ? t.ansi4 : t.ansi3);

/**
 * The box on top of a case that did not pass. `x`: the explanation; `o`: { id (for the names of its buttons), narrow,
 * ask (mode, cx) (the two buttons; left out without it), other: a button in place of "Explain and fix", more: [buttons],
 * mark: what was sent about it, onGo, fixed: { words, sub, show } }.
 */
export function whatHappened(view, t, x, o = {}) {
  const facts = [fact(t, "Kind", x.words)];
  if (x.where) facts.push(fact(t, "Where", x.where, true));
  const before = beforeWords(x.before, when);
  if (before) facts.push(fact(t, "Before", before));
  const id = o.id ?? "case";
  const box = v_flex().id(`what-${id}`).flex_none().w_full().min_w(0).gap(9).p(13).rounded(10).bg(tint(t.ansi1, "12")).border_1().border_color(tint(t.ansi1, "66"))
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(10.5).font_semibold().text_color(t.ansi1).child("WHAT HAPPENED"))
      .child(div().flex_none().px(7).py(1).rounded(4).text_size(10).font_semibold().bg(tint(tagColor(t, x.tag), "24")).text_color(tagColor(t, x.tag)).child(x.tag)))
    .child(div().whitespace_normal().text_size(14.5).font_semibold().child(x.headline))
    .when(Boolean(x.sentence), (b) => b.child(div().whitespace_normal().text_size(12.5).child(x.sentence)))
    .when(Boolean(x.about), (b) => b.child(div().whitespace_normal().text_size(12).text_color(t.muted).child(x.about)))
    .child((o.narrow ? v_flex().gap(8) : h_flex().gap(26).items_start().flex_wrap()).flex_none().children(facts))
    .when(Boolean(x.try), (b) => b.child(h_flex().flex_none().gap(8).px(10).py(7).items_start().rounded(8).bg(tint(t.foreground, "0a"))
      .child(div().flex_none().text_size(11).font_semibold().text_color(t.dim).child("Try")).child(div().flex_1().min_w(0).whitespace_normal().text_size(12).child(x.try))));
  if (o.ask || o.more?.length || o.other) box.child(div().flex_none().h(1).bg(tint(t.foreground, "14")))
    .child(h_flex().flex_none().gap(8).items_center().flex_wrap()
      .child(div().flex_1().min_w(o.narrow ? 0 : 80).truncate().text_size(12).text_color(t.muted).child(o.ask && !o.narrow ? "Ask an agent" : ""))
      .children(o.more ?? [])
      .when(Boolean(o.ask), (b) => b.child(button(view, t, `explain-${id}`, "Explain", (cx) => o.ask("explain", cx), { tooltip: "An agent reads the case, the output and your code, and tells you why. It changes nothing." })))
      .when(Boolean(o.ask) && !o.other, (b) => b.child(button(view, t, `fix-${id}`, "Explain and fix", (cx) => o.ask("fix", cx), { kind: "primary", tooltip: "The same, then it fixes the cause and runs this again. You look at what it changed." })))
      .when(Boolean(o.other), (b) => b.child(o.other)));
  return box;
}

/** What was sent about something, and what happened since: a row under the box. Empty when nothing was sent. */
export function sentRows(view, t, id, run = null) {
  const m = markOf(view.sent, id, run);
  if (!m) return [];
  const w = markWords(m, when), out = [];
  const there = m.agent && view.agentThere(m.agent);
  out.push(h_flex().id(`sent-${id}`).flex_none().gap(10).px(12).py(9).items_center().rounded(9).bg(tint(t.ansi3, "14")).border_1().border_color(tint(t.ansi3, "55"))
    .child(div().size(8).flex_none().rounded(4).bg(t.ansi3))
    .child(v_flex().flex_1().min_w(0).gap(2).child(div().truncate().text_size(12.5).font_medium().child(w.title)).child(div().truncate().text_size(11).text_color(t.dim).child(w.sub)))
    .when(Boolean(there), (b) => b.child(button(view, t, `sent-go-${id}`, "Go to that tab", (cx) => view.goToAgent(m.agent, cx), { height: 24 }))));
  const p = m.passed?.[id];
  if (p) out.push(v_flex().id(`fixed-${id}`).flex_none().gap(7).px(12).py(9).rounded(9).bg(tint(t.ansi2, "14")).border_1().border_color(tint(t.ansi2, "55"))
    .child(h_flex().gap(10).items_center().child(mark(t, "passed"))
      .child(v_flex().flex_1().min_w(0).gap(2).child(div().truncate().text_size(12.5).font_medium().child(`${id} passed in the run of ${when(p.started)}`))
        .child(div().truncate().text_size(11).text_color(t.dim).child("after it was sent")))
      .child(button(view, t, `fixed-show-${id}`, "Show", (cx) => { view.openRun(p.file, cx); view.wantCase = id; }, { height: 24 })))
    .when(Boolean(m.changed?.length), (b) => b
      .child(div().text_size(11.5).text_color(t.dim).child("Files changed in the project since it was sent (by anyone)"))
      .child(v_flex().gap(3).px(10).py(7).rounded(8).bg(t.background).children(m.changed.slice(0, 8).map((f, i) => div().id(`changed-${id}-${i}`).truncate().font_family(mono()).text_size(11.5).child(f)))
        .when(m.changed.length > 8, (y) => y.child(div().text_size(11).text_color(t.dim).child(`and ${m.changed.length - 8} more`))))));
  return out;
}

/** Lines of an output with their numbers; an error line is marked. `rows`: [{ n, text }]. */
export function outputBox(t, id, rows, { empty = "It printed nothing.", numbers = true } = {}) {
  return v_flex().id(id).flex_none().w_full().min_w(0).py(6).rounded(8).bg(t.background).border_1().border_color(t.border).overflow_hidden()
    .when(!rows.length, (b) => b.child(div().px(10).py(4).text_size(11.5).text_color(t.dim).child(empty)))
    .children(rows.map((r) => {
      const bad = errorOf(r.text);
      return h_flex().id(`${id}-${r.n}`).flex_none().gap(10).pl(6).pr(10).py(1).items_start().when(Boolean(bad), (x) => x.bg(tint(t.ansi1, "1a")))
        .when(numbers, (x) => x.child(div().w(34).flex_none().text_right().font_family(mono()).text_size(10.5).text_color(t.dim).child(String(r.n))))
        .child(div().flex_1().min_w(0).whitespace_normal().font_family(mono()).text_size(11).text_color(bad ? t.ansi1 : /^\s*(✓|→|page |k6 run|playwright test)/.test(r.text) ? t.muted : t.foreground).child(r.text || " "));
    }));
}

const dim = (t, s) => div().flex_none().whitespace_normal().text_size(11.5).text_color(t.dim).child(s);

/**
 * The lower part of a case: tabs (only those that have something), and under them the output from a few lines before
 * its first error, the failed requests, the console, or the picture. `steps`: the steps as elements, for the narrow
 * window, where they are a tab too.
 */
export function outputPart(view, t, run, c, width, steps = null) {
  const e = c.evidence, o = c.output, out = [];
  const tabs = [];
  if (steps?.length) tabs.push(["steps", "Steps"]);
  if (o?.lines) tabs.push(["output", `Output  ${o.lines}`]);
  if (e?.failed_requests?.length) tabs.push(["requests", `Requests  ${e.failed_requests.length}`]);
  if (e?.console_errors?.length) tabs.push(["console", `Console  ${e.console_errors.length}`]);
  if (e && (e.screenshot || e.page)) tabs.push(["picture", "Picture"]);
  if (!tabs.length) return c.status === "passed" || c.status === "blocked" ? [] : [dim(t, "No output was kept for this case.")];
  const chosen = view.caseTab?.[c.id];
  const tab = tabs.some(([k]) => k === chosen) ? chosen : steps?.length ? "steps" : tabs[0][0];
  const text = tab === "output" ? view.outputText(o.path) : null;
  const part = text?.lines ? excerpt(text.lines.length, o.first) : null;
  out.push(h_flex().id("case-tabs").flex_none().gap(8).items_center().flex_wrap()
    .child(segments(view, t, "case-tab", tabs, tab, (k, cx) => { view.caseTab = { ...(view.caseTab ?? {}), [c.id]: k }; cx.notify(); }))
    .child(div().flex_1().min_w(0))
    .when(tab === "output", (b) => b
      .when(Boolean(part), (x) => x.child(div().flex_none().text_size(11).text_color(t.dim).child(`${part.from}–${part.to} of ${part.total}${o.cut ? ", cut" : ""}`)))
      .child(button(view, t, "whole-output", width < 520 ? "Whole" : "Whole output", (cx) => view.openWhole({ run, id: c.id }, cx), { height: 24, tooltip: "Every line, with search and a list of the errors" }))
      .when(width >= 520, (x) => x.child(button(view, t, "copy-output", "Copy", (cx) => view.copyText(text.lines.slice(part.from - 1, part.to).join("\n"), "These lines were copied.", cx), { height: 24, disabled: !part, tooltip: "Copies the lines shown here. Secrets are dots." })))));
  if (tab === "steps") out.push(...steps);
  else if (tab === "output") {
    if (!o.path) out.push(dim(t, "The output file is not there any more."));
    else if (!text) out.push(dim(t, "Reading the output…"));
    else if (text.error) out.push(dim(t, `The output could not be read: ${text.error}`));
    else out.push(outputBox(t, "case-output", text.lines.slice(part.from - 1, part.to).map((l, i) => ({ n: part.from + i, text: l }))));
    if (o.cut) out.push(dim(t, "This output was long: its middle was left out when it was kept."));
  } else if (tab === "requests") {
    out.push(h_flex().flex_none().gap(6).text_size(11.5).child(div().flex_none().text_color(t.ansi4).font_semibold().child("API")).child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted).child(run.addresses?.api ?? "-")));
    out.push(v_flex().id("run-requests").flex_none().w_full().rounded(8).border_1().border_color(t.border).children(e.failed_requests.slice(0, 40).map((r, i) => h_flex().id(`request-${i}`).flex_none().gap(10).px(9).py(4)
      .child(div().flex_1().min_w(0).whitespace_normal().font_family(mono()).text_size(11.5).text_color(t.ansi1).child(`${r.method} ${String(r.url).replace(/^https?:\/\/[^/]+/, "")}`))
      .child(div().flex_none().font_family(mono()).text_size(11.5).text_color(t.ansi1).child(String(r.status ?? r.error))))));
  } else if (tab === "console") {
    out.push(v_flex().id("run-console").flex_none().w_full().p(9).gap(4).rounded(8).border_1().border_color(t.border).children(e.console_errors.slice(0, 40).map((m, i) => div().id(`console-${i}`).whitespace_normal().font_family(mono()).text_size(11).text_color(t.ansi1).child(String(m).slice(0, 2000)))));
  } else if (tab === "picture") {
    out.push(h_flex().flex_none().gap(6).text_size(11.5).child(div().flex_none().text_color(t.ansi5).font_semibold().child("UI")).child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted).child(e.page ?? "-")));
    const shot = e.screenshot, home = `${appHome()}/`, room = Math.max(160, width - 30);
    if (shot?.path?.startsWith(home)) {
      const scale = Math.min(1, room / shot.width, 360 / shot.height);
      const w = Math.round(shot.width * scale), h = Math.round(shot.height * scale);
      out.push(div().flex_none().w(w).h(h).rounded(6).border_1().border_color(t.border).overflow_hidden().child(image(shot.path.slice(home.length)).w(w).h(h)));
      out.push(h_flex().flex_none().child(button(view, t, "open-shot", "Open the picture", (cx) => view.openFile(shot.path, cx), { kind: "link", height: 22 })));
    } else out.push(dim(t, "No picture was kept."));
  }
  return out;
}

/** Some of the last lines of a startup step, from its first error: without numbers, as they are not the file's. */
export const stepLines = (t, id, lines) => outputBox(t, id, tailShown(lines), { numbers: false });

/** "All 3 at once" under the list of a run, with the groups of the same first error behind its buttons. */
export function allAtOnce(view, t, run, bad, width) {
  if (bad.length < 2) return null;
  return h_flex().id("all-at-once").flex_none().gap(6).px(10).py(8).items_center().border_t(1).border_color(t.border)
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(width >= 240 ? `All ${bad.length} at once` : `All ${bad.length}`))
    .child(button(view, t, "explain-all", "Explain", (cx) => view.askAgent({ mode: "explain", run, cases: bad }, cx), { height: 24, tooltip: "One question about all of them. Cases with the same first error go together." }))
    .child(button(view, t, "fix-all", "Fix", (cx) => view.askAgent({ mode: "fix", run, cases: bad }, cx), { height: 24, tooltip: "Explain and fix, for all of them" }));
}
