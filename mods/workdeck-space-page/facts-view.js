// The row of facts on a space's page: its branch, how its last GitHub Actions run went, its last tag and its Playwright.
// A part that there is nothing to say about isn't drawn. The branch opens a menu to switch it (BranchMenu, a popup of this same mod).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, theme, panes, props, settings, openOverlay, closeOverlay, nextCommand, keys, window as app } from "herdr";
import * as F from "./facts.js";

const CHROME = (name) => `mods/workspace-chrome/${name}.svg`;
const GIT_EVERY = 4000, RUNS_EVERY = 60000, RUNS_LIVE = 8000, NO_RUNS_EVERY = 300000, MOST = 80;
const RUNS = "databaseId,headSha,status,conclusion,workflowName,displayTitle,url,startedAt,updatedAt";
// The menu is another copy of this mod, and shares this: it goes up when a branch was switched.
let switched = 0;

const COLOR = { bad: "ansi1", ok: "ansi2", run: "ansi3", wait: "dim", skip: "dim" };
// A state as a small round mark, as in the Git panel (git-panel/run-window.js).
function mark(t, kind, size = 20) {
  const color = t[COLOR[kind]], el = div().size(size).flex_none().rounded(size / 2).flex().items_center().justify_center().text_color(color);
  if (kind === "run") return el.child(svg(CHROME("spinner")).size(size - 2).spin(1100));
  if (kind === "wait") return el.border(1.5).border_color(color).child(div().size(4).rounded(2).bg(color));
  el.bg(`${color.slice(0, 7)}2e`);
  return kind === "skip" ? el.child(div().w(size * 0.4).h(1.5).bg(color)) : el.child(svg(CHROME(kind === "ok" ? "check" : "x")).size(Math.round(size * 0.6)));
}

export class Facts {
  constructor() { this.known = new Map(); } // by folder: what was read last shows at once when the space comes back
  key(m) { return JSON.stringify([m.machine, m.root, m.folder]); }
  tick(m, cx) {
    const now = Date.now(), key = this.key(m), f = this.known.get(key) ?? { gitAt: 0, runsAt: 0, seen: switched };
    this.known.set(key, f);
    if (f.seen !== switched) Object.assign(f, { seen: switched, gitAt: 0, runsAt: 0 });
    if (!f.gitBusy && (!f.gitAt || (now - f.gitAt > GIT_EVERY && app()?.active !== false))) this.git(m, f, cx);
    const live = ["run", "wait"].includes(f.run?.kind), every = live ? RUNS_LIVE : f.run ? RUNS_EVERY : NO_RUNS_EVERY;
    if (f.git?.branch && f.git.url && !f.runsBusy && (!f.runsAt || (now - f.runsAt > every && app()?.active !== false))) this.runs(m, f, cx);
    if (live && now - (this.drawn ?? 0) > 1000) { this.drawn = now; cx.notify(); }
  }
  git(m, f, cx) {
    f.gitBusy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", F.GIT, "facts", m.root ?? "", m.folder ?? ""], { on: m.machine, timeout: 10000 });
        const git = r.code === 0 ? F.parseGit(r.stdout) : r.code === 3 ? null : f.git;
        if (git?.branch !== f.git?.branch || git?.oid !== f.git?.oid) f.runsAt = 0;
        if (git?.branch !== f.git?.branch) f.run = null;
        if (JSON.stringify(git) !== JSON.stringify(f.git)) { if (f.git !== undefined) this.changed?.(); f.git = git; cx.notify(); }
      } catch { /* it stays as it was */ }
      f.gitBusy = false; f.gitAt = Date.now();
    });
  }
  runs(m, f, cx) {
    f.runsBusy = true; f.runsAt = Date.now();
    const { branch, top } = f.git, gh = async (...args) => { const r = await exec("gh", args, { cwd: top, on: m.machine, timeout: 20000 }); if (r.code !== 0) throw new Error(r.stderr); return JSON.parse(r.stdout || "null"); };
    cx.spawn(async (cx) => {
      try {
        const run = F.lastRun(await gh("run", "list", "--branch", branch, "--limit", "20", "--json", RUNS)), id = run && `${run.databaseId} ${run.updatedAt}`;
        const jobs = !run ? null : f.run?.id === id && F.kindOf(run) !== "run" ? f.run.jobs : await gh("run", "view", String(run.databaseId), "--json", "jobs").then((r) => r.jobs, () => null);
        if (f.git?.branch === branch) f.run = run ? { id, run, jobs, kind: F.kindOf(run) } : null;
      } catch { /* no gh, not signed in, not on GitHub, or no network: what was known stays */ }
      f.runsBusy = false; cx.notify();
    });
  }
  // The window for a run, of the Git panel.
  open(m, f) {
    const { run } = f.run, repo = /^https:\/\/([^/]+\/[^/]+\/[^/]+)\/actions\/runs\//.exec(run.url)?.[1];
    if (repo) openOverlay({ mod: "git-panel", kind: "window", key: "git-panel.run", width: 0.82, height: 0.84, props: { failure: { forge: null, on: m.machine, root: f.git.top, repo, run: { id: run.databaseId, name: run.workflowName, title: run.displayTitle, url: run.url } } } });
  }
  part(t, id, lead, title, line, end, act, color) {
    return h_flex().id(id).flex_1().min_w(210).h(50).pl(12).pr(9).gap(10).items_center().rounded(10).border(1)
      .bg(color ? `${color.slice(0, 7)}14` : t.surface ?? t.raised).border_color(color ? `${color.slice(0, 7)}59` : t.border)
      .when(Boolean(act), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(act))
      .child(lead)
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(12.5).font_semibold().text_color(t.foreground).tooltip(title).child(title))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(line)))
      .children(end ? [end] : []);
  }
  // info: what workdeck-tests says of this space's Playwright, add: opens its window; width: the page's.
  row(t, m, { info = null, width = 800, add = null } = {}) {
    const f = this.known.get(this.key(m)), g = f?.git, now = Date.now(), git = Boolean(g && (g.branch || g.oid)), play = F.playwrightPart(info);
    const icon = (path) => h_flex().size(22).flex_none().items_center().justify_center().rounded(6).bg(t.foreground.slice(0, 7) + "12").child(svg(path).size(12).text_color(t.muted));
    const press = (label) => div().flex_none().px(9).h(24).flex().items_center().rounded(7).bg(t.foreground.slice(0, 7) + "0f").text_size(12).font_medium().text_color(t.foreground).child(label);
    const parts = [];
    if (git) {
      const web = F.webOf(g.url), run = f.run && F.runLines(f.run.run, f.run.jobs, now);
      parts.push(this.part(t, "fact-branch", icon(CHROME("git-branch")), g.branch ?? `No branch, at ${g.oid.slice(0, 7)}`, F.branchLine(g), svg(CHROME("chevron-down")).size(12).mr(3).text_color(t.dim),
        () => openOverlay({ mod: "workdeck-space-page", kind: "popup", ...F.under(this.edges, settings()?.zoom), height: 420, props: { branches: { top: g.top, on: m.machine, from: g.branch } } }))
        .on_mouse_down("left", (e) => { this.edges = e.bounds; })); // a click doesn't say where the button is
      if (run) parts.push(this.part(t, "fact-run", mark(t, run.kind), run.title, run.line, press("View run"), () => this.open(m, f), run.kind === "bad" ? t.ansi1 : null));
      if (g.tag) parts.push(this.part(t, "fact-tag", icon("mods/git-panel/tag.svg"), g.tag.name, F.tagLine(g.tag, now), null, web ? (_e, cx) => cx.open_url(`${web}/tree/${g.tag.name.split("/").map(encodeURIComponent).join("/")}`) : null));
    }
    const need = play ? F.wordsWidth(play) : 0;
    if (play) {
      const lead = play.warn ? div().size(20).flex_none().rounded(10).flex().items_center().justify_center().bg(`${t.ansi3.slice(0, 7)}2e`).text_size(12).font_bold().text_color(t.ansi3).child("!") : icon("mods/workdeck-space-page/play.svg");
      parts.push(this.part(t, "fact-playwright", lead, play.title, play.line, play.action ? press(play.action) : null, play.action ? () => add(play.kind) : null, play.warn ? t.ansi3 : null).min_w(Math.min(Math.max(210, need), Math.max(210, width))));
    }
    if (!parts.length) return null;
    const rows = F.factRows(parts.length, width, need);
    if (rows) return v_flex().id("space-facts").flex_none().gap(10).children(rows.map((r) => h_flex().flex_none().gap(10).children(r.map((i) => parts[i].min_w(0)))));
    return h_flex().id("space-facts").flex_none().flex_wrap().gap(10).children(parts);
  }
}

// The arrow keys, while the keyboard is in the field above the list.
let bound;
function bind(cx) {
  const signature = JSON.stringify(keys());
  if (bound === signature) return;
  cx.bind_keys([["up", "prev"], ["down", "next"]].map(([keystroke, to]) => ({ keystroke, action: `workdeck-space-page.branch-${to}`, context: "mod == workdeck-space-page > SpaceBranches > Input" })));
  bound = signature;
}

export class BranchMenu {
  constructor(view, cx) {
    Object.assign(this, props().branches, { overlay: props().overlay, at: 0, refs: null });
    this.input = InputState.new({ placeholder: "Find or create a branch" });
    this.input.on("change", (_e, cx) => { this.at = 0; this.error = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.pick(this.rows()[this.at], cx));
    bind(cx);
    this.input.focus();
    cx.spawn(async (cx) => {
      for (;;) {
        const step = { "branch-prev": -1, "branch-next": 1 }[await nextCommand()], n = this.rows().length;
        if (step && n) { this.at = (this.at + step + n) % n; cx.notify(); }
      }
    });
    cx.spawn(async (cx) => {
      try { const r = await this.git(F.REFS); if (r.code !== 0) throw new Error(r.stderr); this.refs = F.parseRefs(r.stdout); } catch (e) { this.refs = { local: [], remote: [] }; this.error = e.message; }
      cx.notify();
    });
  }
  git(args) { return exec("git", args, { cwd: this.top, on: this.on, timeout: 60000 }); }
  rows() {
    const word = this.input.value().trim(), { local, remote } = this.refs ?? { local: [], remote: [] }, all = [...F.found(local, word), ...F.found(remote, word)].slice(0, MOST);
    return this.refs && word && !/\s/.test(word) && !local.some((r) => r.name === word) ? [...all, { make: word, name: word }] : all;
  }
  pick(row, cx) {
    if (!row || this.busy) return;
    if (row.current) return closeOverlay(this.overlay);
    this.busy = row.name; this.error = null; cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await this.git(F.switchArgs(row));
        if (r.code !== 0) throw new Error(r.stderr.trim().replace(/^(error|fatal): /, "") || "The branch could not be switched");
        switched++; closeOverlay(this.overlay);
      } catch (e) { this.error = e.message; }
      this.busy = null; cx.notify();
    });
  }
  render() {
    const t = theme(), rows = this.rows(), busy = F.busyIn(this.top, panes().filter((p) => (p.machine ?? null) === (this.on ?? null))), title = (s) => div().flex_none().px(11).pt(8).pb(3).text_size(11).font_medium().text_color(t.dim).child(s);
    const one = (r, i) => h_flex().id(`branch-${i}`).flex_none().min_h(42).px(11).py(5).gap(10).items_center().rounded(8).cursor_pointer().when(i === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.pick(r, cx))
      .child(div().w(12).flex_none().children(this.busy === r.name ? [svg(CHROME("spinner")).size(12).text_color(t.muted).spin(1100)] : r.current ? [svg(CHROME("check")).size(12).text_color(t.accent)] : r.make ? [svg(CHROME("plus")).size(12).text_color(t.accent)] : []))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_size(12.5).font_medium().text_color(r.make ? t.accent : t.foreground).child(r.make ? `New branch "${r.make}"` : r.name))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(r.make ? `From ${this.from ?? "here"}` : [r.author, F.agoOf(r.date, Date.now())].filter(Boolean).join(" · "))))
      .when(Boolean(r.track), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(F.trackLine(r.track))));
    const list = v_flex().id("branch-list").flex_1().min_h(0).overflow_y_scrollbar();
    rows.forEach((r, i) => {
      if (!r.make && (i === 0 || r.remote !== rows[i - 1].remote)) list.child(title(r.remote ? "On the remote" : "Local"));
      list.child(one(r, i));
    });
    if (!rows.length) list.child(div().p(11).text_size(12).text_color(t.muted).child(this.refs ? "No such branch" : "Reading the branches…"));
    const note = (color, text) => h_flex().flex_none().px(11).py(7).gap(9).items_center().rounded(8).bg(`${color.slice(0, 7)}1f`).child(div().size(7).flex_none().rounded(4).bg(color)).child(div().flex_1().min_w(0).whitespace_normal().text_size(11.5).text_color(t.foreground).child(text));
    return v_flex().id("branch-menu").size_full().min_h(0).p(10).gap(4).bg(t.popover).text_color(t.foreground)
      .key_context("SpaceBranches").on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); closeOverlay(this.overlay); } })
      .child(h_flex().flex_none().h(34).px(11).items_center().rounded(8).border(1).border_color(t.input ?? t.border).bg(t.background).child(Input.new(this.input).text_size(12.5).flex_1()))
      .when(busy > 0, (el) => el.child(note(t.ansi3, `${busy === 1 ? "An agent is" : `${busy} agents are`} working in this folder. Switching changes ${busy === 1 ? "its" : "their"} files.`)))
      .when(Boolean(this.error), (el) => el.child(note(t.ansi1, String(this.error).slice(0, 400))))
      .child(list)
      .child(div().flex_none().px(11).pt(6).text_size(11).text_color(t.dim).child("Type a new name to make a branch"));
  }
}
