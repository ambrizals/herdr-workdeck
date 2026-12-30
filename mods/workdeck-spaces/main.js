// A changed copy of herdbook-spaces: every open workspace with what its agents are up to (Running, Needs
// you, Done, Idle), as workdeck-agents lists only the selected one's tabs. "+" opens a menu (this mod again,
// with props { list: true }) with folders used before and ways to add one. The block is as tall as its
// rows. The clock opens the history of closed workspaces ("workdeck-spaces.history", history.js).
// "workdeck-spaces.open" opens that menu, "workdeck-spaces.add" asks for a folder.
// Workspace spaces list (`herdbook-spaces`):
// - Colored workspace avatars, git branch / ahead-behind tails, remote machine grouping.
// - Unified drag-and-drop: reorder workspaces (without worktree auto-snap fighting manual order)
//   and accept dropped Panes or Tabs from any Herdbook panel (Native Route 1 + Pure-JS Route 2).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, appHome, readTextFile, props, closeOverlay, pickFolder, nextCommand, notify, home } from "herdr";
import { openBeside } from "./beside.js";
import * as herdrAll from "herdr";
import { remember, recentOf, tilde } from "./recent.js";
import * as H from "./history.js";
import { choose, remember as leftAt } from "./choose.js";
import { Motion, TIME } from "./motion.js";
import {
  activeDrag,
  startModDrag,
  cancelModDrag,
  clearJsDrag,
  reportDragTarget,
  trackDragMove,
  isJsTarget,
  finishJsDrag,
  recentlyDragged,
  createScrollState,
  recordDragAnchor,
  recordHoverIndex,
  resetScrollAnchor,
  autoScrollOnDrag,
} from "./drag.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Never narrower than its minimum: dragged past it, the size goes on while the sidebar stops there.
const narrow = () => { const bar = find(layout(), "sidebar"); return Math.max(bar?.min ?? 0, bar?.size?.px ?? Infinity) < 160; };

function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = () => 44;
const CHIPS = [["all", "All"], ["blocked", "Needs you"], ["working", "Running"]];
const HEAD = 41, FOOT = 8, STATUS = { working: "Running", blocked: "Needs you", done: "Done" };
const RAIL_CELL = 32;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
const FALLBACK = 60000;
const AT_ONCE = 6;

async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

export default class Spaces extends View {
  motion = new Motion();
  init(_props, cx) {
    this.git = {};
    this.checked = {};
    this.unsure = new Set();
    this.pending = new Set();
    this.busy = {};
    this.ready = {};
    this.at = {};
    this.watching = new Map();
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.menuMod = "menu";
    this.only = shared("space.windows")?.only || undefined;
    this.scroll = ScrollHandle.new();
    this.scrollState = createScrollState();
    this.lastSelfActionAt = 0;
    this.activeAt = -1;
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    // Track worktrees placed once so manual workspace drag order isn't overwritten on later renders.
    try { this.placedWorktrees = new Set(JSON.parse(localStorage.getItem("worktrees.placed") ?? "[]")); } catch { this.placedWorktrees = new Set(); }
    if (typeof herdrAll.checking === "function" && herdrAll.checking()) return;
    clearJsDrag(herdrAll);
    cx.spawn(async (cx) => {
      if (await readTextFile(`${appHome()}/mods/workdeck-menu/mod.json`).catch(() => null)) this.menuMod = "workdeck-menu";
      cx.notify();
    });
    this.recent = [];
    if (props()?.list) this.findRecent(cx);
    else {
      this.findOwn(cx);
      // The top bar hides for a FigCraft tab, and Herdr doesn't load what was hidden when it closed: without this the
      // bar would never come back after a restart. It hides again by itself when it should.
      cx.timer.after(300, () => { const at = (n) => (n?.id === "tabs" ? n : (n?.children ?? []).map(at).find(Boolean)); const bar = at(layout()); if (bar?.hidden && bar.content?.mod === "workdeck-topbar") run("layout.show", { id: "tabs" }); });
      cx.timer.every(2000, (cx) => this.only || this.findOwn(cx));
      cx.timer.every(400, () => this.only && this.keepOnly());
      cx.timer.every(3000, () => this.keepRecent());
      this.last = [];          // the open workspaces at the last look
      this.sessions = {};      // terminal: its agent's conversation
      this.missing = 0;
      cx.timer.every(250, () => this.lookBack());
      cx.timer.every(2000, (cx) => this.findSessions(cx));
      cx.spawn(async (cx) => {
        for (;;) {
          const c = await nextCommand();
          if (c?.startsWith("page:")) { const w = spaces().find((s) => s.id === c.slice(5)); if (w) this.pick(w); }
          else if (/^(select:\d|next|prev)$/.test(c ?? "")) { const all = spaces(), at = all.findIndex((s) => s.active), w = c.startsWith("select:") ? all[Number(c.slice(7)) - 1] : all[(at + (c === "next" ? 1 : -1) + all.length) % all.length]; if (w && !(w.active && !c.startsWith("select:"))) this.pick(w); }
          else if (c?.startsWith("go:")) { const [, id, pane] = c.split(":"); this.goThere(id, pane); }
          else if (c?.startsWith("window:")) this.own("open", c.slice(7), cx);
          else if (c === "main") { if (this.only) this.toMain(); }
          else if (c?.startsWith("back:")) this.own("back", c.slice(5), cx);
          else if (c === "open") this.openList(cx);
          else if (c === "add") this.addFolder(cx);
          else if (c === "history") this.openHistory();
          else if (c?.startsWith("reopen:")) { const [, id, session] = c.split(":"); this.reopen(id, session, cx); }
          else if (c?.startsWith("forget:")) this.keep("history", this.stored("history", []).filter((x) => x.id !== c.slice(7)));
        }
      });
    }
    this.refreshMachines(cx);
    cx.timer.every(15000, (cx) => this.refreshMachines(cx));
    cx.timer.every(250, (cx) => this.checkNew(cx));
  }

  // Notes whether the space in front shows its page or a tab.
  left() {
    if (this.only || Date.now() < (this.quiet ?? 0) || !find(layout(), "space-page")) return;
    const all = spaces(), known = shared("space.last") ?? {}, last = leftAt(known, shared("space.page"), all.find((s) => s.active)?.id, all.map((s) => s.id));
    if (all.length && last !== known) setShared("space.last", last);
  }

  checkNew(cx) {
    this.left();
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id))) cx.notify();
  }

  due(now, sp, ps) {
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async (cx) => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const ask = async (args) => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repo.endsWith("/.git") ? base(repo.slice(0, -5)) : base(repo).replace(/\.git$/, "");
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  // ---- The dropdown
  saved() { try { const v = JSON.parse(localStorage.getItem("recent") ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } }
  keepRecent() {
    const ps = panes(), old = this.saved();
    const next = remember(old, spaces().filter((s) => !s.machine).map((s) => ({ id: s.id, name: s.name, folder: place(s, ps) })), home(), Date.now());
    if (next !== old) localStorage.setItem("recent", JSON.stringify(next));
  }
  closed() {
    const ps = panes();
    return recentOf(this.saved(), spaces().filter((s) => !s.machine).map((s) => place(s, ps)));
  }
  // Folders that are gone aren't offered.
  // The list gets them from the bar: with other props it has a localStorage of its own.
  findRecent(cx) {
    const list = props().recent ?? props().history ?? [];
    if (!list.length) return;
    cx.spawn(async (cx) => {
      const r = await exec("sh", ["-c", 'for f; do [ -d "$f" ] && printf "%s\\0" "$f"; done; :', "sh", ...list.map((x) => x.folder)]).catch(() => null);
      const there = new Set((r?.stdout ?? "").split("\0"));
      if (props().history) { if (r) this.gone = new Set(list.map((x) => x.folder).filter((f) => !there.has(f))); }
      else this.recent = list.filter((x) => there.has(x.folder));
      cx.notify();
    });
  }
  // ---- The history of closed workspaces
  stored(key, none) { try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? none; } catch { return none; } }
  keep(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
  lookBack() {
    if (machines().find((m) => m.name === null)?.layout !== "ready") return; // not closed, only out of reach
    const ps = panes(), now = spaces().filter((s) => !s.machine).map((s) => H.snap(s, ps, this.sessions, place(s, ps)));
    // A workspace that closes loses its tabs a moment before: what it had counts.
    const ids = new Map(this.last.map((s) => [s.id, s]));
    for (const [i, s] of now.entries()) if (!s.tabs.length && ids.has(s.id)) now[i] = ids.get(s.id);
    const gone = this.last.some((s) => !now.some((x) => x.id === s.id));
    if (gone && ++this.missing < 3) return; // seen missing three times in a row
    this.missing = 0;
    const was = this.stored("earlier", {}), { closed, earlier } = H.step(this.last, now, was);
    // The closed tabs of each workspace, for its page. The first time: the conversations that were remembered before.
    const had = shared("space.closed") ?? Object.fromEntries(Object.entries(was).map(([id, list]) => [id, list.map((x) => ({ ...x, terminal: null, at: null }))]));
    let shut = H.shut(this.last, now, had, Date.now());
    for (const e of closed) { e.shut = shut[e.id] ?? []; const { [e.id]: _gone, ...rest } = shut; shut = rest; }
    if (shut !== shared("space.closed") && JSON.stringify(shut) !== JSON.stringify(shared("space.closed"))) setShared("space.closed", shut);
    this.last = now;
    if (closed.length) {
      const colors = this.colors ?? {};
      let list = this.stored("history", []);
      for (const e of closed) list = H.add(list, { ...e, color: colors[e.id] ?? null }, Date.now());
      this.keep("history", list);
    }
    this.colors = { ...(shared("space.colors") ?? {}) };
    if (earlier !== was || closed.some((e) => earlier[e.id])) this.keep("earlier", Object.fromEntries(Object.entries(earlier).filter(([id]) => now.some((s) => s.id === id))));
  }
  // Asked again when a window or its title changed, and now and then.
  findSessions(cx) {
    if (!window().active || this.finding) return;
    const list = panes().filter(H.agentOf), asked = list.map((p) => `${p.terminal} ${p.title}`).sort().join("\n");
    if (!list.length || (asked === this.askedFor && Date.now() - this.askedAt < 30000)) return;
    this.finding = true; this.askedFor = asked; this.askedAt = Date.now();
    cx.spawn(async (cx) => {
      try {
        // The top bar's helper (workdeck-topbar/helper.js) when that is there.
        const names = list.map((p) => p.terminal), ask = (globalThis[Symbol.for("workdeck-topbar.ask")] ?? ((_cx, _job, _question, slow) => slow()));
        const got = await ask(cx, "sessions", { names }, async () => {
          const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-spaces/sessions.mjs`, ...names], { timeout: 15000 });
          return r.code === 0 ? JSON.parse(r.stdout) : null;
        });
        const here = new Set(panes().map((p) => p.terminal));
        if (got) this.sessions = Object.fromEntries(Object.entries({ ...this.sessions, ...got }).filter(([x]) => here.has(x)));
        // For the page of a space: which conversations are open, and where.
        if (got && JSON.stringify(shared("space.sessions") ?? {}) !== JSON.stringify(this.sessions)) setShared("space.sessions", this.sessions);
      } catch { /* the last answer stays */ } finally { this.finding = false; }
    });
  }
  openHistory() {
    const box = this.box, list = this.stored("history", []);
    const rows = list.reduce((sum, e) => sum + 40 + H.talks(e).length * 26, 0);
    openOverlay({ mod: "workdeck-spaces", kind: "popup", width: 320, height: Math.min(460, 46 + (rows || 44)), props: { list: true, history: list }, ...(box ? { at: { x: box.x, y: box.y + box.height + 4 } } : {}) });
  }
  // Opens it as it was, or with one of its conversations. A workspace with that name and folder that is open already gets the tabs.
  reopen(id, session, cx) {
    const e = this.stored("history", []).find((x) => x.id === id);
    if (!e || this.reopening) return;
    this.reopening = true;
    cx.spawn(async (cx) => {
      try {
        const tabs = H.plan(e, session), ps = panes();
        let space = spaces().find((s) => !s.machine && s.name === e.name && place(s, ps).replace(/(.)\/+$/, "$1") === e.folder)?.id;
        if (space) run("space.select", { id: space });
        else {
          const before = new Set(spaces().map((s) => s.id)), first = tabs[0]?.mod ? null : tabs.shift();
          run("space.new", { folder: first?.folder ?? e.folder, machine: "", ...(e.named ? { name: e.name } : {}), ...(first?.name ? { tab: first.name } : {}), ...(first?.argv ? { argv: first.argv } : {}) });
          for (let i = 0; i < 50 && !space; i++) { await cx.sleep(100); space = spaces().find((s) => !s.machine && !before.has(s.id))?.id; }
          if (!space) throw new Error("Herdr didn't open it.");
          this.placedWorktrees.add(space);
          if (e.color) setShared("space.colors", { ...(shared("space.colors") ?? {}), [space]: e.color });
          run("space.move", { id: space, index: Math.min(e.index ?? 99, spaces().length) });
        }
        for (const { name, ...x } of tabs) run("tab.new", { space, ...x, ...(name ? { name } : x.mod ? { name: x.mod === "kube" ? "Kubernetes" : x.mod === "cockpit-browser" ? "Browser" : "DB Explorer" } : {}), focus: false });
        const opened = new Set(session ? [session] : e.tabs.map((x) => x.session));
        const rest = H.talks(e).filter((x) => !opened.has(x.session)), earlier = this.stored("earlier", {});
        if (rest.length) this.keep("earlier", { ...earlier, [space]: [...(earlier[space] ?? []), ...rest] });
        // Its closed tabs come along, without what was opened again just now.
        const shut = (e.shut ?? []).filter((x) => !x.session || !opened.has(x.session)), map = shared("space.closed") ?? {};
        if (shut.length) setShared("space.closed", { ...map, [space]: [...(map[space] ?? []), ...shut].slice(0, 40) });
        this.keep("history", this.stored("history", []).filter((x) => x.id !== id));
      } catch (err) { notify({ title: `${e.name} couldn't be opened again`, body: String(err?.message ?? err), level: "error" }); } finally { this.reopening = false; }
      cx.notify();
    });
  }
  historyView(t) {
    const list = (props().history ?? []).filter((e) => !this.dropped?.has(e.id)), close = () => closeOverlay(props().overlay);
    const root = v_flex().id("spaces-history-root").size_full().min_h(0).bg(t.popover).text_size(13)
      .child(div().flex_none().px(14).pt(12).pb(6).text_size(11).text_color(t.dim).child("Closed spaces"));
    if (!list.length) return root.child(div().px(14).pb(12).text_size(12).text_color(t.muted).child("Spaces you close are kept here."));
    return root.child(v_flex().id("spaces-history").flex_1().min_h(0).px(6).pb(6).overflow_y_scrollbar().children(list.map((e) => {
      const missing = this.gone?.has(e.folder), color = e.color ?? "ansi6", go = (session) => { if (missing) return; close(); run(`workdeck-spaces.reopen:${e.id}${session ? `:${session}` : ""}`); };
      return v_flex().id(`hist-${e.id}`).flex_none()
        .child(h_flex().id(`hist-open-${e.id}`).h(40).px(8).gap(9).items_center().rounded(8).when(missing, (el) => el.opacity(0.5)).when(!missing, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
          .tooltip(missing ? "Its folder is gone" : `Open again with ${H.plan(e).length || 1} tab${H.plan(e).length > 1 ? "s" : ""}`).on_click(() => go())
          .child(h_flex().size(18).flex_none().rounded(5).bg(color.startsWith("#") ? color : (MARK[color] ?? t[color])).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child([...(e.name || "?")][0].toUpperCase()))
          .child(v_flex().flex_1().min_w(0).child(div().truncate().text_color(t.foreground).child(e.name || "Space")).child(div().truncate().text_size(11).text_color(t.dim).child(missing ? "Its folder is gone" : `${H.ago(Date.now() - e.at)} · ${tilde(e.folder, home())}`)))
          .child(div().id(`hist-x-${e.id}`).size(20).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim).tooltip("Remove from history").hover((s) => s.bg(t.raised).text_color(t.foreground))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { cx.stop_propagation(); (this.dropped ??= new Set()).add(e.id); run(`workdeck-spaces.forget:${e.id}`); cx.notify(); }).child(svg("mods/workspace-chrome/x.svg").size(12))))
        .children(missing ? [] : H.talks(e).map((x) => h_flex().id(`hist-${e.id}-${x.session}`).h(26).ml(26).px(9).gap(7).items_center().rounded(6).cursor_pointer().text_size(12).text_color(t.muted).tooltip("Open with only this conversation")
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => go(x.session))
          .child(div().flex_1().min_w(0).truncate().child(x.title || "Conversation"))
          .child(div().flex_none().text_size(10.5).text_color(t.dim).child({ claude: "Claude", opencode: "OpenCode", kilo: "Kilo" }[x.agent]))));
    })));
  }
  openList() {
    const box = this.box;
    this.keepRecent();
    const used = this.closed(), recent = used.length;
    const height = (recent ? 12 + 30 + recent * 30 : 0) + 13 + 60;
    const width = 280;
    openOverlay({ mod: "workdeck-spaces", kind: "popup", width, height, props: { list: true, recent: used }, ...(box ? { at: { x: box.x, y: box.y + box.height + 4 } } : {}) });
  }
  addFolder(cx) {
    cx.spawn(async () => {
      const folder = await pickFolder({ prompt: "Add workspace" }).catch((e) => { notify({ title: "The folder couldn't be opened", body: String(e?.message ?? e), level: "error" }); return null; });
      if (folder) this.go(folder);
    });
  }
  // A folder that is already a workspace is shown, not added twice.
  go(folder) {
    const ps = panes(), open = spaces().find((s) => !s.machine && place(s, ps) === folder);
    if (open) run("space.select", { id: open.id });
    else run("space.new", { folder, machine: "" });
  }
  fillOf(w, t) {
    const color = (shared("space.colors") ?? {})[w.id] ?? "ansi6";
    return color.startsWith("#") ? color : (MARK[color] ?? t[color]);
  }
  // As tall as its rows, at most about 8 of them (it scrolls); the tabs below get the rest. Only when that changes,
  // so a height dragged by hand stays until then.
  fit(count) {
    const heads = this.machines.length ? (this.machines.length + 1) * 28 : 0;
    const px = Math.round(Math.min(HEAD + FOOT + Math.max(1, count) * (rowHeight() + 2) + heads + (shared("space.windows")?.ids?.length ? 56 : 0), 420));
    if (px === this.fitted) return;
    this.fitted = px;
    if (find(layout(), "spaces")?.size?.px !== px) run("layout.resize", { id: "spaces", px });
  }
  // The sidebar's list. The "+" menu opens below the heading.
  bar(t, collapsed, list, dragNow, now) {
    const root = v_flex().id("spaces-root").size_full().min_h(0).bg(t.chrome).text_size(13)
      .on_mouse_down_out(() => clearJsDrag(herdrAll))
      .on_mouse_move((e) => trackDragMove(herdrAll, e, now))
      .on_mouse_up("left", (e, cx) => { this.lastSelfActionAt = Date.now(); if (finishJsDrag(herdrAll, cx, null, Date.now(), e?.position)) cx.notify(); });
    const rows = v_flex().id("spaces-rows").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
      .on_mouse_move((e) => autoScrollOnDrag(herdrAll, this.scroll, this.scrollState, e, list.length, false, Date.now()));
    if (collapsed) return root.child(rows.pt(6).gap(2).children(list));
    return root
      .child(h_flex().h(HEAD).pt(12).pb(6).flex_none().pl(12).pr(10).items_center()
        .children(CHIPS.map(([id, label]) => {
          const on = (this.filter ?? "all") === id, all = spaces(), n = id === "all" ? all.length : all.filter((w) => this.stateOf(w) === id).length;
          return h_flex().id(`filter-${id}`).h(22).px(7).gap(4).flex_none().items_center().rounded(11).cursor_pointer().text_size(11.5).font_medium().text_color(on ? t.foreground : t.muted)
            .when(on, (el) => el.bg(t.foreground.slice(0, 7) + "17")).when(!on, (el) => el.hover((s) => s.bg(t.hover)))
            .on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx)).on_click((_e, cx) => { this.filter = id; cx.notify(); })
            .child(label).child(div().text_size(11).text_color(on ? t.muted : t.dim).child(String(n)));
        }))
        .child(div().flex_1())
        .child(div().id("space-history").size(22).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.muted).tooltip("Closed spaces")
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (e, cx) => { this.box = e.bounds ?? this.box; cancelModDrag(herdrAll, cx); })
          .on_click(() => this.openHistory()).child(svg("mods/workspace-chrome/clock.svg").size(14)))
        .child(div().id("space-add").size(22).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.muted).tooltip("Add a workspace")
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_mouse_down("left", (e, cx) => { this.box = e.bounds ?? this.box; cancelModDrag(herdrAll, cx); })
          .on_click(() => this.openList()).child(svg("mods/workspace-chrome/plus.svg").size(14))))
      .child(rows.pl(8).pr(14).gap(2).children(list));
  }
  // What the workspace's agents are up to, in a word. A new one slides up into its place.
  // One that asks in plain text counts too, though its program says idle (workdeck-topbar/asks-watch.js).
  asked(w) { const tabs = new Set((w.tabs ?? []).map((x) => x.id)), own = new Set(panes().filter((p) => tabs.has(p.tab)).map((p) => p.pane)); return (shared("workdeck-asks.list") ?? []).some((a) => own.has(a.pane) && !(shared("workdeck-asks.gone") ?? []).includes(a.id)); }
  state(t, w) { return this.motion.slide(`state-${w.id}`, this.asked(w) ? "blocked" : STATUS[w.status] ? w.status : "idle", 18, (status) => this.word(t, { status }), true); }
  word(t, w) {
    const word = STATUS[w.status] ?? "Idle", color = STATUS[w.status] ? t[w.status] : t.dim;
    return h_flex().flex_none().gap(5).items_center().text_size(11).text_color(color)
      .h(18).px(7).gap(5).rounded(9).bg(color.slice(0, 7) + "1f").font_medium()
      .child(div().size(6).flex_none().rounded(3).bg(color))
      .child(word);
  }
  about(w, g) {
    const tabs = (w.tabs ?? []).length, ids = new Set((w.tabs ?? []).map((x) => x.id));
    const own = panes().filter((p) => ids.has(p.tab)), folder = place(w, own);
    const git = g?.branch ? `Branch ${g.branch}${g.ahead ? ` ↑${g.ahead}` : ""}${g.behind ? ` ↓${g.behind}` : ""}` : "";
    return [w.name, folder && tilde(folder, home()), git, `${tabs} tab${tabs === 1 ? "" : "s"}`].filter(Boolean).join("\n");
  }
  listed(t) {
    const close = () => closeOverlay(props().overlay);
    const item = (id, icon, label, tail, act) => h_flex().id(id).h(30).flex_none().px(8).gap(9).items_center().rounded(8).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { close(); act(cx); })
      .child(h_flex().size(18).flex_none().items_center().justify_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(14).text_color(t.muted)))
      .child(div().flex_none().max_w(150).truncate().text_color(t.foreground).child(label))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(tail));
    const used = this.recent.length > 0;
    return v_flex().id("spaces-list-root").size_full().min_h(0).bg(t.popover).text_size(13)
      .when(used, (el) => el.child(v_flex().id("spaces-list").flex_1().min_h(0).p(6).overflow_y_scrollbar()
        .child(div().flex_none().px(8).pt(6).pb(4).text_size(11).text_color(t.dim).child("Used before"))
        .children(this.recent.map((r, i) => item(`recent-${i}`, "clock", r.name, tilde(r.folder, home()), () => this.go(r.folder))))))
      .child(v_flex().flex_none().p(6).when(used, (el) => el.border_t(1).border_color(t.border))
        .child(item("add-folder", "plus", "Add folder…", "", () => run("workdeck-spaces.add")))
        .child(item("add-here", "square", "New empty workspace", "", () => run("space.new"))));
  }

  // ---- A space in a window of its own (own.sh). There this list shows that space only.
  sh(...args) { return exec("/bin/sh", [`${appHome()}/mods/workdeck-spaces/own.sh`, ...args], { timeout: 25000 }); }
  findOwn(cx) {
    if (this.lookingOwn) return;
    this.lookingOwn = true;
    cx.spawn(async (cx) => {
      try {
        if (!this.lookedOwn) {
          this.lookedOwn = true;
          const f = await readTextFile(`${appHome()}/only.json`).catch(() => null);
          this.only = f ? JSON.parse(f).space : null;
          setShared("space.windows", { only: this.only, ids: [] });
          cx.notify();
        }
        if (this.only) return;
        const r = await this.sh("list", appHome());
        if (r.code !== 0) return;
        const ids = r.stdout.split("\n").filter(Boolean).map((x) => JSON.parse(x).space);
        if (JSON.stringify(ids) !== JSON.stringify(shared("space.windows")?.ids)) { setShared("space.windows", { only: null, ids }); cx.notify(); }
      } catch { /* asked again soon */ } finally { this.lookingOwn = false; }
    });
  }
  // The window goes when its space does, and doesn't wander to another one.
  keepOnly() {
    if (machines().find((m) => m.name === null)?.layout !== "ready") return;
    const mine = spaces().find((s) => s.id === this.only);
    this.lost = mine ? 0 : (this.lost ?? 0) + 1;
    if (this.lost >= 3) run("app.quit");
    else if (mine && !mine.active) run("space.select", { id: this.only });
  }
  own(what, id, cx) {
    if (this.only) return run("app.quit"); // "back" in its own window: the main one has it
    if (this.moving) return;
    this.moving = true;
    cx.spawn(async (cx) => {
      try {
        const w = spaces().find((s) => s.id === id), was = shared("space.windows")?.ids ?? [];
        const r = await this.sh(what, appHome(), id);
        if (r.code !== 0) throw new Error(r.stderr.trim() || "Herdr didn't answer");
        setShared("space.windows", { only: null, ids: what === "back" ? was.filter((x) => x !== id) : [...new Set([...was, id])] });
        // This window goes on with another space, so the two don't show the same terminal at two sizes.
        const other = spaces().find((s) => s.id !== id && !was.includes(s.id));
        if (what === "back") run("space.select", { id });
        else if (w?.active && other && shared("space.page")?.space !== id) run("space.select", { id: other.id });
      } catch (e) { notify({ title: what === "back" ? "Couldn't move the space back" : "Couldn't open a separate window", body: String(e?.message ?? e), level: "error" }); } finally { this.moving = false; }
      cx.notify();
    });
  }
  toMain() { this.sh("main", appHome().replace(/-windows\/[^/]+\/?$/, "")).catch(() => {}); }
  // Its own window shows the space as a card, not a list. A click brings the main window, with the others.
  card(t) {
    const w = spaces().find((s) => s.id === this.only), root = v_flex().id("spaces-root").size_full().bg(t.chrome).px(14).pt(4).pb(6);
    if (!w) return root;
    const g = this.git[where(w, panes())], others = spaces().filter((s) => s.id !== w.id), n = (st) => others.filter((s) => (this.asked(s) ? "blocked" : s.status) === st).length;
    if (shared("space.branch") !== (g?.branch ?? "")) setShared("space.branch", g?.branch ?? "");
    const say = (k, one, many) => `${k} other space${k === 1 ? ` ${one}` : `s ${many}`}`, tabs = (w.tabs ?? []).length;
    const sub = n("blocked") ? say(n("blocked"), "needs you", "need you") : n("working") ? say(n("working"), "running", "running") : `${tabs} tab${tabs === 1 ? "" : "s"}`;
    return root.child(h_flex().id("space-card").w_full().h(54).px(10).gap(11).items_center().rounded(10).bg(t.surface ?? t.raised).border(1).border_color(t.border).cursor_pointer().hover((s) => s.bg(t.hover))
      .tooltip(`${this.about(w, g)}\nClick to show the main window`)
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.menu(w, e); })
      .on_click(() => this.toMain())
      .child(h_flex().size(28).flex_none().rounded(8).bg(this.fillOf(w, t)).items_center().justify_center().text_size(13).font_bold().text_color("#ffffff").child([...(w.name || "?")][0].toUpperCase()))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(13.5).font_semibold().text_color(t.foreground).child(w.name || "Space"))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(sub)))
      .child(div().flex_none().px(7).py(2).rounded(5).bg(t.foreground.slice(0, 7) + "0f").text_size(11).text_color(t.muted).child("⌃⌘S")));
  }
  // A click shows the space's page (workdeck-space-page) in place of its terminal; a card there opens the terminal.
  // Several choices in a row pass through spaces that aren't in front yet: nothing is noted then, but a click on the one in front is.
  went(id, to) { this.quiet = Date.now() + 500; if (id) setShared("space.last", { ...(shared("space.last") ?? {}), [id]: to }); }
  // Choosing a space comes back to where it was left: its page or its tab (choose.js).
  pick(w) {
    const page = shared("space.page"), front = spaces().find((s) => s.active)?.id;
    if (!find(layout(), "space-page")) return run("space.select", { id: w.id });
    this.left();
    if (!this.detached(w) && choose(shared("space.last") ?? {}, front, w.id) === "tab") {
      this.went();
      if (page && page.tab === undefined) setShared("space.page", null); // one that was still to come; another goes by itself
      return run("space.select", { id: w.id });
    }
    this.went(w.id, "page");
    setShared("space.page", { space: w.id, at: Date.now(), ...(w.active ? { tab: w.tabs?.find((x) => x.active)?.id } : {}) });
    run("layout.show", { id: "space-page" }); run("layout.hide", { id: "work-body" });
    if (!w.active) run("space.select", { id: w.id });
  }
  detached(w) { return (shared("space.windows")?.ids ?? []).includes(w.id); }
  stateOf(w) { return this.asked(w) ? "blocked" : w.status; }
  // One pane of a space in its own window.
  goThere(id, pane) { this.sh("go", appHome(), id, pane).then((r) => { if (r.code) throw new Error(r.stderr.trim()); }).catch((e) => notify({ title: "Couldn't show its window", body: String(e?.message ?? e), level: "error" })); }

  holds(w) {
    const n = (w.tabs ?? []).length, ids = new Set((w.tabs ?? []).map((x) => x.id)), a = panes().filter((p) => ids.has(p.tab) && p.program?.agent).length;
    return `${n} tab${n === 1 ? "" : "s"}${a ? ` · ${a} agent${a === 1 ? "" : "s"}` : ""}`;
  }
  menu(w, event) {
    openBeside({ mod: this.menuMod ?? "menu", kind: "popup", width: this.menuMod === "workdeck-menu" ? 228 : 200, height: 260, props: { tab: "space", target: { id: w.id } } }, event);
  }

  // Preserves exact `spaces()` order (so manual drag reordering sticks!) while indenting
  // worktree spaces when they sit beneath a main checkout of the same repo, and placing
  // brand-new unplaced worktrees under their main repo once on first discovery.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);

    const liveIds = new Set(sp.map((w) => w.id));
    let dirtyPlaced = false;
    for (const id of [...this.placedWorktrees]) {
      if (!liveIds.has(id)) {
        this.placedWorktrees.delete(id);
        dirtyPlaced = true;
      }
    }

    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Map();
    for (const r of list) {
      if (r.g && !r.g.linked && !mains.has(r.g.repo)) mains.set(r.g.repo, r.i);
    }

    // One-time placement for newly created worktree spaces.
    for (const r of list) {
      if (r.g?.linked && mains.has(r.g.repo) && !this.placedWorktrees.has(r.w.id)) {
        this.placedWorktrees.add(r.w.id);
        dirtyPlaced = true;
        const mainIdx = mains.get(r.g.repo);
        if (r.i !== mainIdx + 1) run("space.move", { id: r.w.id, index: mainIdx + 2 });
      }
    }
    if (dirtyPlaced) localStorage.setItem("worktrees.placed", JSON.stringify([...this.placedWorktrees]));

    return list
      .filter((r) => this.shown.has(r.w.id) && (!this.only || r.w.id === this.only))
      .map((r, idx, arr) => {
        const isTree = Boolean(r.g?.linked && mains.has(r.g.repo));
        const nextIsSameTree = Boolean(arr[idx + 1]?.g?.linked && arr[idx + 1]?.g?.repo === r.g?.repo);
        return { ...r, tree: isTree ? (nextIsSameTree ? "├─" : "└─") : null };
      });
  }

  grouped(t, collapsed, dragNow, now) {
    const rows = this.ordered().filter((r) => (this.filter ?? "all") === "all" || this.stateOf(r.w) === this.filter);
    const draw = (r, itemIdx) => (collapsed ? this.compact(r, t, dragNow, now, itemIdx) : this.row(r, t, dragNow, now, itemIdx));
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map((r) => r.w.machine).filter(Boolean), ...this.machines.map((m) => m.name), ...Object.keys(this.reconnecting)])].sort();
    this.glide = !remote.length; // with other machines there are headings between the rows
    const loading = (m) => {
      const l = machines().find((k) => k.name === m)?.layout;
      return l === "loading" || (!l && this.machines.some((k) => k.name === m && k.state === "connected"))
        || spaces().some((s) => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = (m) => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, (el) => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex((r) => r.w.active);
      if (this.activeAt >= 0) this.markColor = t.ansi6 + "a6";
      const own = collapsed ? [] : rows.filter((r) => this.detached(r.w));
      if (!rows.length) return [div().px(8).py(8).text_size(12).text_color(t.dim).child("None right now")];
      if (!own.length) return rows.map((r, idx) => draw(r, idx));
      this.glide = false;
      const head = (label) => div().flex_none().h(26).px(10).pt(8).text_size(11.5).font_medium().text_color(t.dim).child(label), here = rows.filter((r) => !this.detached(r.w));
      return [...(here.length ? [head("In the main window"), ...here.map((r, k) => draw(r, k))] : []), head("In their own window"), ...own.map((r, k) => draw(r, here.length + k))];
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find((k) => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const iconEl = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const addKey = `sp-new-m-${m ?? "local"}`;
      const addTargeted = isJsTarget(herdrAll, addKey, now);

      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, (el) => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, (el) => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx))
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, (el) => el.child(iconEl))
        .when(collapsed, (el) => el.child(div().relative().flex_none().child(iconEl).when(Boolean(m), (el) => el.child(badge))))
        .when(!collapsed, (el) => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, (el) => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, (el) => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover((s) => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx))
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, (el) => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4)
            .when(addTargeted, (s) => s.border_1().border_color(t.accent).bg(t.accent + "1f").text_color(t.accent))
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx))
            .on_mouse_move((e) => {
              if (dragNow && dragNow.kind !== "space" && (dragNow.machine ?? null) === (m ?? null)) {
                reportDragTarget(herdrAll, e, { type: "space", key: addKey, space: "new", name: "New space", machine: m ?? null }, now);
              }
            })
            .on_click((_e, cx) => { if (!recentlyDragged()) { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); } }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));

      const emptyKey = `sp-empty-${m ?? "local"}`;
      const emptyTargeted = isJsTarget(herdrAll, emptyKey, now);
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim)
        .when(emptyTargeted, (s) => s.border_1().border_color(t.accent).bg(t.accent + "1f"))
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_move((e) => {
          if (dragNow && dragNow.kind !== "space" && (dragNow.machine ?? null) === (m ?? null)) {
            reportDragTarget(herdrAll, e, { type: "space", key: emptyKey, space: "new", name: "New space", machine: m ?? null }, now);
          }
        })
        .on_click(() => { if (!recentlyDragged()) run("space.new", { machine: m ?? "" }); })
        .when(collapsed, (el) => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, (el) => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));

      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover((s) => s.bg(t.hover))
            .on_mouse_down("left", (_e, cx) => cancelModDrag(herdrAll, cx))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const baseOffset = before + 1 + guidance.length;
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map((r, idx) => draw(r, baseOffset + idx)) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex((r) => r.w.active);
      if (first >= 0) this.activeAt = baseOffset + first;
      before += items.length;
      return items;
    });
  }

  row({ w, i, g, tree }, t, dragNow, now, itemIdx) {
    const on = w.active;
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    const glide = this.glide;
    const isDraggingThis = dragNow?.kind === "space" && dragNow?.space === w.id;
    const orderKey = `spo-top-${w.id}`;
    const dropKey = `sp-top-${w.id}`;
    const orderTargeted = isJsTarget(herdrAll, orderKey, now);
    const dropTargeted = isJsTarget(herdrAll, dropKey, now);
    const fromIdx = dragNow?.kind === "space" ? spaces().findIndex((s) => s.id === dragNow.space) : -1;

    return v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight()).tooltip(this.about(w, g))
      .border_1().border_color(on && !glide ? t.ansi6 + "a6" : "#00000000")
      .flex_none()
      .justify_center()
      .rounded(8)
      // The mark of the selected one glides between the rows. The first row draws it, so it is behind them all.
      .when(glide && itemIdx === 0 && this.activeAt >= 0, (el) => el.child(div().id("space-mark").absolute().left(-1).right(-1).h(rowHeight())
        .top(this.activeAt * (rowHeight() + 2) - 1).transition("top", { duration: TIME, easing: "ease-out" })
        .rounded(10).bg(t.selected).border_1().border_color(this.markColor)))
      .when(on && !glide, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .when(isDraggingThis, (el) => el.opacity(0.5))
      .when(dropTargeted, (el) => el.border_2().border_color(t.accent).bg(t.accent + "1f"))
      .when(orderTargeted, (el) => el.child(
        div().absolute().left(4).right(4).h(2.5).rounded(2).bg(t.accent)
          .when(fromIdx >= 0 && fromIdx < i, (line) => line.bottom(0))
          .when(fromIdx > i, (line) => line.top(0)),
      ))
      .on_mouse_down("left", (e) => {
        this.lastSelfActionAt = now;
        recordDragAnchor(this.scrollState, e, itemIdx, now);
        startModDrag(herdrAll, { kind: "space", space: w.id, label: w.name, x: e.position.x, y: e.position.y }, now);
      })
      .on_mouse_move((e) => {
        recordHoverIndex(this.scrollState, itemIdx, now);
        if (!dragNow) {
          trackDragMove(herdrAll, e, now);
          return;
        }
        if (dragNow.kind === "space") {
          reportDragTarget(herdrAll, e, { type: "space-order", key: orderKey, space: w.id, index: i + 1, name: w.name, machine: w.machine ?? null }, now);
        } else {
          reportDragTarget(herdrAll, e, { type: "space", key: dropKey, space: w.id, name: w.name, machine: w.machine ?? null }, now);
        }
      })
      .on_click((_e, cx) => {
        this.lastSelfActionAt = Date.now();
        if (recentlyDragged()) return;
        this.pick(w, cx);
      })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(w, _e); })
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), (el) => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, (el) => el.child(h_flex().size(22).flex_none().rounded(6).bg(fill).items_center().justify_center().text_size(11).font_bold().text_color("#ffffff").child([...(w.name || "?")][0]?.toUpperCase() ?? "?")))
          .child(v_flex().flex_1().min_w(0).gap(1).child(div().truncate().text_size(13).when(on, (el) => el.font_medium()).text_color(t.foreground).child(w.name || "Space"))
            .child(this.detached(w) ? h_flex().child(div().px(6).rounded(8).bg(t.ansi6.slice(0, 7) + "24").text_size(10.5).font_medium().text_color(t.ansi6).child("Own window"))
              : div().truncate().text_size(11).text_color(t.dim).child(this.holds(w))))
          .child(this.state(t, w)),
      );
  }

  compact({ w, i }, t, dragNow, now, itemIdx) {
    const dropKey = `sp-rail-${w.id}`;
    const orderKey = `spo-rail-${w.id}`;
    const dropTargeted = isJsTarget(herdrAll, dropKey, now);
    const orderTargeted = isJsTarget(herdrAll, orderKey, now);
    const isDraggingThis = dragNow?.kind === "space" && dragNow?.space === w.id;
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .tooltip(w.name || `Space ${i + 1}`)
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .when(isDraggingThis, (el) => el.opacity(0.5))
      .when(dropTargeted || orderTargeted, (el) => el.border_1().border_color(t.accent))
      .on_mouse_down("left", (e) => {
        this.lastSelfActionAt = now;
        recordDragAnchor(this.scrollState, e, itemIdx, now);
        startModDrag(herdrAll, { kind: "space", space: w.id, label: w.name, x: e.position.x, y: e.position.y }, now);
      })
      .on_mouse_move((e) => {
        recordHoverIndex(this.scrollState, itemIdx, now);
        if (!dragNow) {
          trackDragMove(herdrAll, e, now);
          return;
        }
        if (dragNow.kind === "space") {
          reportDragTarget(herdrAll, e, { type: "space-order", key: orderKey, space: w.id, index: i + 1, name: w.name, machine: w.machine ?? null }, now);
        } else {
          reportDragTarget(herdrAll, e, { type: "space", key: dropKey, space: w.id, name: w.name, machine: w.machine ?? null }, now);
        }
      })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(w, _e); })
      .on_click((_e, cx) => { this.lastSelfActionAt = Date.now(); if (!recentlyDragged()) this.pick(w, cx); })
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  render(cx) {
    this.motion.begin(typeof herdrAll.checking === "function" && herdrAll.checking());
    const drawn = this.draw();
    this.motion.end(cx);
    return drawn;
  }
  draw() {
    const t = theme();
    const now = Date.now();
    const dragNow = activeDrag(herdrAll, now);
    const inList = Boolean(props()?.list);
    const collapsed = !inList && narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map((p) => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = (c) => Object.values(kept).filter((v) => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    if (inList) return props().history ? this.historyView(t) : this.listed(t);
    const list = this.grouped(t, collapsed, dragNow, now);
    if (this.only && !inList) return this.card(t);
    if (!collapsed && !(typeof herdrAll.checking === "function" && herdrAll.checking())) this.fit(sp.length);
    const selected = sp.find((x) => x.active)?.id;
    if (selected !== this.revealed) { this.revealed = selected; if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt); }
    return this.bar(t, collapsed, list, dragNow, now);
  }
}
