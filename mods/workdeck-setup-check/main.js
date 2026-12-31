// Setup check: which programs Workdeck needs, which are ready, and what to do about the rest. Nothing is installed
// without a click on a command that is shown. One mod, four looks by its props:
//   none        the page, in a tab.  As an overlay (mod.open, the sidebar) it opens that tab, or goes to it.
//   {start}     the quiet look after a start, asked by the sidebar (my-chrome); it becomes the banner when needed
//   {install}   the dialog before a command;  {run}  runs one in a terminal tab and says how it went
//   {go}        the same, asked by a panel;  {need}  a panel lacks its program: looks at once, so the panel can show the command
import { View, div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { appHome, checking, closeOverlay, exec, home, layout, nextCommand, notify, openOverlay, panes, pickFiles, props, readTextFile, run, setShared, shared, spaces, terminals, theme, updates, window } from "herdr";
import * as C from "./checks.js";
import * as S from "./scan.js";
import * as L from "./look.js";

const ME = "workdeck-setup-check", OPEN = "setup-check.open"; // {id, at}: a row to show opened
const find = (node, id) => (node?.id === id ? node : (node?.children ?? []).reduce((hit, x) => hit ?? find(x, id), null));
// Beside the sidebar, under the top bar.
const corner = () => { const bar = find(layout(), "sidebar"); return { x: (bar?.hidden ? 0 : Math.max(bar?.min ?? 0, bar?.size?.px ?? 0)) + 20, y: 54 }; };
// Never wider than the main area; with little room the buttons go under the words.
const NARROW = 520, room = () => (globalThis[Symbol.for("workdeck-topbar.width")] ?? 900) - 40;
const float = (props, most) => {
  const width = Math.max(280, Math.min(most, room())), height = width < NARROW ? 92 : 58;
  return openOverlay({ mod: ME, props, kind: "window", frame: "none", key: `setup-check-${props.run ?? "note"}`, width, height, at: corner() });
};
const BANNER = 660, RESULT = 560;

/** The page's tab: the one that is there, or a new one. */
function openPage(id = null) {
  if (id) setShared(OPEN, { id, at: Date.now() });
  const there = panes().find((p) => p.mod === ME), space = there && spaces().find((s) => s.tabs.some((x) => x.id === there.tab));
  if (!space) return run("tab.new", { mod: ME, name: "Setup check" });
  if (!space.active) run("space.select", { id: space.id });
  run("tab.select", { id: there.tab });
}
const onScreen = () => { const tab = spaces().find((s) => s.active)?.tabs.find((x) => x.active)?.id; return panes().some((x) => x.mod === ME && x.tab === tab); };
// The commands started here, by overlay: a reload of this file starts every copy over, and must not run one twice.
const started = globalThis[Symbol.for("workdeck-setup-check.runs")] ??= new Map();
const showPanel = (child) => { run("layout.select", { stack: "panel-body", child }); run("layout.show", { id: "panel" }); };
const newTab = (args) => () => run("tab.new", args);
// Where a part is used, for the button on a good result.
const GO = {
  kubectl: ["Open Kubernetes", newTab({ mod: "kube", name: "Kubernetes" })], gh: ["Open PRs", () => showPanel("prs")], helper: ["Open PRs", () => showPanel("prs")],
  psql: ["Open DB Explorer", newTab({ mod: "workdeck-db-explorer", name: "DB Explorer" })], docker: ["Open DB Explorer", newTab({ mod: "workdeck-db-explorer", name: "DB Explorer" })], python: ["Open DB Explorer", newTab({ mod: "workdeck-db-explorer", name: "DB Explorer" })],
  k6: ["Open Tests", () => run("workdeck-topbar.tests")],
  figcraft: ["Open FigCraft", () => run("workdeck-topbar.designs")], claude: ["Start it", newTab({ argv: ["claude"] })], kilo: ["Start it", newTab({ argv: ["kilo"] })], opencode: ["Start it", newTab({ argv: ["opencode"] })],
};
const install = (id, more = {}) => openOverlay({ mod: ME, props: { install: id, ...more }, kind: "dialog", frame: "none", width: 460 });
const start = (id, command) => float({ run: id, command }, RESULT);

export default class SetupCheck extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.p = p; this.open = {}; this.copied = null; this.going = new Set(); this.scroll = ScrollHandle.new();
    if (checking()) return;
    if (p.start) return void cx.spawn((cx) => this.first(cx));
    if (p.need) return void cx.spawn(async () => { S.want(p.need); await S.scan({ ids: [p.need] }); closeOverlay(p.overlay); });
    if (p.run) return void cx.spawn((cx) => this.go(cx, p.run, p.command));
    if (p.install) return void cx.spawn(async (cx) => { if (S.row(p.install).state === "wait") await S.scan({ ids: [p.install] }); cx.notify(); });
    if (p.go) { start(p.go, p.command); closeOverlay(p.overlay); return; }
    if (p.overlay && !p.result && !p.banner) { openPage(p.id); closeOverlay(p.overlay); return; }
    // The page is open: the banner has done its work.
    if (p.banner) cx.timer.every(1000, () => { if (onScreen()) closeOverlay(p.overlay); });
    if (p.result || p.banner) return;
    // Without a name the bars show the folder's name.
    for (const x of panes()) if (x.mod === ME && !x.name) run("pane.rename", { pane: x.pane, name: "Setup check" });
    this.takeOpen();
    this.check(cx);
    cx.timer.every(60000, (cx) => { if (window()?.visible) cx.notify(); }); // "2 minutes ago"
    cx.spawn(async (cx) => { for (;;) { this.command(String(await nextCommand()), cx); cx.notify(); } });
  }
  // From a key or the shell: workdeck-setup-check.check, .report, .open:<part>, .install:<part>, .to:<part>, .parts, .part:<module> (turns it on or off)
  command(text, cx) {
    const [what, id] = text.split(":"), known = Boolean(C.part(id));
    if (what === "check") this.check(cx);
    else if (what === "report") this.copyReport(cx);
    else if (what === "part" && C.MODULES.some((m) => m.id === id)) S.flip(id);
    else if (what === "parts") this.scroll.scroll_to_item(1 + C.GROUPS.length);
    else if (what === "open" && known) this.open = { [id]: !this.open[id] };
    else if (what === "install" && known) install(id);
    if (known) this.scroll.scroll_to_item(this.indexOf(id));
  }
  check(cx, ids = null) { cx.spawn(async (cx) => { const work = S.scan({ ids, going: this.going, tell: () => cx.notify() }); cx.notify(); await work; cx.notify(); }); }

  // ---- after a start ----
  async first(cx) {
    await S.scan({ mode: "quick" });
    const list = C.troubles(S.rows()), m = S.memory(), banner = C.bannerFor(list, { first: !m.shown, seen: m.seen });
    // Once: remembered when it is shown, so it doesn't come back at the next start.
    S.remember({ shown: true, seen: C.stillSeen(list) });
    if (banner && !onScreen()) float({ banner }, BANNER);
    closeOverlay(this.p.overlay);
  }

  // ---- a command in a terminal tab, and what came of it ----
  async go(cx, id, command) {
    const again = started.get(this.p.overlay), mine = again ?? { file: `${appHome()}/data/${ME}/run-${id}-${Date.now().toString(36)}`, code: null, ended: false, before: new Set(terminals().map((x) => x.address)), terminal: null };
    if (!again) {
      started.set(this.p.overlay, mine);
      S.want(id);
      run("tab.new", { name: C.part(id).name, argv: ["/bin/sh", `${S.HERE()}/run.sh`, mine.file, command] });
    }
    // The file says it ended. A closed tab ends the wait too. Nothing else is asked meanwhile.
    for (let i = 0; !mine.ended && i < 2400; i++) {
      await cx.sleep(1500);
      const text = await readTextFile(mine.file).catch(() => null);
      if (text !== null) { Object.assign(mine, { code: Number(text), ended: true }); exec("/bin/rm", ["-f", mine.file]).catch(() => {}); break; }
      const here = terminals().filter((x) => x.state === "live").map((x) => x.address);
      mine.terminal ??= here.find((x) => !mine.before.has(x)) ?? null;
      if (mine.terminal ? !here.includes(mine.terminal) : i > 6) mine.ended = true;
    }
    await S.scan({ ids: [id] });
    this.result(cx, id, mine.code);
  }
  result(cx, id, code) {
    this.p = { ...this.p, run: null, result: { id, ...C.resultOf(id, S.row(id), { code, mac: S.where().mac }) } };
    cx.notify();
    // Good news goes by itself; the rest stays until it is closed.
    if (this.p.result.ok) cx.timer.after(12000, () => closeOverlay(this.p.overlay));
  }
  // The program is somewhere Herdr doesn't look: a link to it, by a command that is shown first.
  choose(cx, id) {
    cx.spawn(async () => {
      const file = (await pickFiles({ prompt: "Use this file" }).catch(() => null))?.[0], links = S.where().links;
      if (!file) return;
      const name = { python: "python3" }[id] ?? id;
      if (file.split("/").pop() !== name) return notify({ title: `That file isn't called ${name}`, body: `Choose the program itself. Its file is named ${name}.`, level: "warning" });
      if (!links) return notify({ title: "Herdr can't be pointed there", body: `Add its folder to PATH in your shell's profile, then restart Herdr.`, level: "warning", timeout: 15000 });
      closeOverlay(this.p.overlay);
      const at = C.tilde(`${links}/${name}`, home());
      install(id, { fix: { command: `ln -s ${C.tilde(file, home())} ${at}`, from: "the file you chose", changes: "adds a link where Herdr looks", undo: `rm ${at}` } });
    });
  }

  copy(cx, id, text) { cx.write_to_clipboard(text); this.copied = id; cx.notify(); cx.timer.after(1800, (cx) => { if (this.copied === id) { this.copied = null; cx.notify(); } }); }
  copyReport(cx) {
    const d = new Date(), two = (n) => String(n).padStart(2, "0"), user = home().split("/").pop();
    const when = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
    this.copy(cx, "report", C.report(S.rows(), { when, platform: { macos: "macOS", linux: "Linux", windows: "Windows" }[window()?.platform] ?? null, version: updates().app.version, home: home(), user }));
  }
  // A row someone asked for from another panel.
  takeOpen() {
    const ask = shared(OPEN);
    if (!ask || ask.at <= (this.asked ?? Date.now() - 5000)) return;
    this.asked = ask.at; this.open = { [ask.id]: true };
    this.scroll.scroll_to_item(this.indexOf(ask.id));
  }
  indexOf(id) { return 1 + C.GROUPS.findIndex((g) => g.id === C.part(id)?.group); }

  render(cx) {
    const t = theme(), p = this.p ?? {};
    if (p.start || p.need || p.run) return div().size(0); // at work, nothing to see
    if (p.banner) return this.banner(t, p);
    if (p.result) return this.outcome(t, p);
    if (p.install) return this.dialog(t, p);
    if (p.overlay) return div().size(0);
    return this.page(t, cx);
  }

  banner(t, p) {
    const close = () => closeOverlay(p.overlay);
    return L.strip(t, room() < NARROW, "step", p.banner.title, p.banner.body, L.button(t, "setup-later", "Not now", close, { quiet: true }), L.button(t, "setup-open", "Open setup check", () => { openPage(); close(); }, { main: true }));
  }
  outcome(t, p) {
    const r = p.result, close = () => closeOverlay(p.overlay), go = GO[r.id];
    return L.strip(t, room() < NARROW, r.ok ? "ready" : "missing", r.title, r.body,
      r.ok ? go && L.button(t, "setup-go", go[0], () => { go[1](); close(); }) : r.find ? L.button(t, "setup-choose", "Choose file", (cx) => this.choose(cx, r.id)) : L.button(t, "setup-see", "See the check", () => { openPage(r.id); close(); }), L.cross(t, "setup-close", close));
  }

  dialog(t, p) {
    const id = p.install, part = C.part(id), r = S.row(id), fix = p.fix ?? r.fix, env = S.where(), close = () => closeOverlay(p.overlay);
    const verb = p.fix ? "Link" : { docker: r.state === "step" ? "Start" : "Install", figcraft: "Download", draw: "Download", drawio: "Download" }[id] ?? (r.state === "old" ? "Update" : r.state === "step" ? "Fix" : "Install");
    const why = p.fix ? "Herdr looks in a few folders only. This puts a link to your file in one of them:"
      : r.state === "wait" ? "Looking at this computer…" : r.state === "ready" ? r.why
      : fix?.from === "Homebrew" ? `${part.need} Homebrew is on this Mac, so this will do it:` : fix ? r.why
      : r.page ? `${part.need} ${env.mac ? "Homebrew isn't on this Mac, so get it" : "Get it"} from its official page, then check again.` : r.why;
    return v_flex().w_full().p(16).gap(12).rounded(12).bg(t.popover).border_1().border_color(t.border).text_size(12).text_color(t.muted)
      .child(h_flex().items_center().justify_between().child(div().text_size(15).font_semibold().text_color(t.foreground).child(r.state === "ready" && !p.fix ? `${part.name} is ready` : `${verb} ${part.name}?`)).child(L.cross(t, "setup-x", close)))
      .child(div().whitespace_normal().child(why))
      .when(Boolean(fix), (e) => e.child(L.command(t, "setup-dialog", fix.command, this.copied === "dialog", (cx) => this.copy(cx, "dialog", fix.command))).child(L.facts(t, fix)))
      .child(h_flex().gap(8).items_center()
        .when(Boolean(fix && r.page && !p.fix), (e) => e.child(L.button(t, "setup-other", "Other ways to install", (cx) => cx.open_url(r.page), { quiet: true })))
        .child(div().flex_1())
        .child(L.button(t, "setup-no", "Not now", close))
        .child(fix ? L.button(t, "setup-run", "Run in a terminal tab", () => { close(); start(id, fix.command); }, { main: true })
          : r.page ? L.button(t, "setup-page", "Open the official page", (cx) => { cx.open_url(r.page); close(); openPage(id); }, { main: true }) : L.button(t, "setup-all", "See all checks", () => { close(); openPage(id); }, { main: true })));
  }

  // The title, the numbers and the buttons are in the top bar (mods/workdeck-topbar/check-bar.js).
  tell(cx, state) {
    const text = JSON.stringify(state);
    if (text === this.told) return;
    this.told = text;
    cx.timer.after(0, () => setShared("setup-check.top", state));
  }

  page(t, cx) {
    this.takeOpen();
    const list = S.rows().filter((r) => r.state !== "hidden"), n = C.countsOf(list), wide = (this.width ?? 900) >= 560, busy = this.going.size > 0, auto = S.memory().auto !== false;
    const when = busy ? "Checking…" : S.checkedAt() ? `Checked ${C.ago(S.checkedAt())}` : "";
    if (!checking()) this.tell(cx, { ready: n.ready, step: n.step, missing: n.missing, when, busy, copied: this.copied === "report" });
    // A layout with another top bar has no place for them: then they are at the foot.
    const barless = !JSON.stringify(layout() ?? null).includes('"workdeck-topbar"');
    const bar = (e) => e.flex_none().px(wide ? 20 : 12).items_center().gap(8);
    const tile = (id, state, count, label) => h_flex().id(id).h(52).px(13).gap(11).items_center().rounded(9).border_1().border_color(t.border).bg(L.soft(t.raised, "66")).when(wide, (e) => e.flex_1().min_w(0)).when(!wide, (e) => e.w(Math.floor(((this.width ?? 400) - 34) / 2)))
      .child(L.badge(t, state, 24)).child(v_flex().child(div().text_size(15).font_semibold().text_color(t.foreground).child(String(count))).child(div().text_size(11.5).text_color(t.muted).child(label)));
    return v_flex().id("setup-check").size_full().bg(t.background).text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => { if (Math.abs(size.width - (this.width ?? 0)) > 2) { this.width = size.width; cx.notify(); } })
      .child(v_flex().id("setup-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(wide ? 20 : 12).py(16).gap(16)
        .child(h_flex().w_full().max_w(940).mx_auto().gap(8).flex_wrap().flex_none().child(tile("setup-n-ready", "ready", n.ready, "Ready")).child(tile("setup-n-step", "step", n.step, "Need a step")).child(tile("setup-n-missing", "missing", n.missing, "Missing")).child(tile("setup-n-off", "off", n.off, "Not used")))
        .children(C.GROUPS.map((g) => this.group(t, g, list.filter((r) => C.part(r.id).group === g.id))))
        .child(this.parts(t)))
      .child(bar(h_flex()).h(38).border_t(1).border_color(t.border).text_size(12).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().child("Workdeck installs nothing without asking. Each step shows its command first."))
        .when(barless, (e) => e.child(L.button(t, "setup-report", this.copied === "report" ? "Copied" : "Copy report", (cx) => this.copyReport(cx), { small: true })).child(L.button(t, "setup-again", "Check again", (cx) => this.check(cx), { small: true, off: busy })))
        .child(div().flex_none().child("Check at every start")).child(L.toggle(t, "setup-auto", auto, () => S.remember({ auto: !auto }))));
  }
  /** What can be turned off. A whole row is its switch. */
  parts(t) {
    const off = S.modulesOff();
    return v_flex().id("setup-parts").w_full().max_w(940).mx_auto().flex_none().gap(7)
      .child(h_flex().px(1).items_center().justify_between().child(div().text_size(13).font_semibold().child("Parts of Workdeck")).child(div().text_size(11.5).text_color(t.dim).child("turn off what you don't use")))
      .child(v_flex().w_full().rounded(9).overflow_hidden().border_1().border_color(t.border).bg(L.soft(t.raised, "66")).children(C.MODULES.map((m, i) => {
        const on = !off.includes(m.id), act = (cx) => { S.flip(m.id); cx.notify(); };
        return h_flex().id(`setup-part-${m.id}`).min_h(44).px(12).py(5).gap(12).items_center().cursor_pointer().when(i > 0, (e) => e.border_t(1).border_color(t.border)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => act(cx))
          .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(13).font_medium().text_color(on ? t.foreground : t.muted).child(m.name)).child(div().truncate().text_size(11.5).text_color(t.muted).child(m.about)))
          .child(div().flex_none().text_size(12).text_color(t.dim).child(on ? "On" : "Off")).child(L.toggle(t, `setup-switch-${m.id}`, on, act, m.name));
      })))
      .child(div().px(1).text_size(11.5).text_color(t.dim).whitespace_normal().child("Off means it doesn't start. Tabs that are open stay until you close them, and nothing you saved is removed."));
  }
  group(t, g, list) {
    const ready = list.filter((r) => r.state === "ready").length, none = g.id === "agents" && list.every((r) => r.state === "missing");
    return v_flex().id(`setup-g-${g.id}`).w_full().max_w(940).mx_auto().flex_none().gap(7)
      .child(h_flex().px(1).items_center().justify_between().child(div().text_size(13).font_semibold().child(g.title)).child(div().text_size(11.5).text_color(none ? t.blocked : t.dim).child(none ? "none found, one is enough" : g.note ?? `${ready} of ${list.length} ready`)))
      .child(v_flex().w_full().rounded(9).overflow_hidden().border_1().border_color(t.border).bg(L.soft(t.raised, "66")).children(list.map((r, i) => this.row(t, r, i))));
  }
  row(t, r, i) {
    const id = r.id, part = C.part(id), open = Boolean(this.open[id]), busy = this.going.has(S.asked(id)), bad = C.needsYou(r), color = L.tone(t, r.state);
    const flip = (cx) => { this.open = open ? {} : { [id]: true }; cx.notify(); };
    // A missing program asks in a dialog first; a step is shown in the row itself.
    const act = (cx) => { if (open || r.state === "step" || r.state === "old" || (!r.fix && !r.page)) flip(cx); else install(id); };
    return v_flex().w_full().when(i > 0, (e) => e.border_t(1).border_color(t.border)).when(open, (e) => e.bg(bad ? L.soft(color, "12") : L.soft(t.raised, "99")))
      .child(h_flex().id(`setup-row-${id}`).min_h(44).px(12).py(5).gap(12).items_center().cursor_pointer().when(!open, (e) => e.hover((s) => s.bg(t.hover))).on_click((_e, cx) => flip(cx))
        .child(L.badge(t, busy && r.state !== "wait" ? "wait" : r.state))
        .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(13).font_medium().child(part.name)).child(div().truncate().text_size(11.5).text_color(t.muted).child(r.about ?? part.about)))
        .child(div().flex_none().text_size(12).text_color(bad ? color : r.state === "ready" ? t.muted : t.dim).child(r.label))
        .when(Boolean(open || r.action), (e) => e.child(L.button(t, `setup-act-${id}`, open ? "Close" : r.action, act, { main: !open && r.state === "step" && Boolean(r.fix) && !r.quiet }))))
      .when(open, (e) => e.child(v_flex().pl(44).pr(12).pb(12).gap(9)
        .child(div().whitespace_normal().text_size(12).text_color(t.muted).child(r.fix || !r.page || !bad && r.state !== "off" ? r.why : `${r.why} Get it from its official page, then check again.`))
        .when(Boolean(r.fix), (e) => e.child(L.command(t, `setup-${id}`, r.fix.command, this.copied === id, (cx) => this.copy(cx, id, r.fix.command))).child(div().whitespace_normal().text_size(11.5).text_color(t.dim).child(`From ${r.fix.from}: ${r.fix.changes}.${r.fix.undo ? ` Undo with: ${r.fix.undo}` : ""}`)))
        .child(h_flex().gap(8).items_center().flex_wrap()
          .when(Boolean(r.fix), (e) => e.child(L.button(t, `setup-run-${id}`, "Run in a terminal tab", () => start(id, r.fix.command), { main: true })))
          .when(Boolean(r.page && r.state !== "ready"), (e) => e.child(L.button(t, `setup-page-${id}`, "Official page", (cx) => { S.want(id); cx.open_url(r.page); }, { main: !r.fix })))
          .child(L.button(t, `setup-check-${id}`, busy ? "Checking…" : "Check again", (cx) => this.check(cx, [id]), { off: busy }))
          .when(bad && part.group !== "needed" && !(part.group === "agents" && r.state === "missing"), (e) => e.child(L.button(t, `setup-skip-${id}`, "I don't use this", (cx) => { S.skip(id); this.open = {}; cx.notify(); }, { quiet: true })))
          .child(div().flex_1()).child(div().text_size(11.5).text_color(t.dim).child(`How this is checked: ${part.how}`)))));
  }
}
