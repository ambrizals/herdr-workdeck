// Added for this setup: the small windows that make a repository, add or change a remote, and put a repository on GitHub.
// Opened as a dialog with props { connect: { kind: "create" | "remote" | "publish", root, on, old?, url?, focus? } }, by this
// panel, and by PRs and Issues (no-git.js). They do the work themselves, so that they can say here what went wrong, and
// tell every panel with shared "git-panel.connected". The work is in connect.js.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState } from "gpui-base";
import { closeOverlay, exec, openOverlay, props, setShared, theme } from "herdr";
import * as C from "./controls.js";
import * as X from "./connect.js";
import { sh } from "./sh.js";

export const HEIGHT = { create: 372, remote: 326, publish: 326 };
export const openConnect = (connect, more = {}) => openOverlay({ mod: "git-panel", kind: "dialog", width: 440, height: HEIGHT[connect.kind], props: { connect, ...more } });

export default class Connect {
  init(cx) {
    this.c = props().connect;
    this.id = props().overlay; // kept: after an `await`, props() may answer for another copy
    const { kind, root, on, old, url } = this.c;
    this.run = (a, o = {}) => (a[0] === "sh" ? sh(a.slice(1), { cwd: root, on: on ?? null, ...o }) : exec(a[0], a.slice(1), { cwd: root, on: on ?? null, ...o }));
    this.handle = cx.focus_handle();
    this.busy = null; this.error = null; this.done = null; // done: made, with something to say
    this.first = true; this.ignore = true; this.pushIt = false; this.open = false;
    const input = (value, placeholder) => {
      const i = InputState.new({ value, placeholder });
      i.on("change", (_e, cx) => { this.error = null; if (i === this.address) this.look(cx); cx.notify(); });
      i.on("submit", (_e, cx) => this.go(cx));
      return i;
    };
    if (kind === "create") this.name = input("main", "main");
    else if (kind === "publish") this.name = input(X.repoName(root), "Name");
    else { this.name = input(old ?? "origin", "origin"); this.address = input(url ?? "", "Paste an address"); }
    const start = kind === "remote" && this.c.focus !== "name" ? this.address : this.name;
    start.focus();
    cx.timer.after(600, () => { if (!this.busy && !C.hasKeyboard(this.name) && !(this.address && C.hasKeyboard(this.address))) start.focus(); });
    cx.spawn(async (cx) => {
      try {
        if (kind === "create") {
          this.files = await X.survey(this.run);
          if (this.files.many || !this.files.few) this.first = false;
        } else {
          const [remotes, head, branch] = await Promise.all([this.run(["git", "remote", "-v"]), this.run(["git", "rev-parse", "--verify", "--quiet", "HEAD"]), this.run(["git", "symbolic-ref", "--quiet", "--short", "HEAD"])]);
          this.remotes = X.remoteList(remotes.stdout);
          this.branch = head.code === 0 && branch.code === 0 ? branch.stdout.trim() : null;
          if (kind === "publish") { this.who = await X.account(this.run); this.asked = true; this.pushIt = Boolean(this.branch); }
        }
      } catch (e) { this.error = String(e?.message ?? e); this.asked = true; }
      cx.notify();
    });
  }

  // The address is looked at once the typing stops.
  look(cx) {
    const url = this.address.value().trim(), turn = this.turn = (this.turn ?? 0) + 1;
    this.found = null; this.looking = false;
    if (X.addressError(url) !== null || url === this.c.url) return;
    cx.timer.after(700, (cx) => {
      if (this.turn !== turn || this.busy) return;
      this.looking = true; cx.notify();
      cx.spawn(async (cx) => {
        const found = await X.check(this.run, url).catch(() => ({ state: "offline" }));
        if (this.turn !== turn) return;
        this.looking = false; this.found = found.state; cx.notify();
      });
    });
  }

  close() { closeOverlay(this.id); }

  // The remote that has the name written already.
  taken() { const n = this.name.value().trim(); return this.c.kind === "remote" && n !== this.c.old ? this.remotes?.find((r) => r.name === n) ?? null : null; }

  // What the main button does: { label, off, act } — `act` gives { error }, { warning } or {}.
  plan() {
    const { kind, old } = this.c, name = this.name.value().trim();
    if (kind === "create") return {
      label: "Create", off: X.branchError(name) !== null || !this.files || this.files.home,
      act: () => X.create(this.run, { branch: name, ignore: this.ignore && !this.files.ignore, commit: this.first && this.files.all !== 0 }),
    };
    if (kind === "publish") {
      const remote = this.remotes?.some((r) => r.name === "origin") ? "github" : "origin";
      return { label: "Create on GitHub", off: X.repoNameError(name) !== null || !this.who || !this.remotes || this.remotes.some((r) => r.name === remote), act: () => X.publish(this.run, { name, open: this.open, remote, push: this.pushIt && Boolean(this.branch) }) };
    }
    const url = this.address.value().trim(), bad = X.remoteNameError(name) !== null || X.addressError(url) !== null || !this.remotes, taken = this.taken();
    if (old) return { label: "Save", off: bad || Boolean(taken) || (name === old && url === this.c.url), act: () => X.changeRemote(this.run, { old, name, url, was: this.c.url }) };
    if (taken) return { label: "Change address", off: bad || url === taken.url, act: () => X.changeRemote(this.run, { old: name, name, url, was: taken.url }) };
    const then = this.found === "commits" ? "fetch" : this.found === "empty" && this.pushIt && this.branch ? "push" : null;
    return { label: then === "push" ? "Add and push" : then === "fetch" ? "Add and fetch" : this.found === "missing" || this.found === "offline" ? "Add anyway" : "Add remote", off: bad, act: () => X.addRemote(this.run, { name, url, then, branch: this.branch }) };
  }

  go(cx) {
    if (this.busy || this.done) return;
    const plan = this.plan();
    if (plan.off) return;
    this.busy = plan.label; this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await plan.act().catch((e) => ({ error: String(e?.message ?? e) }));
      this.busy = null;
      if (r.error) { this.error = r.error; cx.notify(); return; }
      setShared("git-panel.connected", { root: this.c.root, on: this.c.on ?? null, at: Date.now() });
      if (r.warning) { this.done = r.warning; cx.notify(); } else this.close();
    });
  }

  field(t, label, state, hint, color, wrong) {
    return v_flex().gap(5).child(div().text_size(11.5).text_color(t.dim).child(label)).child(C.field(t, state, { place: "dialog", error: wrong }))
      .when(Boolean(hint), (e) => e.child(div().text_size(11.5).whitespace_normal().text_color(color ?? t.dim).child(hint)));
  }
  option(t, id, on, set, title, text) {
    return h_flex().items_start().gap(4).child(C.checkbox(t, id, "", on, (_cx, v) => set(v), { name: title, still: Boolean(this.busy) }).flex_none())
      .child(v_flex().id(`${id}-text`).flex_1().min_w(0).pt(3).gap(1).cursor_pointer().on_click((_e, cx) => { if (!this.busy) { set(!on); cx.notify(); } })
        .child(div().text_size(12.5).text_color(t.foreground).child(title)).child(div().text_size(11.5).whitespace_normal().text_color(t.dim).child(text)));
  }
  fixed(t, label, text) {
    return v_flex().gap(5).child(div().text_size(11.5).text_color(t.dim).child(label)).child(h_flex().h(34).px(10).gap(8).items_center().rounded(9).border_1().border_color(t.border).text_size(12.5).text_color(t.muted)
      .child(svg("mods/workspace-chrome/folder.svg").size(13).flex_none().text_color(t.dim)).child(div().flex_1().min_w(0).truncate().child(text)));
  }

  create(t) {
    const f = this.files, wrong = X.branchError(this.name.value().trim()), n = f ? (this.ignore && !f.ignore ? f.few : f.all) : null;
    const box = [this.fixed(t, "Folder", this.c.root), this.field(t, "Branch name", this.name, wrong || "", t.blocked, Boolean(wrong))];
    if (f?.home) return [...box, div().text_size(12.5).whitespace_normal().text_color(t.blocked).child("This is your home folder. Git here would follow everything you have, so open a project folder first.")];
    if (!f) return [...box, div().h(80).text_size(12).text_color(t.dim).child("Looking at the files…")];
    if (f.all) box.push(this.option(t, "cn-first", this.first, (v) => { this.first = v; }, f.many ? "Save the files as the first commit" : f.ignore || n === null ? "Save the files as the first commit" : `Save the ${n} ${n === 1 ? "file" : "files"} as the first commit`,
      f.many ? "There are more than 5,000 files here. Check first that this is the right folder." : "You can turn this off and choose the files later."));
    if (!f.ignore) box.push(this.option(t, "cn-ignore", this.ignore, (v) => { this.ignore = v; }, "Leave out secrets and downloads", this.ignore ? "Adds a .gitignore: .env, node_modules, .DS_Store" : "Without this, a .env with passwords would be saved too."));
    return box;
  }
  remote(t) {
    const name = this.name.value().trim(), url = this.address.value().trim(), taken = this.taken(), wrongName = X.remoteNameError(name), wrong = X.addressError(url);
    const [hint, color] = wrong ? [wrong, t.blocked] : this.looking ? ["Checking the address…", t.dim]
      : this.found === "empty" ? ["✓ Found, and it is empty. Ready for your first push.", t.ansi2]
      : this.found === "commits" ? [this.c.old || taken ? "✓ Found." : "It has commits already, so your first push may be refused. Fetch first and compare.", this.c.old || taken ? t.ansi2 : t.blocked]
      : this.found === "missing" ? ["Not found, or you have no access to it. Check the spelling, or sign in.", t.ansi1]
      : this.found === "offline" ? ["The server didn't answer. Are you online?", t.ansi1] : ["From GitHub, GitLab or your own server: https or git@", t.dim];
    const box = [
      this.field(t, "Name", this.name, wrongName || (taken ? (this.c.old ? `${name} is another remote.` : `${name} already goes to ${X.brief(taken.url)}. Use another name, such as upstream, or change its address.`) : ""), t.blocked, Boolean(wrongName || taken)),
      this.field(t, "Address", this.address, hint, color, Boolean(wrong) || this.found === "missing")];
    if (!this.c.old && !taken && this.branch && this.found !== "commits" && this.found !== "missing" && this.found !== "offline")
      box.push(this.option(t, "cn-push", this.pushIt, (v) => { this.pushIt = v; }, `Push ${this.branch} after adding`, "Sends your commits to this address."));
    return box;
  }
  publish(t) {
    if (this.asked && !this.who) return [div().text_size(12.5).whitespace_normal().text_color(t.muted).child("Workdeck uses the GitHub CLI for this, and it isn't installed or isn't signed in. Setup check shows how."),
      h_flex().child(C.button(t, "cn-check", "Open Setup check", () => { this.close(); openOverlay({ mod: "workdeck-setup-check", props: { id: "gh" }, kind: "window", frame: "none", at: { x: 320, y: 54 } }); }))];
    const name = this.name.value().trim(), wrong = X.repoNameError(name);
    const box = [this.field(t, "Name", this.name, wrong || (this.who ? `github.com/${this.who}/${name}` : "Looking who is signed in…"), wrong ? t.blocked : t.dim, Boolean(wrong)),
      v_flex().gap(6).child(div().text_size(11.5).text_color(t.dim).child("Who can see it")).child(h_flex().gap(10).items_center()
        .child(C.segmented(t, "cn-open", [["private", "Private"], ["public", "Public"]], this.open ? "public" : "private", (v) => { this.open = v === "public"; }, { still: Boolean(this.busy) }))
        .child(div().flex_1().min_w(0).text_size(11.5).text_color(this.open ? t.blocked : t.dim).child(this.open ? "Everyone on the internet" : "Only you, and people you invite")))];
    if (this.branch) box.push(this.option(t, "cn-send", this.pushIt, (v) => { this.pushIt = v; }, `Push ${this.branch} too`, "Sends your commits to GitHub."));
    return box;
  }

  render() {
    const t = theme(), { kind, old } = this.c, plan = this.plan();
    const title = kind === "create" ? "Create Git repository" : kind === "publish" ? "Put it on GitHub" : old ? `Change ${old}` : "Add a remote";
    const el = v_flex().id("connect").track_focus(this.handle).size_full().min_h(0).p(18).gap(12).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(); cx.stop_propagation(); } })
      .child(h_flex().flex_none().items_center().gap(8).child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(title)).child(C.esc(t, () => this.close())));
    if (this.done) return el.child(div().id("cn-done").flex_1().min_h(0).overflow_y_scrollbar().text_size(12.5).whitespace_normal().text_color(t.muted).child(this.done))
      .child(h_flex().justify_end().child(C.button(t, "cn-close", "Close", () => this.close(), { kind: "primary" })));
    return el.child(v_flex().id("cn-body").flex_1().min_h(0).gap(kind === "create" ? 10 : 7).overflow_y_scrollbar().children(kind === "create" ? this.create(t) : kind === "publish" ? this.publish(t) : this.remote(t))
      .when(Boolean(this.error), (e) => e.child(div().text_size(12).whitespace_normal().text_color(t.ansi1).child(this.error))))
      .child(h_flex().flex_none().gap(8).justify_end().child(C.button(t, "cn-cancel", "Cancel", () => this.close()))
        .when(!(kind === "publish" && this.asked && !this.who), (e) => e.child(C.button(t, "cn-go", this.busy ? `${this.busy}…` : plan.label, (cx) => this.go(cx), { kind: "primary", off: plan.off || Boolean(this.busy) }))));
  }
}
