// Added for this setup: what Git, PRs and Issues show in a folder without Git, and PRs and Issues in a repository that is not
// on GitHub: what is missing, the folder it is about, and the button that helps (the windows of git-panel, connect-window.js).
// Mods can't import from each other, so git-panel, branch-pr and branch-issue each have this same file.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, home, openOverlay, pickFolder, run, shared, theme } from "herdr";

// "none": no repository. "home": none, and this is the home folder or above it. "local": a repository without a remote.
// "missing": no git. "other": none of these, so the panel's own message stays.
const LOOK = 'cd "$1" 2>/dev/null || { echo other; exit; }; git --version >/dev/null 2>&1 || { echo missing; exit; }\n'
  + 'if r=$(LC_ALL=C git rev-parse --git-dir 2>&1); then if [ -n "$(git remote)" ]; then echo other; else echo local; fi; exit; fi\n'
  + 'case "$r" in *"not a git repository"*) ;; *) echo other; exit;; esac\n'
  + 'p=$(pwd -P); h=$(cd "$HOME" 2>/dev/null && pwd -P); case "$h/" in "${p%/}"/*) echo home;; *) echo none;; esac';
const seen = new Map(), AGAIN = 8000;

/** Why the folder can't be used, or null: not known yet, or another reason. Asked in a draw, and answered in a later one. */
export function why(folder, on, cx) {
  if (!folder || checking()) return null;
  const key = JSON.stringify([on ?? null, folder]), had = seen.get(key), made = shared("git-panel.connected")?.at ?? 0;
  if (!had || (!had.busy && (Date.now() - had.at > AGAIN || made > had.at))) {
    const next = { why: had?.why ?? null, at: Date.now(), busy: true };
    seen.set(key, next);
    if (seen.size > 40) seen.delete(seen.keys().next().value);
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      const r = await exec("sh", ["-c", LOOK, "look", folder], { on: on ?? null, timeout: 15000 }).catch(() => null);
      const word = r?.stdout.trim(), was = next.why;
      next.why = ["none", "home", "local", "missing"].includes(word) ? word : null;
      next.busy = false;
      if (next.why !== was) cx.notify();
    });
  }
  return seen.get(key).why;
}

/** Whether a window of git-panel changed this folder's repository since this was last asked by `view`: read it again then. */
export function connected(view, folder) {
  const d = shared("git-panel.connected"), last = (view.connectedAt ??= Date.now());
  if (!d || d.at <= last) return false;
  view.connectedAt = d.at;
  return folder === d.root || String(folder ?? "").startsWith(`${d.root}/`) || String(d.root).startsWith(`${folder}/`);
}

const window = (kind, height, root, on) => openOverlay({ mod: "git-panel", kind: "dialog", width: 440, height, props: { connect: { kind, root, on: on ?? null } } });
const short = (path) => { const h = home() ?? ""; return h && (path === h || path.startsWith(`${h}/`)) ? `~${path.slice(h.length)}` : path; };
const WORDS = {
  git: ["No Git here yet", "Git keeps the history of your files, so you can see what changed and go back."],
  prs: ["Pull requests need Git", "Create a Git repository first. Then you can put it on GitHub."],
  issues: ["Issues need Git", "They come from the GitHub repository of this folder."],
};

/** { what: "git" | "prs" | "issues", why, folder, on } */
export function NoGit({ what, why, folder, on }) {
  const t = theme();
  const act = (fn) => (e) => e.on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => fn(cx));
  const main = (id, label, fn) => act(fn)(h_flex().id(id).role("button").accessibility_label(label).h(30).px(14).flex_none().items_center().rounded(8).text_size(12.5).font_medium().whitespace_nowrap().cursor_pointer().bg(t.accent).text_color(t.accent_foreground).hover((s) => s.opacity(0.88))).child(label);
  const link = (id, label, fn) => act(fn)(div().id(id).role("button").accessibility_label(label).px(8).py(3).rounded(6).text_size(12.5).font_medium().cursor_pointer().text_color(t.accent).hover((s) => s.bg(t.hover))).child(label);
  const check = () => openOverlay({ mod: "workdeck-setup-check", props: { id: "git" }, kind: "window", frame: "none", at: { x: 320, y: 54 } });
  const another = (cx) => cx.spawn(async () => { const f = await pickFolder({ prompt: "Open a project folder" }).catch(() => null); if (f) run("space.new", { folder: f }); });
  const [title, text] = why === "home" ? ["This is your home folder", "Git here would follow everything you have. Open a project folder first."]
    : why === "missing" ? ["Git is not installed", "Workdeck uses it for changes, branches and history."]
    : why === "local" ? ["Not on GitHub yet", "Put this repository on GitHub to use pull requests and issues."] : WORDS[what];
  const color = why === "home" || why === "missing" ? t.blocked : t.accent;
  const words = (size, ink, s) => div().w_full().max_w(300).text_center().whitespace_normal().text_size(size).text_color(ink).child(s);
  return v_flex().id(`no-git-${what}`).flex_1().min_h(0).px(20).py(16).gap(12).items_center().justify_center()
    .child(h_flex().size(44).flex_none().items_center().justify_center().rounded(11).bg(color.slice(0, 7) + "1f").child(svg("mods/workspace-chrome/git-branch.svg").size(22).text_color(color)))
    .child(words(14, t.foreground, title).font_semibold())
    .child(words(12.5, t.muted, text))
    .when(why !== "missing", (e) => e.child(h_flex().id("no-git-folder").max_w_full().px(11).py(6).gap(8).items_center().rounded(8).border_1().border_color(t.border).tooltip(folder)
      .child(svg("mods/workspace-chrome/folder.svg").size(13).flex_none().text_color(t.dim)).child(div().min_w(0).truncate().text_size(12).text_color(t.foreground).child(short(folder)))))
    .when(why === "none", (e) => e.child(main("no-git-create", "Create Git repository", () => window("create", 372, folder, on)))
      .when(what === "git", (x) => x.child(words(11.5, t.dim, on ? "It stays on that machine. Nothing goes online." : "It stays on this computer. Nothing goes online."))))
    .when(why === "home" && !on, (e) => e.child(link("no-git-open", "Open a folder", another)))
    .when(why === "missing" && !on, (e) => e.child(main("no-git-install", "Install Git", check)))
    .when(why === "local", (e) => e.child(main("no-git-publish", "Put it on GitHub", () => window("publish", 326, folder, on))).child(link("no-git-remote", "I already have an address", () => window("remote", 326, folder, on)))
      .child(words(11.5, t.dim, "Private, unless you choose otherwise.")));
}
