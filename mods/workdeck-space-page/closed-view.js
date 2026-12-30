// The history under a space's open tabs: the conversations of its agents and its closed terminals, and what one of them says. The top bar shows the title and the buttons
// while one is read (shared "space.page".read), and asks for them with workdeck-space-page.<command>.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, v_virtual_list, VirtualListScrollHandle, ScrollHandle, TextView } from "gpui-base";
import { run, panes, theme, shared, setShared, notify, exec, appHome, openOverlay, home } from "herdr";
import * as C from "./closed.js";

const HIDDEN = "space.history.hidden", FEW = 8, STEP = 20, BLOCKS = 80, AGAIN = 15000, ROW = 17, MOST = 5000;
const tilde = (p) => (p === home() ? "~" : p?.startsWith(`${home()}/`) ? `~${p.slice(home().length)}` : p ?? "");
export const readKey = () => shared("space.page")?.read?.key ?? null;

export class Closed {
  constructor(view) {
    Object.assign(this, { view, core: [], talks: [], failed: [], ready: false, space: null, kind: "all", count: FEW, over: null, undo: null, lines: null, hits: [], hit: 0, due: 0, typing: false });
    this.search = this.field("Search history", (cx) => cx.notify());
    this.find = this.field("Find in this text", (cx) => { this.seek(); cx.notify(); }, (cx) => { this.step(1); cx.notify(); });
    this.scroll = VirtualListScrollHandle.new(); this.page = ScrollHandle.new(); this.unfolded = new Set();
  }
  // Setting a field scrolls the page to it, also when it is empty already.
  clear(f) { if (f.value()) f.set_value(""); }
  field(placeholder, change, submit) {
    const f = InputState.new({ placeholder });
    f.on("change", (_e, cx) => change(cx)); if (submit) f.on("submit", (_e, cx) => submit(cx));
    f.on("focus", () => { this.typing = f; }); f.on("blur", () => { if (this.typing === f) this.typing = false; });
    return f;
  }
  rows(m) {
    if (!m || m.machine) return [];
    const mine = this.space === m.id, where = Object.fromEntries(panes().filter((p) => p.terminal).map((p) => [p.terminal, p.pane]));
    const sessions = Object.fromEntries(Object.entries(shared("space.sessions") ?? {}).filter(([t]) => where[t]).map(([t, s]) => [s.id, where[t]]));
    return C.history(C.merge((shared("space.closed") ?? {})[m.id], mine ? this.core : [], { open: Object.keys(where) }), mine ? this.talks : [], { hidden: shared(HIDDEN) ?? [], sessions });
  }
  // Asked when the page opens and when a tab opens or closes, and once more a moment later: a tab that just closed needs one.
  tick(m, cx) {
    if (!m || m.machine) return;
    if (this.space !== m.id) { Object.assign(this, { space: m.id, core: [], talks: [], failed: [], ready: false, kind: "all", count: FEW, undo: null }); this.clear(this.search); }
    const kept = (shared("space.closed") ?? {})[m.id] ?? [], key = `${m.id} ${m.open.join(" ")} ${kept.length} ${kept[0]?.terminal}`, now = Date.now();
    if (key !== this.key) { this.key = key; this.due = now; this.again = now + 1500; }
    if (this.again && now > this.again) { this.again = 0; this.due = now; }
    if (this.due && !this.busy) { this.due = 0; this.load(m.id, kept, cx); }
    if (!this.asking && (this.root !== m.root || now - (this.talksAt ?? 0) > AGAIN)) this.loadTalks(m, cx);
    if (this.undo && now > this.undo.until) { this.undo = null; cx.notify(); }
    const read = readKey();
    if (read && this.lines && this.cols !== Math.max(20, Math.floor(((this.view.width ?? 800) - 60) / 7.3))) { this.fit(); if (this.hits.length) this.seek(); cx.notify(); }
    if (read !== this.reading) { this.reading = read; Object.assign(this, { lines: null, raw: null, said: null, hits: [], finding: false, from: 0 }); this.clear(this.find); if (read) this.text(shared("space.page").read, cx); cx.notify(); }
  }
  load(space, kept, cx) {
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const names = [space, ...kept.map((k) => k.terminal).filter(Boolean)], ask = globalThis[Symbol.for("workdeck-topbar.ask")] ?? ((_cx, _job, _question, slow) => slow());
        const got = await ask(cx, "closed", { names }, async () => {
          const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-spaces/closed.mjs`, ...names], { timeout: 15000 });
          return r.code === 0 ? JSON.parse(r.stdout) : null;
        });
        if (Array.isArray(got) && this.space === space) { this.core = got; cx.notify(); }
      } catch { /* what was remembered still shows */ } finally { this.busy = false; }
    });
  }
  ask(cx, job, question, args) {
    const helped = globalThis[Symbol.for("workdeck-topbar.ask")] ?? ((_cx, _job, _question, slow) => slow());
    return helped(cx, job, question, async () => {
      const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-spaces/talks.mjs`, ...args], { timeout: 20000 });
      if (r.code !== 0) throw new Error("It could not be read");
      return JSON.parse(r.stdout);
    });
  }
  loadTalks(m, cx) {
    this.asking = true; this.root = m.root; this.talksAt = Date.now();
    cx.spawn(async (cx) => {
      try {
        const got = m.root ? await this.ask(cx, "talks", { folder: m.root }, ["list", m.root]) : { rows: [], failed: [] };
        if (this.space !== m.id) this.root = null;
        else { const now = JSON.stringify(got); if (now !== this.had || !this.ready) { this.had = now; this.talks = got.rows ?? []; this.failed = got.failed ?? []; this.ready = true; cx.notify(); } }
      } catch { if (this.space === m.id) { this.ready = true; if (!this.talks.length) this.failed = ["claude", "opencode", "kilo"]; cx.notify(); } } finally { this.asking = false; }
    });
  }
  async saidIn(r, cx) { const got = await this.ask(cx, "talk", { names: [r.agent, r.session] }, ["show", r.agent, r.session]); return { ...got, list: C.blocks(got.steps ?? []) }; }
  async textOf(r) {
    if (!r?.terminal) return [];
    const x = await exec("hc", ["read", r.terminal, "--lines", String(MOST)], { timeout: 10000 }).catch(() => null);
    return x?.code === 0 ? C.linesOf(x.stdout) : [];
  }
  text(r, cx) {
    if (r.session) {
      cx.spawn(async (cx) => {
        const got = await this.saidIn(r, cx).catch(() => ({ list: [], bad: true }));
        if (this.reading !== r.key) return;
        this.said = got; this.from = Math.max(0, got.list.length - BLOCKS); this.unfolded.clear(); this.page = ScrollHandle.new(); this.toEnd = true; cx.notify();
      });
      return;
    }
    cx.spawn(async (cx) => { const lines = await this.textOf(r); if (this.reading !== r.key) return; this.raw = lines; this.fit(); if (lines.length) this.scroll.scroll_to_item(this.lines.length - 1); cx.notify(); });
  }
  // As wide as the page: 7.3 px for a letter of this size.
  fit() { this.cols = Math.max(20, Math.floor(((this.view.width ?? 800) - 60) / 7.3)); this.lines = C.wrap(this.raw ?? [], this.cols); }
  // A block of the conversation, by its place in the whole list: what is above the shown ones is brought in first.
  show(i) { if (i < this.from) this.from = Math.max(0, i - 5); this.page.scroll_to_item(i - this.from + 1); }
  seek() {
    if (this.said) { this.hits = C.hitsIn(this.said.list, this.find.value()); this.hit = Math.max(0, this.hits.length - 1); if (this.hits.length) this.show(this.hits[this.hit]); return; }
    this.hits = C.found(this.lines ?? [], this.find.value()); this.hit = 0; if (this.hits.length) this.scroll.scroll_to_item(this.hits[0]); }
  step(n) { if (!this.hits.length) return; this.hit = (this.hit + (this.said ? -n : n) + this.hits.length) % this.hits.length; if (this.said) this.show(this.hits[this.hit]); else this.scroll.scroll_to_item(this.hits[this.hit]); }

  /** A command from the top bar, the menu or a key: back, find, read:<key>, again:<key>, copy:<key>, remove:<key>. */
  act(command, m, cx) {
    const [, what, key] = /^(\w+)(?::(.*))?$/.exec(command ?? "") ?? [], page = shared("space.page");
    if (!page || !m) return;
    const r = this.rows(m).find((x) => x.key === (key ?? readKey()));
    if (what === "back") { const { read, ...rest } = page; setShared("space.page", rest); this.view.handle.focus(); }
    else if (what === "find" && readKey()) { this.finding = !this.finding; if (this.finding) this.find.focus(); else { this.find.set_value(""); this.hits = []; this.view.handle.focus(); } }
    else if (!r) return;
    else if (what === "read") setShared("space.page", { ...page, read: { key: r.key, terminal: r.terminal, agent: r.session ? r.agent : null, session: r.session, title: r.title, kind: r.kind, icon: r.icon, tint: r.tint, at: r.at, action: C.actionOf(r) } });
    else if (what === "copy") cx.spawn(async (cx) => { const lines = r.session ? C.plain((r.key === this.reading && this.said ? this.said : await this.saidIn(r, cx).catch(() => ({ list: [] }))).list, r.kind).split("\n") : r.key === this.reading && this.raw ? this.raw : await this.textOf(r); if (!lines.join("")) return notify({ title: "There is no text to copy", level: "info" }); cx.write_to_clipboard(lines.join("\n")); notify({ title: "Copied", body: `${lines.length} lines of "${r.title}"`, level: "info" }); });
    else if (what === "remove") { this.hide(r.key); this.undo = { key: r.key, title: r.session ? `Hidden here. ${r.kind} still has it.` : `Removed "${r.title}" from the list`, until: Date.now() + 8000 }; }
    else if (what === "again") {
      if (r.open) return this.goTo(m, r.open);
      run("tab.new", { space: m.id, ...C.tabOf(r), focus: !m.own });
      this.view.open(m, null);
    }
    cx.notify();
  }
  // The tab may be in another space.
  goTo(m, pane) { const here = panes().some((p) => p.pane === pane && m.cards.some((c) => c.tab === p.tab)); if (here) this.view.open(m, pane); else { this.view.open({ ...m, own: false }, null); run("pane.focus", { pane }); } }
  hide(key) { setShared(HIDDEN, [...(shared(HIDDEN) ?? []).filter((x) => x !== key), key].slice(-400)); }
  /** Escape: out of a field first, then out of the text. False when there is nothing to leave here. */
  escape(m, cx) {
    if (this.typing) { this.typing.set_value(""); this.typing = false; this.finding = false; this.hits = []; this.view.handle.focus(); cx.notify(); return true; }
    if (readKey()) { this.act("back", m, cx); return true; }
    return false;
  }

  picture(t, r, size) {
    const icon = r.icon ? (r.tint ? svg(r.icon).size(12).text_color(t.foreground) : image(r.icon).size(12)) : svg("mods/workspace-chrome/terminal.svg").size(12).text_color(t.foreground);
    return h_flex().size(size).flex_none().items_center().justify_center().rounded(5).bg(t.foreground.slice(0, 7) + "1f").child(icon);
  }
  row(t, r, now) {
    const on = this.over === r.key, act = (what) => (_e, cx) => { cx.stop_propagation(); run(`workdeck-space-page.${what}:${r.key}`); };
    const small = (what, label, main) => h_flex().id(`closed-${what}-${r.key}`).flex_none().h(22).px(9).items_center().rounded(6).text_size(11.5).font_medium().cursor_pointer().bg(main ? t.ansi6 : t.foreground.slice(0, 7) + "14").text_color(main ? t.background : t.foreground).hover((s) => s.opacity(0.88)).on_click(act(what)).child(label);
    const sub = [r.kind, r.model, r.folder ? C.shortFolder(r.folder, this.root, tilde) : null, r.code ? "ended with an error" : null].filter(Boolean).join("  ·  ");
    return h_flex().id(`closed-${r.key}`).flex_none().w_full().h(44).px(11).gap(10).items_center().cursor_pointer().hover((s) => s.bg(t.hover))
      .on_hover((h, cx) => { const next = h ? r.key : this.over === r.key ? null : this.over; if (next !== this.over) { this.over = next; cx.notify(); } })
      .on_click(act(r.text ? "read" : "again"))
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); const items = this.items(r); openOverlay({ mod: "workdeck-space-page", kind: "popup", width: 220, height: 10 + items.length * 30, props: { menu: items }, ...(e.position ? { at: { x: e.position.x, y: e.position.y } } : {}) }); })
      .child(this.picture(t, r, 20))
      .child(v_flex().flex_1().min_w(0).gap(2).child(h_flex().min_w(0).gap(8).items_center().child(div().min_w(0).truncate().text_size(12.5).font_medium().text_color(t.foreground).child(r.title))
        .when(Boolean(r.open), (el) => el.child(h_flex().flex_none().h(16).px(7).gap(5).items_center().rounded(8).bg(t.ansi6 + "26").text_size(10.5).font_medium().text_color(t.ansi6).child(div().size(5).rounded(3).bg(t.ansi6)).child("Open now")))).child(div().truncate().text_size(11.5).text_color(t.muted).child(sub)))
      .when(on && r.text, (el) => el.child(small("read", "Read", false))).when(on, (el) => el.child(small("again", C.actionOf(r), true)))
      .when(!on, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(C.money(r.cost))).child(h_flex().w(76).flex_none().justify_end().text_size(11.5).text_color(t.dim).child(C.timeOf(r.at, now))));
  }
  items(r) {
    return [{ label: r.open ? "Go to its tab" : C.canContinue(r) ? "Continue in a new tab" : "Open again in this folder", run: `again:${r.key}` }, ...(r.text ? [{ label: "Read", run: `read:${r.key}` }, { label: "Copy all text", run: `copy:${r.key}` }] : []), { label: "Hide from this list", run: `remove:${r.key}`, red: true }];
  }
  field_(t, id, state, width) { return div().id(id).w(width).flex_none().child(Input.new(state).h(26).px(9).rounded(7).text_size(12).border(1).border_color(t.border).bg(t.foreground.slice(0, 7) + "0a")); }
  /** The list under the open tabs. */
  list(t, m, wide) {
    const all = this.rows(m), now = Date.now(), word = this.search.value(), rows = C.filter(all, this.kind, word), shown = rows.slice(0, this.count);
    const chip = (kind, label, icon, tint) => h_flex().id(`closed-kind-${kind}`).flex_none().h(22).px(9).gap(5).items_center().rounded(11).text_size(12).cursor_pointer().when(this.kind === kind, (el) => el.bg(t.foreground.slice(0, 7) + "17").text_color(t.foreground)).when(this.kind !== kind, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => { this.kind = kind; this.count = FEW; cx.notify(); }).when(Boolean(icon), (el) => el.child(tint ? svg(icon).size(12).text_color(t.foreground) : image(icon).size(12))).when(!icon || wide, (el) => el.child(label)).child(div().text_size(11.5).text_color(t.dim).child(String(C.filter(all, kind, "").length)));
    const note = (title, body, more) => v_flex().flex_none().w_full().py(18).px(16).gap(5).items_center().rounded(10).border(1).border_color(t.border).child(div().text_size(12.5).font_medium().text_color(t.foreground).child(title)).child(div().text_size(11.5).text_color(t.muted).child(body)).when(Boolean(more), (el) => el.child(more?.()));
    return v_flex().id("closed-tabs").flex_none().w_full().gap(9).pt(6)
      .child(h_flex().flex_none().h(26).px(2).gap(6).items_center().child(div().flex_none().pr(4).text_size(11.5).font_medium().text_color(t.dim).child("History"))
        .when(all.length > 0, (el) => el.child(chip("all", "All")).children(["claude", "opencode", "kilo"].filter((a) => all.some((r) => r.agent === a)).map((a) => chip(a, C.NAMES[a], ...C.ICONS[a]))).child(chip("terminals", "Terminals"))).child(div().flex_1())
        .when(all.length > 0, (el) => el.child(this.field_(t, "closed-search", this.search, wide ? 190 : 130))))
      .when(Boolean(this.undo), (el) => el.child(h_flex().id("closed-undo").flex_none().h(32).px(12).items_center().rounded(9).bg(t.raised).border(1).border_color(t.border).text_size(12)
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(this.undo.title))
        .child(div().id("closed-undo-do").px(6).font_medium().text_color(t.ansi6).cursor_pointer().on_click((_e, cx) => { setShared(HIDDEN, (shared(HIDDEN) ?? []).filter((x) => x !== this.undo?.key)); this.undo = null; cx.notify(); }).child("Undo"))))
      .when(!all.length && !this.ready, (el) => el.child(note("Reading the history…", "It takes a moment the first time.")))
      .when(!all.length && this.ready && !this.failed.length, (el) => el.child(note("No history in this folder yet", "Conversations with your agents and closed terminals of this folder show up here.")))
      .when(this.failed.length > 0, (el) => el.child(h_flex().id("history-failed").flex_none().px(12).py(7).gap(10).items_center().rounded(9).border(1).border_color(t.border).text_size(12).child(div().flex_1().min_w(0).text_color(t.muted).child(`The history of ${this.failed.map((a) => C.NAMES[a]).join(" and ")} could not be read. It may be in use.`))
        .child(div().id("history-again").flex_none().px(6).font_medium().text_color(t.ansi6).cursor_pointer().on_click((_e, cx) => { this.talksAt = 0; cx.notify(); }).child("Try again"))))
      .when(all.length > 0 && !rows.length, (el) => el.child(note(word ? `Nothing found for "${word}"` : "Nothing here", word ? "The search looks at names and folders." : "There is none of this kind.")))
      .when(shown.length > 0, (el) => el.child(v_flex().flex_none().w_full().py(3).rounded(10).border(1).border_color(t.border).overflow_hidden()
        .children(C.days(shown, now).flatMap((d) => [div().id(`closed-day-${d.day}`).flex_none().px(12).pt(7).pb(3).text_size(11).font_medium().text_color(t.dim).child(d.day), ...d.rows.map((r) => this.row(t, r, now))]))
        .when(rows.length > shown.length || this.count > FEW && rows.length > FEW, (x) => x.child(h_flex().id("closed-more").flex_none().h(30).items_center().justify_center().border_t(1).border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover)).text_size(12).font_medium().text_color(t.ansi6)
          .on_click((_e, cx) => { this.count = rows.length > shown.length ? this.count + STEP : FEW; cx.notify(); }).child(rows.length > shown.length ? `Show ${Math.min(STEP, rows.length - shown.length)} more` : "Show less")))))
      .when(all.length > 0 && Boolean(word) && rows.length > 0, (el) => el.child(div().px(2).text_size(11.5).text_color(t.dim).child(`${rows.length} of ${C.filter(all, this.kind, "").length}`)));
  }
  words(id, text) { return TextView.markdown(id, text.replace(/!\[/g, "[")).raw_html(false).selectable(true); }
  // What the agent did between two answers: one line that opens.
  work(t, b, on) {
    const open = this.unfolded.has(b.key), code = (id, text) => { let f = "```"; while (text.includes(f)) f += "`"; return div().w_full().text_size(11.5).child(TextView.markdown(id, `${f}\n${text}\n${f}`).selectable(true)); };
    return v_flex().flex_none().w_full().rounded(8).border(1).border_color(on ? t.working : t.border)
      .child(h_flex().id(`work-${b.key}`).px(11).h(29).gap(8).items_center().rounded(8).cursor_pointer().text_size(12).hover((s) => s.bg(t.hover)).on_click((_e, cx) => { if (open) this.unfolded.delete(b.key); else this.unfolded.add(b.key); cx.notify(); })
        .child(div().w(9).flex_none().text_color(t.dim).child(open ? "▾" : "▸")).child(div().flex_none().font_medium().text_color(t.muted).child(b.label)).child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(b.about))
        .when(b.bad > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.blocked).child(b.items.length === 1 ? "failed" : `${b.bad} failed`))))
      .when(open, (el) => el.child(v_flex().px(12).pb(10).pt(3).gap(8).children(b.items.slice(0, 40).map((s) => v_flex().gap(3).child(div().text_size(11.5).text_color(s.status === "error" ? t.blocked : t.muted).child(s.about || s.name)).child(code(`out-${s.key}`, s.output || s.input || "(nothing)"))))));
  }
  block(t, b, i, who) {
    const on = this.hits.length > 0 && this.hits[this.hit] === i;
    if (b.kind === "work") return this.work(t, b, on);
    const mine = b.kind === "asked";
    return v_flex().flex_none().w_full().gap(4).px(13).py(mine ? 10 : 3).rounded(10).border(1).border_color(on ? t.working : "#00000000").when(mine, (el) => el.bg(t.ansi6 + "17"))
      .child(div().text_size(11.5).font_medium().text_color(mine ? t.ansi6 : b.kind === "error" ? t.blocked : t.muted).child(mine ? "You" : b.kind === "error" ? "Error" : who))
      .child(div().w_full().text_size(13).text_color(t.foreground).child(this.words(`say-${b.key}`, b.text)));
  }
  /** A conversation, its newest part first in sight. */
  talk(t, read) {
    const s = this.said, box = v_flex().id("talk").flex_1().min_h(0).rounded(10).border(1).border_color(t.border).overflow_hidden();
    const say = (title, body) => box.child(v_flex().flex_1().items_center().justify_center().gap(6).px(20).child(div().text_size(13).font_medium().text_color(t.foreground).child(title)).child(div().text_size(12).text_color(t.muted).child(body)));
    if (!s) return say("Reading the conversation…", read.title);
    if (!s.list.length) return s.bad ? say("The conversation could not be read", `${read.kind} may be using it. Go back and try again.`) : say("Nothing to show", `${read.kind} has no text of this conversation any more.`);
    const shown = s.list.slice(this.from), more = this.from > 0, older = !more && (s.left > 0 || s.early);
    if (this.toEnd) { this.toEnd = false; this.page.scroll_to_item(shown.length); }
    return box.when(Boolean(this.finding), (el) => el.child(this.findBar(t)))
      .child(v_flex().id(`talk-${read.key}`).flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.page).px(16).py(14).gap(9)
        .child(h_flex().id("talk-more").flex_none().w_full().justify_center().text_size(12).when(more, (el) => el.h(26).items_center().cursor_pointer().font_medium().text_color(t.ansi6).on_click((_e, cx) => { this.from = Math.max(0, this.from - BLOCKS); cx.notify(); }).child("Show earlier")).when(older, (el) => el.text_color(t.dim).child("The part before this isn't shown. Continue the conversation to see all of it.")))
        .children(shown.map((b, i) => this.block(t, b, i + this.from, read.kind))));
  }
  findBar(t) {
    return h_flex().flex_none().px(10).py(7).gap(9).items_center().border_b(1).border_color(t.border).child(this.field_(t, "closed-find", this.find, 240))
      .child(div().text_size(11.5).text_color(t.muted).child(!this.find.value() ? "" : this.hits.length ? `${this.hit + 1} of ${this.hits.length}. Enter shows the ${this.said ? "one before" : "next one"}.` : "Not found"));
  }
  /** The text of one, in place of the page. */
  reader(t) {
    const read = shared("space.page").read;
    if (read.session) return this.talk(t, read);
    const lines = this.lines, mark = new Set(this.hits), here = this.hits[this.hit];
    const box = v_flex().id("closed-text").flex_1().min_h(0).rounded(10).border(1).border_color(t.border).overflow_hidden();
    if (!lines) return box;
    if (!lines.length) return box.child(v_flex().flex_1().items_center().justify_center().gap(6).px(20).child(div().text_size(13).font_medium().text_color(t.foreground).child("The text of this tab is gone"))
      .child(div().text_size(12).text_color(t.muted).child(read.action === "Continue" ? `Herdr keeps it for a while only. The conversation is still saved by ${read.kind}, so you can continue it.` : "Herdr keeps it for a while only. You can open a new terminal in the same folder.")));
    return box.when(Boolean(this.finding), (el) => el.child(this.findBar(t)))
      .child(div().flex_1().min_h(0).px(14).py(10).font_family(t.mono_font ?? "Menlo").text_size(12).child(v_virtual_list("closed-lines", lines.length, ROW, (i) => String(i), (range) =>
        lines.slice(range.start, range.end).map((l, k) => div().h(ROW).w_full().truncate().text_color(t.foreground).when(mark.has(range.start + k), (el) => el.bg(range.start + k === here ? t.working.slice(0, 7) + "55" : t.working.slice(0, 7) + "22")).child(l || " "))).size_full().track_scroll(this.scroll)))
      .child(div().flex_none().px(14).py(7).border_t(1).border_color(t.border).text_size(11.5).text_color(t.dim).child(`${read.at ? `Closed ${C.when(read.at, Date.now())}. ` : ""}This is saved text, nothing is running.`));
  }
}
/** The menu of a closed tab: this mod as a popup, with props { menu }. */
export function menuView(view, items, close) {
  const t = theme();
  return v_flex().id("closed-menu").track_focus(view.handle).size_full().p(5).bg(t.popover).text_size(12.5).on_key_down((e) => { if (e.key === "escape") close(); })
    .children(items.map((x, i) => h_flex().id(`closed-item-${i}`).h(30).flex_none().px(9).items_center().rounded(6).cursor_pointer().text_color(x.red ? t.blocked : t.foreground).hover((s) => s.bg(t.hover)).on_click(() => { close(); run(`workdeck-space-page.${x.run}`); }).child(x.label)));
}
