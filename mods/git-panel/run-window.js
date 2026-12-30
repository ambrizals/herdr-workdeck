// A window for one GitHub Actions run: every job with its steps, their times and their log, a summary with the
// order of the jobs, errors, warnings and files to download, and buttons to run it again, cancel it or hand it to an
// agent. It follows a run that isn't done. Its repository and machine stay with it when the user goes elsewhere.
// GitLab's pipelines have the smaller window of failure.js. What GitHub's answers mean is in run-model.js, and what is
// asked in run-read.js.
import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Popover, Scrollbar, v_virtual_list, VirtualListScrollHandle } from "gpui-base";
import { agents, closeOverlay, hc, knownAgents, openOverlay, props, run as command, settings, spaces, terminals, theme } from "herdr";
import * as C from "./controls.js";
import { nameOf } from "./agent-name.js";
import * as M from "./run-model.js";
import { reader } from "./run-read.js";

const LIVE_EVERY = 4000, SOON = 1500, STEP = 33, LINE = 19, NOTE = 40, LEFT = 262;
const COLOR = { bad: "ansi1", run: "ansi3", wait: "dim", ok: "ansi2", skip: "dim" };
export const colorOf = (t, kind) => t[COLOR[kind]] ?? t.dim;

// A state as a small round mark, as in the graph and the PRs panel.
export function mark(t, kind, size = 16) {
  const color = colorOf(t, kind);
  const el = div().size(size).flex_none().rounded(size / 2).flex().items_center().justify_center().text_color(color);
  if (kind === "run") return el.child(svg(C.chrome("spinner")).size(size - 2).spin(1100));
  if (kind === "wait") return el.border(1.5).border_color(color).child(div().size(4).rounded(2).bg(color));
  el.bg(`${color.slice(0, 7)}2e`);
  if (kind === "skip") return el.child(div().w(size * 0.4).h(1.5).bg(color));
  return el.child(svg(C.chrome(kind === "ok" ? "check" : "x")).size(Math.round(size * 0.62)));
}
export function statePill(t, kind, label) {
  const color = kind === "wait" || kind === "skip" ? t.muted : colorOf(t, kind);
  return h_flex().flex_none().h(20).px(8).gap(5).items_center().rounded(10).bg(`${color.slice(0, 7)}24`).text_size(11.5).font_medium().text_color(color)
    .child(div().size(6).rounded(3).bg(color)).child(label);
}

// The right-click menu of a job is a popup, so another copy of this mod: the copies share this.
const menus = new Map();
let menuNo = 0;
export class RunMenu {
  init() { this.items = menus.get(props()?.runMenu) ?? []; menus.delete(props()?.runMenu); }
  render() {
    const t = theme(), close = () => closeOverlay(props().overlay);
    return v_flex().id("run-menu").size_full().p(6).bg(t.popover).text_size(12.5).text_color(t.foreground)
      .children(this.items.map((x, i) => v_flex().flex_none().when(Boolean(x.rule), (e) => e.mt(3).pt(3).border_t(1).border_color(t.border))
        .child(h_flex().id(`run-menu-${i}`).h(29).px(9).items_center().rounded(7).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { close(); x.act(cx); }).child(x.label))));
  }
}
function openMenu(items) {
  const id = ++menuNo;
  menus.set(id, items);
  openOverlay({ mod: "git-panel", kind: "popup", width: 210, height: 14 + items.length * 29 + items.filter((x) => x.rule).length * 7, props: { runMenu: id } });
}

export default class RunWindow {
  init(cx) {
    const p = props(), { run, root, on, repo } = p.failure;
    this.overlay = p.overlay;
    this.id = run.id; this.url = run.url; this.repo = repo; this.on = on ?? null;
    this.gh = reader(repo, root, on);
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.want = run.job ? String(run.job) : null;
    this.title = run.title ?? run.name ?? "Workflow run";
    this.jobs = []; this.logs = new Map(); this.open = new Map(); this.at = null; this.notes = null; this.files = null; this.columns = null;
    this.scroll = VirtualListScrollHandle.new();
    this.find = InputState.new({ placeholder: "Search this log" });
    this.find.on("change", (_e, cx) => { this.words = this.find.value(); cx.notify(); });
    this.words = "";
    this.known = [];
    const space = spaces().find((s) => s.active);
    this.space = space?.id ?? null;
    knownAgents({ on: this.on }).then((list) => { this.known = list.filter((a) => a.installed); }, () => {});
    this.read(cx);
    // The times move by the second while something runs, and GitHub is asked every few seconds.
    cx.timer.every(1000, (cx) => {
      if (!this.live()) return;
      if (Date.now() - this.asked > (this.soon ? SOON : LIVE_EVERY)) this.read(cx);
      cx.notify();
    });
  }

  live() { return Boolean(this.run ? !M.isDone(this.run) || this.soon : !this.error); }

  read(cx) {
    if (this.reading) return;
    this.reading = true; this.asked = Date.now();
    cx.spawn(async (cx) => {
      try {
        const [run, jobs] = await Promise.all([this.gh.run(this.id), this.gh.jobs(this.id)]);
        // Just asked to run again: GitHub may still answer with the attempt before.
        if (this.soon && (!M.isDone(run) || Date.now() > this.soon)) this.soon = null;
        if (this.run && this.run.run_attempt !== run.run_attempt) { this.logs.clear(); this.open.clear(); this.notes = null; this.files = null; this.at = null; }
        const was = this.run;
        this.run = run; this.jobs = jobs; this.error = null; this.readAt = Date.now();
        if (run.display_title) this.title = run.display_title;
        if (this.at === null) {
          const first = jobs.find((j) => String(j.id) === this.want) ?? M.firstJob(jobs);
          this.want = null;
          this.at = first ? String(first.id) : "summary";
        }
        if (this.at !== "summary" && !jobs.some((j) => String(j.id) === this.at)) this.at = "summary";
        if (was && !M.isDone(was) && M.isDone(run)) { this.notes = null; this.files = null; }
        // GitHub can need a moment to have the log of a job that is just done.
        for (const [id, log] of this.logs) if (log.error && !M.isDone(run)) this.logs.delete(id);
        this.more(cx);
      } catch (e) { this.error = String(e.message || e); }
      this.reading = false;
      cx.notify();
    });
  }

  get job() { return this.at === "summary" ? null : this.jobs.find((j) => String(j.id) === this.at) ?? null; }

  // What the part on screen needs besides the jobs.
  more(cx) {
    const job = this.job, run = this.run;
    if (job && M.isDone(job) && !this.logs.has(job.id) && M.kindOf(job) !== "skip") {
      const entry = { loading: true };
      this.logs.set(job.id, entry);
      cx.spawn(async (cx) => {
        try {
          const { text, cut } = await this.gh.log(job.id);
          entry.steps = M.splitLog(text, job.steps); entry.cut = cut;
        } catch (e) { entry.error = String(e.message || e); }
        entry.loading = false;
        cx.notify();
      });
    }
    if (this.at !== "summary" || !run) return;
    if (this.columns === null) {
      this.columns = false;
      if (run.path) this.gh.workflow(run.path.split("@")[0], run.head_sha).then((text) => { this.yaml = text; }, () => {}).then(() => cx.notify());
    }
    if (!this.notes) {
      this.notes = [];
      // Failed jobs first. More than a few would be a request for each of a hundred jobs.
      const ask = this.jobs.filter(M.isDone).sort((a, b) => Number(M.kindOf(b) === "bad") - Number(M.kindOf(a) === "bad")).slice(0, 12);
      const into = this.notes;
      for (const j of ask) this.gh.notes(j.id).then((list) => { for (const n of list) into.push({ ...n, job: j }); cx.notify(); }, () => {});
    }
    if (!this.files) {
      this.files = [];
      this.gh.artifacts(this.id).then((list) => { this.files = list; cx.notify(); }, () => {});
    }
  }

  select(at, cx) {
    this.at = at;
    if (this.words) this.find.set_value("");
    this.words = "";
    this.scroll.scroll_to_item(0);
    this.more(cx);
    cx.notify();
  }

  // Runs what changes something on GitHub, and then looks soon.
  doing(name, act, said, cx) {
    if (this.busy) return;
    this.busy = name; this.said = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const answer = await act();
        this.said = { text: typeof said === "function" ? said(answer) : said };
        if (name !== "download") this.soon = Date.now() + 25000;
        this.asked = 0;
      } catch (e) { this.said = { text: String(e.message || e), bad: true }; }
      this.busy = null;
      cx.notify();
    });
  }
  rerun(failed, cx) { this.doing("again", () => this.gh.again(this.id, failed), failed ? "The failed jobs run again." : "All jobs run again.", cx); }
  rerunJob(job, cx) { this.doing("again", () => this.gh.againJob(job.id), `${job.name} runs again.`, cx); }

  copyLog(job, cx) {
    const log = this.logs.get(job.id);
    if (!log?.steps) return;
    cx.write_to_clipboard([...log.steps.values()].flat().map((l) => l.text).join("\n"));
    this.said = { text: "The log is copied." };
    cx.notify();
  }

  agentsHere() {
    const tabs = spaces().find((s) => s.id === this.space)?.tabs ?? [], named = terminals();
    const here = agents().filter((a) => a.space === this.space)
      .map((a) => [a.address, nameOf(a, tabs.find((x) => x.id === a.tab), named.find((x) => x.address === a.address)?.labels?.["pane-name"]), a.program]);
    return [...here, ...this.known.map((a) => [`new:${a.key}`, `Start ${a.name}`, a])];
  }
  fix(who, job, cx) {
    this.choosing = null;
    const message = M.fixMessage({ run: this.run, job, repo: this.repo.replace(/^github\.com\//, ""), url: this.run.html_url ?? this.url });
    const fresh = who.startsWith("new:") && this.known.find((a) => `new:${a.key}` === who);
    if (fresh) {
      const folder = props()?.failure?.root;
      command("tab.new", { space: this.space, ...(folder ? { folder } : {}), argv: fresh.run, task: message });
      this.said = { text: `Started ${fresh.name} in a new tab.` };
      return cx.notify();
    }
    const name = this.agentsHere().find(([id]) => id === who)?.[1] ?? "the agent";
    this.doing("agent", async () => {
      const r = await hc(["send", who, message]);
      if (r.code !== 0) throw new Error(r.stderr?.trim() || "The agent could not be reached.");
    }, `Sent to ${name}.`, cx);
    this.soon = null;
  }
  fixButton(t, id, job) {
    const open = this.choosing === id, list = this.agentsHere();
    const icon = (p) => (p.tint ? svg(p.icon).text_color(t.foreground) : image(p.icon)).size(14).flex_none();
    const rows = list.map(([who, name, p]) => [who, h_flex().min_w(0).gap(8).items_center().when(Boolean(p?.icon), (el) => el.child(icon(p)))
      .child(div().min_w(0).truncate().text_color(t.foreground).child(name))]);
    return Popover.new(id).open(open).anchor("top_right").on_open_change((o, cx) => { this.choosing = o ? id : null; cx.notify(); })
      .trigger(C.dropdown(t, `${id}-button`, "Fix with agent", null, { open, off: !list.length || Boolean(this.busy) }).h(28).px(10))
      .when(open, (el) => el.content(C.choices(t, `${id}-list`, rows, null, (who, cx) => this.fix(who, job, cx)).w(280).max_h(320).overflow_y_scroll()));
  }

  menuOf(job) {
    const done = M.isDone(job), items = [{ label: "Open the log", act: (cx) => this.select(String(job.id), cx) }];
    if (done && M.isDone(this.run)) items.push({ label: "Re-run this job", act: (cx) => this.rerunJob(job, cx) });
    if (this.logs.get(job.id)?.steps) items.push({ label: "Copy log", act: (cx) => this.copyLog(job, cx) });
    if (/^https:/.test(job.html_url ?? "")) items.push({ label: "Open on GitHub", rule: true, act: (cx) => cx.open_url(job.html_url) });
    openMenu(items);
  }

  // ---- drawing

  head(t) {
    const run = this.run, kind = run ? M.kindOf(run) : "wait", n = M.countsOf(this.jobs), live = run && this.live();
    const pull = run?.pull_requests?.[0]?.number;
    const facts = run ? [run.actor?.login && `${run.event === "pull_request" ? "Pull request" : run.event === "push" ? "Pushed" : String(run.event).replaceAll("_", " ")} by ${run.actor.login}`,
      run.head_branch, run.head_sha?.slice(0, 7), pull && `PR #${pull}`, M.isDone(run) ? M.span(run.run_started_at, run.updated_at) : `${M.span(run.run_started_at)} so far`].filter(Boolean).join(" · ") : "Reading the run…";
    const o = { place: "window", off: Boolean(this.busy) };
    return h_flex().flex_none().px(16).py(12).gap(10).items_center().border_b(1).border_color(t.border)
      .child(mark(t, kind, 20))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(h_flex().gap(8).items_center().min_w(0)
          .child(div().min_w(0).truncate().text_size(14).font_semibold().child(this.title))
          .when(Boolean(run), (e) => e.child(div().flex_none().text_size(12).text_color(t.dim).child(`${run.name} #${run.run_number}`)).child(statePill(t, kind, M.wordOf(run))))
          .when(Boolean(live && !this.error), (e) => e.child(h_flex().flex_none().gap(5).items_center().text_size(11).font_medium().text_color(t.accent).child(div().size(6).rounded(3).bg(t.accent)).child("Live"))))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(facts)))
      .when(Boolean(run && n.bad), (e) => e.child(this.fixButton(t, "run-fix", this.job && M.kindOf(this.job) === "bad" ? this.job : this.jobs.find((j) => M.kindOf(j) === "bad"))))
      .when(Boolean(run && M.isDone(run) && !this.soon), (e) => e.child(n.bad
        ? C.button(t, "run-again-failed", "Re-run failed jobs", (cx) => this.rerun(true, cx), { ...o, kind: "primary", spin: this.busy === "again" })
        : C.button(t, "run-again", "Re-run all jobs", (cx) => this.rerun(false, cx), { ...o, spin: this.busy === "again" })))
      .when(Boolean(run && !M.isDone(run)), (e) => e.child(C.button(t, "run-cancel", this.sure ? "Cancel it?" : "Cancel run", (cx) => {
        if (!this.sure) { this.sure = true; cx.timer.after(4000, (cx) => { this.sure = false; cx.notify(); }); return; }
        this.sure = false;
        this.doing("cancel", () => this.gh.cancel(this.id), "GitHub is stopping the run.", cx);
      }, { ...o, kind: this.sure ? "red" : undefined, spin: this.busy === "cancel" })))
      .child(C.button(t, "run-web", "Open on GitHub", (cx) => cx.open_url(this.job?.html_url ?? run?.html_url ?? this.url), { place: "window" }))
      .child(C.icon(t, "run-close", C.chrome("x"), "Close (Esc)", () => closeOverlay(this.overlay), { place: "close" }));
  }

  left(t) {
    const row = (id, on, inner, click, menu) => h_flex().id(id).h(33).flex_none().px(9).gap(9).items_center().rounded(8).border_1().border_color(on ? t.input : "#00000000").text_size(12.5)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().when(on, (e) => e.bg(t.selected)).hover((s) => s.bg(on ? t.selected : t.hover))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => click(cx)).when(Boolean(menu), (e) => e.on_mouse_down("right", menu)).children(inner);
    return v_flex().w(LEFT).flex_none().min_h(0).p(8).gap(2).border_r(1).border_color(t.border).bg(t.background)
      .child(row("run-summary", this.at === "summary", [div().child("Summary")], (cx) => this.select("summary", cx)))
      .child(h_flex().px(10).pt(9).pb(3).text_size(11.5).text_color(t.dim).child(div().flex_1().font_medium().child("Jobs")).child(String(this.jobs.length)))
      .child(v_flex().id("run-jobs").flex_1().min_h(0).gap(2).overflow_y_scrollbar().children(this.jobs.map((j) => {
        const on = this.at === String(j.id);
        return row(`run-job-${j.id}`, on, [mark(t, M.kindOf(j), 15), div().flex_1().min_w(0).truncate().tooltip(j.name).child(j.name), div().flex_none().text_size(11.5).text_color(t.dim).child(M.tookOf(j))],
          (cx) => this.select(String(j.id), cx), () => this.menuOf(j));
      })))
      .when(Boolean(this.run?.path), (e) => e.child(div().flex_none().px(10).py(4).truncate().text_size(11).text_color(t.dim).font_family(this.mono()).child(this.run.path.split("@")[0])));
  }

  mono() { return settings().font_family ?? "JetBrains Mono"; }

  // The steps and the lines of the open ones, as one list: only what is on screen is drawn.
  rows(job, wide) {
    const log = this.logs.get(job.id), out = [], words = this.words.trim(), opened = this.open.get(job.id) ?? {};
    for (const s of job.steps ?? []) {
      const kind = M.kindOf(s), all = log?.steps?.get(s.number) ?? [], lines = words ? M.found(all, words) : all;
      if (words && !lines.length) continue;
      const open = words ? true : opened[s.number] ?? (kind === "bad" || kind === "run");
      out.push({ key: `s:${s.number}`, h: STEP, step: s, kind, open });
      if (!open) continue;
      const say = (text) => out.push({ key: `n:${s.number}`, h: NOTE, note: text });
      if (lines.length) M.wrapped(lines, wide).forEach((l, i) => out.push({ key: `l:${s.number}:${i}`, h: LINE, line: l }));
      else if (!M.isDone(job)) say(kind === "wait" ? "This step has not started yet." : "GitHub shares the text of a job when the job is done. It opens here by itself.");
      else if (log?.loading) say("Reading the log…");
      else if (log?.error) say(log.error);
      else say(kind === "skip" ? "This step was skipped." : log?.cut ? "This part of the log is only on GitHub." : "This step printed nothing.");
    }
    return out;
  }

  steps(t, job) {
    const zoom = Number(settings()?.zoom) || 1, room = (this.size?.width ?? 900) / zoom - LEFT - 100, mono = this.mono();
    const rows = this.rows(job, Math.floor(room / 7.1)), log = this.logs.get(job.id), kind = M.kindOf(job);
    // Opens at the step that failed, once its text is here.
    if (log?.steps && !log.shown) {
      log.shown = true;
      const at = rows.findIndex((r) => r.kind === "bad"), bad = rows.findIndex((r) => r.line?.kind === "error");
      if (at >= 0) this.scroll.scroll_to_item(bad > at ? Math.min(rows.length - 1, bad + 8) : at);
    }
    const place = (job.labels ?? []).join(", ");
    const sub = [kind === "run" ? `Running for ${M.tookOf(job)}` : kind === "wait" ? "Waiting for a machine or for another job" : kind === "skip" ? M.wordOf(job) : `${M.wordOf(job)} ${M.agoOf(job.completed_at)} · took ${M.tookOf(job)}`,
      kind === "run" && M.stepNow(job) && `step ${M.stepNow(job).number} of ${job.steps.length}`, place].filter(Boolean).join(" · ");
    const ink = { error: t.ansi1, warning: t.ansi3, head: t.foreground, quiet: t.dim };
    return v_flex().flex_1().min_w(0).min_h(0).px(16).pt(12).pb(12).gap(8)
      .child(h_flex().flex_none().gap(8).items_center()
        .child(v_flex().flex_1().min_w(0).gap(3).child(div().truncate().text_size(13.5).font_semibold().child(job.name)).child(div().truncate().text_size(11.5).text_color(t.muted).child(sub)))
        .when(Boolean(log?.steps), (e) => e.child(C.field(t, this.find, { place: "panel" }).w(190).flex_none().h(28)).child(C.button(t, "run-copy", "Copy log", (cx) => this.copyLog(job, cx), { place: "window" }))))
      .when(Boolean(log?.cut), (e) => e.child(div().flex_none().text_size(11.5).text_color(t.dim).child("This log is very long: only its last part is here.")))
      .child(!rows.length ? C.message(t, this.words ? "Nothing in this log matches." : kind === "wait" ? "Its steps show here when it starts." : "This job has no steps.")
        : v_flex().flex_1().min_h(0).relative()
          .child(v_virtual_list("run-steps", rows.length, rows.map((r) => r.h), (i) => rows[i].key, (range) => rows.slice(range.start, range.end).map((r) => {
            if (r.step) return h_flex().w_full().h(STEP).pl(10).pr(16).gap(9).items_center().rounded(8).text_size(12.5).cursor_pointer().when(r.open, (e) => e.bg(t.selected)).hover((s) => s.bg(t.hover))
              .child(C.chevron(t, r.open)).child(mark(t, r.kind, 15))
              .child(div().flex_1().min_w(0).truncate().text_color(r.kind === "wait" || r.kind === "skip" ? t.muted : t.foreground).child(r.step.name))
              .child(div().flex_none().text_size(11.5).text_color(t.dim).child(M.tookOf(r.step)));
            if (r.note) return h_flex().w_full().h(NOTE).pl(44).items_center().text_size(12).text_color(t.muted).child(div().min_w(0).truncate().child(r.note));
            const l = r.line;
            return h_flex().w_full().h(LINE).pr(8).gap(14).items_center().text_size(11.5).font_family(mono).when(l.kind === "error", (e) => e.bg(`${t.ansi1.slice(0, 7)}1c`))
              .child(div().w(44).flex_none().flex().justify_end().text_color(t.dim).opacity(0.7).child(l.n ? String(l.n) : ""))
              .child(div().flex_1().min_w(0).truncate().text_color(ink[l.kind] ?? t.foreground).when(l.kind === "head", (e) => e.font_semibold()).child(l.text || " "));
          })).track_scroll(this.scroll).size_full().on_item_click((key, cx) => {
            const step = /^s:(\d+)$/.exec(key)?.[1];
            if (!step || this.words) return;
            const now = rows.find((r) => r.key === key)?.open;
            this.open.set(job.id, { ...this.open.get(job.id), [step]: !now });
            cx.notify();
          }))
          .child(Scrollbar.vertical("run-steps").viewport_from_layout().absolute().inset_0()));
  }

  summary(t) {
    const run = this.run, kind = M.kindOf(run), files = this.files ?? [];
    const fact = (name, value, color, grow = 1) => v_flex().flex_grow(grow).flex_basis(0).min_w(0).gap(4).child(div().text_size(11.5).text_color(t.dim).child(name)).child(div().truncate().text_size(13).font_semibold().text_color(color ?? t.foreground).child(value));
    const title = (text) => div().flex_none().pt(4).text_size(11.5).font_medium().text_color(t.dim).child(text);
    const card = () => v_flex().flex_none().rounded(10).border_1().border_color(t.border);
    const cols = this.yaml ? M.columns(this.jobs, this.yaml) : null;
    const box = (j) => h_flex().id(`run-box-${j.id}`).w(226).h(34).flex_none().px(10).gap(8).items_center().rounded(9).border_1().border_color(M.kindOf(j) === "bad" ? `${t.ansi1.slice(0, 7)}80` : t.border).bg(t.popover).text_size(12.5)
      .cursor_pointer().hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => this.select(String(j.id), cx))
      .child(mark(t, M.kindOf(j), 15)).child(div().flex_1().min_w(0).truncate().tooltip(j.name).child(j.name)).child(div().flex_none().text_size(11.5).text_color(t.dim).child(M.tookOf(j)));
    const el = v_flex().id("run-summary-body").flex_1().min_w(0).min_h(0).px(16).py(14).gap(10).overflow_y_scrollbar()
      .child(h_flex().flex_none().pb(4).gap(12).child(fact("Status", M.wordOf(run), kind === "bad" ? t.ansi1 : undefined)).child(fact("Started", M.agoOf(run.run_started_at)))
        .child(fact("Total time", M.span(run.run_started_at, M.isDone(run) ? run.updated_at : null))).child(fact("Attempt", String(run.run_attempt ?? 1))).child(fact("Jobs", M.countWords(M.countsOf(this.jobs)) || "None", undefined, 1.7)));
    if (cols) el.child(card().id("run-order").p(16).bg(t.background).overflow_x_scroll().child(h_flex().items_center().children(cols.flatMap((col, i) => [
      ...(i ? [div().w(44).h(2).flex_none().bg(t.input)] : []), v_flex().flex_none().gap(8).children(col.map(box))]))));
    const notes = [...(this.notes ?? [])].sort((a, b) => Number(b.annotation_level === "failure") - Number(a.annotation_level === "failure"));
    if (notes.length) el.child(title("Errors and warnings")).child(card().children(notes.map((n, i) => h_flex().px(12).py(9).gap(10).items_center().when(i > 0, (e) => e.border_t(1).border_color(t.border))
      .child(n.annotation_level === "failure" ? mark(t, "bad", 15) : div().size(8).mx(3).flex_none().rounded(4).bg(n.annotation_level === "warning" ? t.ansi3 : t.dim))
      .child(v_flex().flex_1().min_w(0).gap(2).child(div().whitespace_normal().text_size(12.5).child(String(n.message ?? "").slice(0, 600)))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child([n.path && n.path !== ".github" ? `${n.path}:${n.start_line}` : null, n.job.name].filter(Boolean).join(" · "))))
      .child(C.link(t, `run-note-${i}`, "Show in log", (cx) => this.select(String(n.job.id), cx)).text_size(12)))));
    if (files.length) el.child(title("Artifacts")).child(card().children(files.map((f, i) => h_flex().pl(12).pr(8).py(7).gap(10).items_center().when(i > 0, (e) => e.border_t(1).border_color(t.border))
      .child(div().min_w(0).truncate().text_size(12.5).font_medium().child(f.name))
      .child(div().flex_1().text_size(11.5).text_color(t.dim).child(`${f.size_in_bytes >= 1e6 ? `${(f.size_in_bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size_in_bytes / 1e3))} kB`}${f.expired ? " · no longer kept by GitHub" : ""}`))
      .when(!f.expired, (e) => e.child(C.button(t, `run-file-${f.id}`, "Download", (cx) => this.doing("download", () => this.gh.download(this.id, f.name), (where) => `Saved in ${where}`, cx), { place: "window", off: Boolean(this.busy) }))))));
    if (M.isDone(run) && !notes.length && !files.length && !cols) el.child(C.message(t, `${M.countWords(M.countsOf(this.jobs))}. There are no errors, warnings or files.`));
    return el;
  }

  render() {
    const t = theme(), job = this.job;
    return v_flex().id("run-window").size_full().min_h(0).bg(t.popover).text_size(12.5).text_color(t.foreground)
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .track_focus(this.handle).on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        if (this.words) { this.find.set_value(""); this.words = ""; this.handle.focus(); cx.notify(); } else closeOverlay(this.overlay);
      })
      .child(this.head(t))
      .when(Boolean(this.error || this.said), (e) => e.child(h_flex().flex_none().px(16).py(7).gap(10).items_center().text_size(12).border_b(1).border_color(t.border)
        .text_color(this.error || this.said.bad ? t.ansi1 : t.ansi2)
        .child(div().flex_1().min_w(0).truncate().child(this.error ? `GitHub did not answer${this.readAt ? `, this is from ${M.agoOf(new Date(this.readAt).toISOString())}` : ""}. ${this.error}` : this.said.text))
        .when(Boolean(this.error), (x) => x.child(C.link(t, "run-retry", "Try again", (cx) => { this.error = null; this.read(cx); })))
        .when(!this.error, (x) => x.child(C.icon(t, "run-said-x", C.chrome("x"), "Dismiss", () => { this.said = null; }, { place: "row" })))))
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .child(this.left(t))
        .child(!this.run ? v_flex().flex_1().p(14).child(C.message(t, this.error ? "" : "Reading the run…")) : job ? this.steps(t, job) : this.summary(t)));
  }
}
