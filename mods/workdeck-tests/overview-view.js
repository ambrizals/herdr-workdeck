// The Overview: four numbers, the features, what needs attention and the last runs. What it says comes from
// overview-model.js.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { attention, bars, featureRows, numbers } from "./overview-model.js";
import { headline, when } from "./runs-model.js";
import * as M from "./model.js";
import { foundHints, missingBanner } from "./secrets-view.js";
import { button, mark, tint } from "./ui.js";

const toneColor = (t, tone) => ({ passed: t.ansi2, failed: t.ansi1, blocked: t.ansi3, error: t.ansi5, update: t.ansi3, running: t.accent }[tone] ?? t.dim);
const panel = (t) => v_flex().flex_none().min_w(0).rounded(9).border_1().border_color(t.border).bg(t.surface);
const panelHead = (t, title, right = "") => h_flex().flex_none().h(36).px(12).gap(8).items_center().border_b(1).border_color(t.border)
  .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().child(title))
  .child(div().flex_none().text_size(11).text_color(t.dim).child(right));
const line = (t) => tint(t.foreground, "10");

function card(t, id, color, name, value, note, least) {
  return v_flex().id(`card-${id}`).flex_1().min_w(least).px(14).py(10).gap(2).rounded(9).border_1().border_color(t.border).bg(t.surface)
    .child(h_flex().gap(7).items_center().child(div().size(7).rounded(4).flex_none().bg(color)).child(div().text_size(12).text_color(t.muted).child(name)))
    .child(div().text_size(24).font_semibold().child(String(value)))
    .child(div().w_full().truncate().text_size(11).text_color(t.dim).tooltip(note).child(note || " "));
}

/** `width` under 720: two to a row. */
function cards(view, t, width) {
  const least = width < 720 ? Math.floor((width - 16) / 2) : 130;
  const n = numbers(view.data.cases, view.live);
  const also = [n.blocked && `${n.blocked} blocked`, n.error && `${n.error} error${n.error === 1 ? "" : "s"}`].filter(Boolean).join(", ");
  const waiting = n.unconfirmed ? `${n.unconfirmed} not confirmed yet` : "";
  return h_flex().flex_none().flex_wrap().gap(10)
    .child(card(t, "cases", t.ansi4, "Cases", n.total, `${n.api} API with k6, ${n.ui} UI with Playwright`, least))
    .child(card(t, "passed", t.ansi2, "Passed", n.passed, "last result of each case", least))
    .child(card(t, "failed", t.ansi1, "Failed", n.failed, also ? `also ${also}` : "last result of each case", least))
    .child(card(t, "update", t.ansi3, "Needs update", n.update, waiting || (n.update ? "changed after the script was confirmed" : "every script is confirmed"), least));
}

const BAR = [["passed", "passed"], ["failed", "failed"], ["error", "error"], ["blocked", "blocked"], ["running", "running"], ["none", "none"]];

function features(view, t, width) {
  const rows = featureRows(view.data.features, view.data.cases, view.live), env = view.environment();
  const roomy = width >= 720, barWidth = width >= 900 ? 180 : 100;
  const missing = view.missingHere();
  return panel(t).child(panelHead(t, "Features"))
    .children(rows.map((r, i) => {
      const off = (env?.allowed ? null : env?.why ?? "No environment") ?? M.whyNotCases(view.data.cases.filter((c) => c.file === r.file), view.data.tools);
      // What this feature waits for, when a value is not set here.
      const needs = missing.filter((n) => view.data.cases.some((c) => c.file === r.file && n.cases.includes(c.id))).map((n) => n.name);
      const bad = r.bad ? view.data.cases.find((c) => c.id === r.bad) : null;
      const says = needs.length ? { words: `Needs ${needs.join(", ")}`, tone: "blocked" } : bad ? { words: `${r.words}: ${bad.last.headline}`, tone: r.tone } : r;
      const wide = missing.length || rows.some((x) => x.bad);
      return h_flex().id(`feature-${i}`).flex_none().h(44).px(12).gap(12).items_center().when(i > 0, (x) => x.border_t(1).border_color(line(t)))
        .child(v_flex().flex_1().min_w(0)
          .child(div().w_full().truncate().text_size(12.5).child(r.feature))
          .child(div().w_full().truncate().text_size(10.5).text_color(t.dim).child(r.file.replace(/^tests\//, ""))))
        .when(roomy, (x) => x.child(h_flex().flex_none().w(86).gap(8).text_size(11.5)
          .child(div().text_color(t.ansi4).child(`${r.api} API`)).child(div().text_color(t.ansi5).child(`${r.ui} UI`))))
        .child(h_flex().flex_none().w(barWidth).h(6).gap(2).children(BAR.filter(([k]) => r.counts[k]).map(([k]) =>
          div().flex_none().h(6).rounded(3).bg(k === "none" ? tint(t.foreground, "30") : toneColor(t, k)).w(Math.max(4, Math.floor((barWidth - 8) * r.counts[k] / r.total))))))
        .child(div().flex_none().w(wide ? (roomy ? Math.max(240, Math.min(460, width - 560)) : 130) : roomy ? 130 : 100).truncate().text_size(11.5).text_color(toneColor(t, says.tone)).tooltip(says.words).child(says.words))
        .when(Boolean(bad) && !needs.length && width >= 520, (x) => x.child(button(view, t, `why-feature-${i}`, "Why", (cx) => view.openWhy(bad, cx), { height: 24, tooltip: `Opens ${bad.id} in its run: what happened, the output, and the buttons for an agent` })))
        .when(width >= 620, (x) => x.child(div().flex_none().w(84).truncate().text_size(11).text_color(t.dim).child(r.last ? when(r.last) : "never run")))
        .child(button(view, t, `run-feature-${i}`, "Run", (cx) => view.runFeature(r.file, cx), { disabled: Boolean(view.running) || Boolean(off), tooltip: off ?? `Run the ${r.total} cases of ${r.feature}`, height: 24 }));
    }));
}

const SHOWN = 40;
function needs(view, t) {
  const items = attention(view.data.cases);
  return panel(t).child(panelHead(t, "Needs attention", items.length ? String(items.length) : ""))
    .when(!items.length, (x) => x.child(div().px(12).py(10).text_size(12).text_color(t.muted).child("Nothing: every case passed and no script needs an update.")))
    .children(items.slice(0, SHOWN).map((a, i) => {
      const open = (cx) => view.editCase(a.id, cx);
      return view.tap(`attention-${a.key}`, h_flex().id(`attention-${i}`).flex_none().px(12).py(7).gap(10).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
        .when(i > 0, (x) => x.border_t(1).border_color(line(t)))
        .child(mark(t, a.mark))
        .child(v_flex().flex_1().min_w(0)
          .child(h_flex().gap(7).min_w(0).items_center().child(div().flex_none().text_size(11).text_color(t.dim).child(a.id)).child(div().flex_1().min_w(0).truncate().text_size(12.5).child(a.title || "Untitled")))
          .child(div().w_full().truncate().text_size(11.5).text_color(toneColor(t, a.tone)).tooltip(a.text).child(a.text)))
        .when(Boolean(a.why), (x) => x.child(button(view, t, `why-${a.key}`, "Why", (cx) => view.openWhy(view.data.cases.find((c) => c.id === a.id), cx), { height: 22, tooltip: "Opens the case in its run: what happened, the output, and the buttons for an agent" })))
        .child(div().flex_none().text_color(t.dim).child("›")), open);
    }))
    .when(items.length > SHOWN, (x) => x.child(div().px(12).py(8).border_t(1).border_color(line(t)).text_size(11.5).text_color(t.dim).child(`and ${items.length - SHOWN} more: see Cases`)));
}

const TALL = 96;
function lastRuns(view, t) {
  const list = bars(view.runs);
  const newest = list.at(-1)?.run;
  const out = panel(t).child(panelHead(t, "Last 12 runs", list.length ? `since ${when(list[0].run.started)}` : ""));
  if (!list.length) return out.child(div().px(12).py(10).text_size(12).text_color(t.muted).child(view.runs ? "No runs yet." : "Reading the runs…"));
  const dot = (color, label) => h_flex().flex_none().gap(5).items_center().child(div().size(7).rounded(4).bg(color)).child(div().text_color(t.muted).child(label));
  return out
    .child(h_flex().flex_none().h(TALL + 24).px(12).py(12).gap(4).items_end().children(list.map(({ run, passed, bad }, i) =>
      view.tap(`bar-${run.file}`, v_flex().id(`bar-${i}`).flex_1().min_w(0).max_w(28).h(TALL).justify_end().gap(2).cursor_pointer().hover((s) => s.opacity(0.8))
        .tooltip(`${when(run.started)} · ${run.what}: ${headline(run.counts)}`)
        .when(bad > 0, (x) => x.child(div().w_full().flex_none().h(Math.max(3, Math.round(bad * (TALL - 2)))).rounded(2).bg(t.ansi1)))
        .when(passed > 0, (x) => x.child(div().w_full().flex_none().h(Math.max(3, Math.round(passed * (TALL - 2)))).rounded(2).bg(tint(t.ansi2, i === list.length - 1 ? "ff" : "99")))),
      (cx) => view.openRun(run.file, cx)))))
    .child(h_flex().flex_none().flex_wrap().px(12).pb(10).gap(12).items_center().text_size(11)
      .child(dot(t.ansi2, "Passed")).child(dot(t.ansi1, "Not passed"))
      .child(div().flex_1().min_w(120).truncate().text_color(t.foreground).child(`Last: ${headline(newest.counts)}`)));
}

export function overview(view, t, size) {
  const side = size.width >= 820;
  return v_flex().id("tests-overview").flex_1().min_h(0).overflow_y_scroll().px(12).py(12).gap(10)
    .children([missingBanner(view, t)].filter(Boolean))
    .child(cards(view, t, size.width - 24))
    .child(features(view, t, size.width - 24))
    .children(foundHints(view, t))
    .child(side
      ? h_flex().flex_none().gap(10).items_start().child(needs(view, t).flex_1()).child(lastRuns(view, t).w(Math.round(Math.min(420, size.width * 0.34))))
      : v_flex().flex_none().gap(10).child(needs(view, t)).child(lastRuns(view, t)));
}
