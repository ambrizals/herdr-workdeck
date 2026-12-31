// The Runs view: the list of earlier runs, and one run with its cases and everything about the chosen one. A run that goes
// on is shown the same way, from its events. Words and grouping are in runs-model.js.
import { div, image } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar } from "gpui-base";
import { appHome } from "herdr";
import { button, segments, mark, typeTag, tint, mono, notice } from "./ui.js";
import { STATUS, shortAddress } from "./model.js";
import { took, when, headline, verdict, countsOf, causes, findCase, groups, takersOf, withRow } from "./runs-model.js";
import { gettingReady, notBegun } from "./startup-view.js";

const code = (v) => (typeof v === "string" ? v : JSON.stringify(v));
const dim = (t, s) => div().text_size(11).text_color(t.dim).child(s);
const title = (t, s) => div().flex_none().pt(6).text_size(12.5).font_semibold().child(s);
const box = (t, id) => v_flex().id(id).flex_none().w_full().min_w(0).rounded(8).border_1().border_color(t.border);
const monoText = (t, s, color) => div().flex_1().min_w(0).whitespace_normal().font_family(mono()).text_size(11.5).text_color(color ?? t.foreground).child(s);
const pair = (t, i, expected, actual) => v_flex().id(`pair-${i}`).flex_none().gap(3)
  .child(h_flex().gap(8).items_start().px(8).py(4).rounded(6).bg(tint(t.ansi2, "14")).child(div().w(56).flex_none().text_size(11).text_color(t.muted).child("Expected")).child(monoText(t, code(expected))))
  .child(h_flex().gap(8).items_start().px(8).py(4).rounded(6).bg(tint(t.ansi1, "14")).child(div().w(56).flex_none().text_size(11).text_color(t.muted).child("Got")).child(monoText(t, code(actual))));

// ---------------------------------------------------------------- the list

export function runsList(view, t, size) {
  const runs = view.runs;
  const wide = size.width >= 760;
  const col = (w, child, color) => div().w(w).flex_none().truncate().text_size(12).text_color(color ?? t.muted).child(child);
  const head = h_flex().flex_none().h(30).px(14).gap(10).items_center().border_b(1).border_color(t.border)
    .child(div().w(14).flex_none()).child(col(96, "When", t.dim)).child(div().flex_1().min_w(0).text_size(12).text_color(t.dim).child("What was run"))
    .child(col(wide ? 250 : 200, "Result", t.dim))
    .when(wide, (x) => x.child(col(80, "Environment", t.dim)).child(col(60, "Took", t.dim)).child(col(130, "Commit", t.dim)));
  const rows = [...(view.running ? [null] : []), ...(runs ?? [])];
  for (const r of rows) view.hits.set(`run:${r ? r.file : "live"}`, (cx) => view.openRun(r?.file ?? "live", cx));
  const line = (r) => {
    const key = r ? r.file : "live";
    const row = h_flex().w_full().h(40).px(14).gap(10).items_center().cursor_pointer().hover((s) => s.bg(t.hover)).border_b(1).border_color(tint(t.foreground, "10"));
    if (!r) return row.child(mark(t, "running")).child(col(96, "Now", t.foreground)).child(div().flex_1().min_w(0).text_size(12.5).child("A run is going"))
      .child(col(wide ? 250 : 200, view.running.total ? `${view.running.done} of ${view.running.total}` : "Starting…"));
    const said = r.not_begun ? "Did not begin" : headline(r.counts);
    return row.tooltip(`${r.what}: ${said}`)
      .child(mark(t, r.not_begun ? "blocked" : verdict(r.counts)))
      .child(col(96, when(r.started), t.foreground))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child(r.what))
      .child(col(wide ? 250 : 200, said, t.foreground))
      .when(wide, (x) => x.child(col(80, r.environment)).child(col(60, took(r.duration_ms)))
        .child(col(130, r.commit ? `${r.commit}${r.uncommitted ? ` + ${r.uncommitted} changed` : ""}` : "no Git", r.uncommitted ? t.ansi3 : t.muted)));
  };
  const old = Math.max(0, (runs?.length ?? 0) - 20);
  return v_flex().flex_1().min_w(0).h_full().min_h(0)
    .child(head)
    .child(v_flex().flex_1().min_h(0).relative()
      .child(v_virtual_list("tests-runs", rows.length, rows.map(() => 40), (i) => rows[i]?.file ?? "live", (range) => rows.slice(range.start, range.end).map(line))
        .size_full().on_item_click((key, cx) => view.openRun(key, cx)))
      .child(Scrollbar.vertical("tests-runs").absolute().inset_0())
      .when(rows.length === 0, (x) => x.child(div().absolute().top(12).left(14).text_size(12).text_color(t.dim).child(runs ? "No runs yet. Run a case or a feature and it is listed here." : "Reading the runs…"))))
    .child(h_flex().flex_none().h(46).px(14).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5)
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`${runs?.length ?? 0} run${runs?.length === 1 ? "" : "s"}, kept on this Mac`))
      .child(button(view, t, "remove-runs", "Remove old runs", (cx) => view.askRemoveRuns(cx), { disabled: !old, tooltip: old ? `Keeps the newest 20 and removes ${old}` : "There are 20 runs or fewer: all are kept" })));
}

// ---------------------------------------------------------------- one run

/** The run shown: the file's, or one made from the events of the run that goes on. */
export function shownRun(view) {
  if (view.runPage !== "live") return view.runData;
  // The run has ended and its result file is being read.
  if (!view.running) return null;
  const known = new Map(view.data.cases.map((c) => [c.id, c]));
  const order = view.running?.order ?? [];
  return {
    live: true,
    cases: order.filter((id) => known.has(id)).map((id) => ({ ...known.get(id), status: view.live[id] ?? "none", duration_ms: null, checks: [], needs: [] })),
  };
}

function facts(view, t, run) {
  const fact = (name, value, color) => v_flex().flex_none().child(dim(t, name)).child(div().text_size(12).text_color(color ?? t.foreground).child(value));
  if (run.live) {
    const r = view.running;
    return h_flex().flex_none().gap(10).px(14).py(10).items_center().border_b(1).border_color(t.border)
      .child(mark(t, "running", 16)).child(div().text_size(15).font_semibold().child(r?.startup && !r.done && !r.current ? `Getting ready for ${r.total || "the"} case${r.total === 1 ? "" : "s"}` : r?.total ? `Running, ${r.done} of ${r.total}` : "Starting…"));
  }
  const counts = run.counts ?? countsOf(run.cases);
  const files = run.uncommitted === null || run.uncommitted === undefined ? "no Git" : run.uncommitted ? `${run.uncommitted} not committed` : "All committed";
  return h_flex().flex_none().flex_wrap().gap(18).px(14).py(9).items_center().border_b(1).border_color(t.border)
    .child(h_flex().flex_1().min_w(220).gap(10).items_center().child(mark(t, run.not_begun ? "blocked" : verdict(counts), 16))
      .child(div().flex_1().min_w(0).whitespace_normal().text_size(15).font_semibold().child(`${view.runWhat}: ${run.not_begun ? "did not begin" : headline(counts)}`)))
    .child(fact("Took", took(run.duration_ms)))
    .child(fact("Started", when(run.started)))
    .child(fact("Environment", run.environment))
    .child(fact("UI", shortAddress(run.addresses?.ui)))
    .child(fact("API", shortAddress(run.addresses?.api)))
    .child(fact("Branch", run.branch ?? "-"))
    .child(fact("Commit", run.commit ? run.commit.slice(0, 7) : "-"))
    .child(fact("Files", files, run.uncommitted ? t.ansi3 : null));
}

function causeBanner(view, t, run) {
  const all = causes(run.cases);
  if (!all.length) return null;
  return v_flex().flex_none().px(10).pt(10).gap(6).children(all.slice(0, 3).map(({ id, blocked }) => {
    const c = findCase(run.cases, id);
    const how = c?.status === "error" ? "errored" : "failed";
    return notice(t, c?.status === "error" ? t.ansi5 : t.ansi1, `${id}${c?.title ? ` ${c.title}` : ""} ${how}, so ${blocked} case${blocked === 1 ? " was" : "s were"} not run.`, [],
      c ? [button(view, t, `cause-${id}`, `Go to ${id}`, (cx) => view.pickRunCase(id, cx), { kind: "link", height: 18 })] : []);
  }));
}

function caseList(view, t, run, width) {
  const counts = countsOf(run.cases), bad = run.cases.length - counts.passed;
  const rows = groups(run.cases, run.live ? "all" : view.runFilter).flatMap((g) => [{ key: `group:${g.type}`, group: g }, ...g.cases.map((c) => ({ key: `case:${c.id}`, c }))]);
  for (const r of rows) if (r.c) view.hits.set(`run-case:${r.c.id}`, (cx) => view.pickRunCase(r.c.id, cx));
  const known = new Set(view.data.cases.map((c) => c.id));
  const line = (r) => {
    if (r.group) return h_flex().w_full().h(30).px(12).items_center().text_size(11.5).text_color(t.muted)
      .child(div().flex_1().min_w(0).truncate().child(r.group.label))
      .child(div().flex_none().text_color(t.dim).child(run.live ? String(r.group.total) : `${r.group.passed} of ${r.group.total}`));
    const c = r.c, on = view.runCase === c.id;
    return h_flex().w_full().h(46).px(6).items_center()
      .child(h_flex().w_full().h(42).px(8).gap(9).items_center().rounded(8).cursor_pointer().when(on, (x) => x.bg(tint(t.foreground, "14"))).hover((s) => s.bg(t.hover))
        .tooltip(`${c.id}: ${STATUS[c.status] ?? c.status}`)
        .child(mark(t, c.status))
        .child(v_flex().flex_1().min_w(0)
          .child(div().w_full().truncate().text_size(12.5).when(on, (x) => x.font_medium()).child(c.title || "Untitled"))
          .child(div().w_full().truncate().text_size(10.5).text_color(t.dim).child(`${c.id} · ${STATUS[c.status] ?? c.status}${known.has(c.id) ? "" : " · no longer a case"}`)))
        .when(width >= 220, (x) => x.child(div().flex_none().text_size(11).text_color(t.dim).child(took(c.duration_ms)))));
  };
  return v_flex().w(width).h_full().flex_none().min_h(0).border_r(1).border_color(t.border)
    .when(!run.live, (x) => x.child(h_flex().flex_none().p(8).child(segments(view, t, "run-filter", [["all", `All ${run.cases.length}`], ["bad", `Not passed ${bad}`]], view.runFilter, (k, cx) => { view.runFilter = k; cx.notify(); }))))
    .child(v_flex().flex_1().min_h(0).relative()
      .child(v_virtual_list("tests-run-cases", rows.length, rows.map((r) => (r.group ? 30 : 46)), (i) => rows[i]?.key ?? String(i), (range) => rows.slice(range.start, range.end).map(line))
        .size_full().on_item_click((key, cx) => { if (key.startsWith("case:")) view.pickRunCase(key.slice(5), cx); }))
      .child(Scrollbar.vertical("tests-run-cases").absolute().inset_0())
      .when(!rows.length, (x) => x.child(div().absolute().top(8).left(14).text_size(12).text_color(t.dim).child(run.live ? "Starting…" : "Every case passed."))));
}

function checkLine(t, i, k) {
  return v_flex().id(`check-${i}`).flex_none().gap(3)
    .child(h_flex().gap(8).items_center().child(mark(t, k.ok ? "passed" : "failed", 12)).child(div().flex_1().min_w(0).whitespace_normal().text_size(12).child(`${k.row ? `Row ${k.row}: ` : ""}${k.name}`))
      .when(k.ok, (x) => x.child(div().flex_none().max_w(220).truncate().font_family(mono()).text_size(11).text_color(t.dim).child(code(k.actual)))))
    .when(!k.ok, (x) => x.child(pair(t, i, k.expected, k.actual)));
}

/** The steps as they were in the run, each with its checks; checks that belong to no step stand under "Checks". */
function steps(view, t, run, c) {
  const now = view.data.cases.find((x) => x.id === c.id)?.steps;
  const list = c.steps ?? now ?? [];
  const checks = c.rows ? [] : c.checks ?? [];
  const out = [];
  if (list.length) out.push(title(t, c.steps ? "Steps" : "Steps (as the case is now)"));
  list.forEach((s, i) => {
    const mine = checks.filter((k) => k.step === i + 1);
    const status = mine.some((k) => !k.ok) ? "failed" : mine.length ? "passed" : "none";
    out.push(box(t, `run-step-${i}`).p(9).gap(6)
      .child(h_flex().gap(8).items_center().child(mark(t, status, 13)).child(div().flex_1().min_w(0).whitespace_normal().text_size(12).child(`${i + 1}. ${s.do}`)))
      .children((s.expect ?? []).map((e) => div().pl(21).whitespace_normal().text_size(11.5).text_color(t.muted).child(`Expected: ${e}`)))
      .children(mine.map((k, j) => checkLine(t, `${i}-${j}`, k))));
  });
  const rest = checks.filter((k) => !k.step || k.step > list.length);
  if (rest.length) out.push(title(t, "Checks made"), box(t, "run-checks").p(9).gap(6).children(rest.map((k, j) => checkLine(t, `x-${j}`, k))));
  return out;
}

function values(t, id, data) {
  const list = Object.entries(data ?? {});
  if (!list.length) return null;
  return box(t, id).children(list.map(([k, v]) => h_flex().id(`${id}-${k}`).flex_none().gap(10).px(9).py(4).items_start()
    .child(div().w(110).flex_none().truncate().font_family(mono()).text_size(11.5).text_color(t.ansi3).child(k)).child(monoText(t, code(v)))));
}

/** A failed ui case: the page as it was (UI), beside it what it asked the API and what the console said. */
function evidence(view, t, run, c, width) {
  const e = c.evidence;
  if (!e) return [];
  const side = width >= 640, column = side ? Math.floor((width - 40) / 2) : width - 30;
  const address = (kind, color, value) => h_flex().flex_none().gap(6).text_size(11.5).child(div().flex_none().text_color(color).font_semibold().child(kind)).child(div().flex_1().min_w(0).whitespace_normal().text_color(t.muted).child(value));
  const left = v_flex().flex_none().w(column).gap(6).child(title(t, "The page when it failed")).child(address("UI", t.ansi5, e.page ?? "-"));
  const shot = e.screenshot, home = `${appHome()}/`;
  if (shot?.path.startsWith(home)) {
    const scale = Math.min(1, column / shot.width, 320 / shot.height);
    const w = Math.round(shot.width * scale), h = Math.round(shot.height * scale);
    left.child(div().flex_none().w(w).h(h).rounded(6).border_1().border_color(t.border).overflow_hidden().child(image(shot.path.slice(home.length)).w(w).h(h)));
    left.child(h_flex().child(button(view, t, "open-shot", "Open the screenshot", (cx) => view.openFile(shot.path, cx), { kind: "link", height: 22 })));
  } else left.child(dim(t, "No screenshot was kept."));
  const right = v_flex().flex_none().w(column).gap(6).child(title(t, "What the page asked the API")).child(address("API", t.ansi4, run.addresses?.api ?? "-"))
    .child(e.failed_requests?.length ? box(t, "run-requests").children(e.failed_requests.slice(0, 20).map((r, i) => h_flex().id(`request-${i}`).flex_none().gap(10).px(9).py(4)
      .child(monoText(t, `${r.method} ${String(r.url).replace(/^https?:\/\/[^/]+/, "")}`, t.ansi1)).child(div().flex_none().font_family(mono()).text_size(11.5).text_color(t.ansi1).child(String(r.status ?? r.error))))) : dim(t, "No request to the API failed."))
    .child(title(t, "Browser console"))
    .child(e.console_errors?.length ? box(t, "run-console").p(9).gap(4).children(e.console_errors.slice(0, 20).map((m) => div().whitespace_normal().font_family(mono()).text_size(11).text_color(t.ansi1).child(String(m).slice(0, 500)))) : dim(t, "No errors in the console."));
  return [(side ? h_flex().items_start().gap(12) : v_flex().gap(8)).flex_none().child(left).child(right)];
}

function detail(view, t, run, width) {
  const c = findCase(run.cases, view.runCase);
  if (!c) return v_flex().flex_1().items_center().justify_center().child(dim(t, run.live ? "Starting…" : "Pick a case."));
  const body = [h_flex().flex_none().gap(8).items_center()
    .child(mark(t, c.status)).child(div().flex_none().text_size(12).font_family(mono()).text_color(t.dim).child(c.id))
    .child(div().flex_1().min_w(0).whitespace_normal().text_size(15).font_semibold().child(c.title || "Untitled"))
    .child(typeTag(t, c.type)).child(div().flex_none().text_size(11).text_color(t.dim).child(took(c.duration_ms)))];
  if (run.live) body.push(div().text_size(12).text_color(t.muted).child(c.status === "running" ? "Running now. The details appear when the run ends." : c.status === "none" ? "Waiting for its turn." : `${STATUS[c.status]}. The details appear when the run ends.`));
  else {
    if (c.status === "blocked" && c.missing) {
      const name = c.missing[0];
      body.push(notice(t, t.ansi3, c.message, [], view.secretNamed(name)?.entries.length || view.secretNamed(name)?.envVar ? []
        : [button(view, t, "blocked-set", "Set value", (cx) => view.openSet(name, { from: "run" }, cx), { kind: "primary", height: 24 })]));
    } else if (c.status === "blocked") {
      const cause = findCase(run.cases, c.cause);
      body.push(notice(t, t.ansi3, `Not run, because ${c.cause ?? "another case"}${cause?.title ? ` ${cause.title}` : ""} did not pass.`, [c.message, "This says nothing about the case itself."].filter(Boolean),
        cause ? [button(view, t, "go-cause", `Go to ${c.cause}`, (cx) => view.pickRunCase(c.cause, cx), { kind: "link", height: 18 })] : []));
    } else if (c.message && c.status !== "passed" && !(c.checks ?? []).some((k) => !k.ok)) body.push(notice(t, c.status === "error" ? t.ansi5 : t.ansi1, c.status === "error" ? "Error" : "Failed", [String(c.message).replace(/^=+( logs )?=*$\n?/gm, "").trim().slice(0, 1500)]));
    if (c.rows) {
      body.push(title(t, `Rows of the list of values`));
      for (const r of c.rows) body.push(box(t, `run-row-${r.row}`).p(9).gap(6)
        .child(h_flex().gap(8).items_center().child(mark(t, r.status, 13)).child(div().flex_1().text_size(12).child(`Row ${r.row}: ${STATUS[r.status] ?? r.status}`)).child(dim(t, took(r.duration_ms))))
        .child(values(t, `row-values-${r.row}`, r.data) ?? div())
        .when(Boolean(r.message) && r.status !== "passed" && !(r.checks ?? []).some((k) => !k.ok), (x) => x.child(monoText(t, String(r.message).slice(0, 600), t.muted)))
        .children((r.checks ?? []).filter((k) => !k.ok).map((k, j) => checkLine(t, `r${r.row}-${j}`, k)))
        .children(r.status !== "passed" ? [keepButton(view, t, c, r)] : []));
    }
    body.push(...steps(view, t, run, c));
    body.push(...evidence(view, t, run, c, width));
    const used = values(t, "run-values", c.data);
    if (used) body.push(title(t, "Values in this run"), used);
    if (c.needs?.length) body.push(title(t, "What it needed"), box(t, "run-needs").children(c.needs.map((n, i) => {
      const there = run.cases.some((x) => x.id === n.case);
      return h_flex().id(`run-need-${i}`).flex_none().gap(8).px(9).py(5).items_center().text_size(12)
        .child(mark(t, n.status, 13)).child(div().flex_1().min_w(0).truncate().child(`${n.case} ${n.title ?? ""}`)).child(dim(t, STATUS[n.status] ?? n.status))
        .when(there, (x) => x.child(button(view, t, `need-go-${n.case}`, "Show", (cx) => view.pickRunCase(n.case, cx), { kind: "link", height: 18 })));
    })));
  }
  return v_flex().id(`run-detail-${c.id}`).flex_1().min_h(0).overflow_y_scroll().px(14).py(12).gap(8).children(body);
}

/** "Add to the list of values", off with the reason when this case does not allow it. */
function keepButton(view, t, c, ran) {
  const now = view.data.cases.find((x) => x.id === c.id);
  const r = withRow(now?.edit, { ...ran, type: c.type }, takersOf(view.data.cases, c.id));
  return h_flex().flex_none().child(button(view, t, ran.row ? `keep-${ran.row}` : "keep", "Add to the list of values", (cx) => view.keepValues(c.id, { ...ran, type: c.type }, cx),
    { disabled: Boolean(r.why), tooltip: r.why ?? `Adds ${Object.values(r.values).join(", ")} as a row of ${c.id}` }));
}

export function runPage(view, t, size) {
  const run = shownRun(view);
  if (!run) return v_flex().flex_1().items_center().justify_center().child(dim(t, "Reading the run…"));
  const listWidth = size.width >= 940 ? 280 : size.width >= 700 ? 220 : 180;
  const c = run.live ? null : findCase(run.cases, view.runCase);
  const exists = c && view.data.cases.some((x) => x.id === c.id);
  const banner = run.live ? null : causeBanner(view, t, run);
  // A run that stopped in startup has no case to show.
  if (run.not_begun) return v_flex().flex_1().min_w(0).h_full().min_h(0).child(facts(view, t, run)).child(notBegun(view, t, run));
  // While the run starts what it needs, that is its first part.
  const boot = run.live && view.running?.startup && !view.running.done && !view.running.current ? view.running.startup : null;
  return v_flex().flex_1().min_w(0).h_full().min_h(0)
    .child(facts(view, t, run))
    .child(boot ? gettingReady(view, t, boot, size.width) : banner ?? div())
    .child(h_flex().flex_1().min_h(0).child(caseList(view, t, run, listWidth)).child(v_flex().flex_1().min_w(0).h_full().min_h(0)
      .child(detail(view, t, run, size.width - listWidth))
      .when(Boolean(c), (x) => x.child(h_flex().flex_none().flex_wrap().justify_end().min_h(46).px(12).py(8).gap(8).items_center().border_t(1).border_color(t.border)
        .child(div().flex_1().min_w(100).truncate().text_size(11.5).text_color(t.dim).child("Kept on this Mac"))
        .child(button(view, t, "edit-case", "Edit case", (cx) => view.editCase(c.id, cx), { disabled: !exists, tooltip: exists ? "" : "The case is not in the files any more" }))
        .child(c.rows ? div() : keepButton(view, t, c, c))
        .child(button(view, t, "same-values", "Run with the same values", (cx) => view.rerun("same", cx), { kind: "primary", disabled: Boolean(view.running) || Boolean(view.rerunOff()), tooltip: view.rerunOff() ?? "The whole run again, with the values it made up" })))))) ;
}
