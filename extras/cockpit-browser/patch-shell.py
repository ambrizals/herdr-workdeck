#!/usr/bin/env python3
"""Makes cockpit's Chromium browser fit Herdr's window: no toolbar or tab row of its own (Herdr's top bar has them),
one page per Herdr tab, round corners, and what each page is written to data/cockpit/browser/pages.json.
A cockpit update puts the original files back: run this again, then restart the browser.
  python3 patch-shell.py [the browser folder]      --undo puts the saved originals back"""
import os, shutil, sys
args = [a for a in sys.argv[1:] if a != "--undo"]
ROOT = args[0] if args else os.path.expanduser("~/.local/share/cockpit/herdr/bin/browser")
EDITS = {
"main/layout.js": [
 ("{ devtools = null, toolbarOpen = false, split = 0.45 } = {}) {", "{ devtools = null, toolbarOpen = false, split = 0.45, bare = false, strip = false } = {}) {\n  const TOP = bare ? 0 : TOOLBAR;"),
 ("height: toolbarOpen ? size.height : TOOLBAR };", "height: toolbarOpen ? size.height : strip ? 52 : TOP };"),
 ("{ x: 0, y: TOOLBAR, width: size.width, height: Math.max(0, size.height - TOOLBAR) };", "{ x: 0, y: TOP, width: size.width, height: Math.max(0, size.height - TOP) };"),
],
"main/window.js": [
 # A popup of Herdr's makes the window see-through instead of closing it: macOS animates a window that comes and goes,
 # and a page that is hidden stops and starts again.
 ("    if (!this.win.isVisible()) this.win.showInactive();\n    this.raise(host);\n",
  "    const back = !this.win.isVisible();\n    if (back) {\n      this.win.setOpacity(0);\n      this.win.showInactive();\n    }\n    this.raise(host);\n    this.concealed = false;\n    this.win.setIgnoreMouseEvents(false);\n    setTimeout(() => !this.concealed && this.win.setOpacity(1), back ? 60 : 0);\n"),
 ("  hide() {\n", "  conceal() {\n    this.concealed = true;\n    this.win.setOpacity(0);\n    this.win.setIgnoreMouseEvents(true);\n    if (this.win.isFocused()) this.win.blur();\n  }\n\n  hide() {\n"),
 ("      hasShadow: !docked,", "      hasShadow: !docked,\n      transparent: !!docked,"),
 ("      backgroundColor: this.backdrop(),", '      backgroundColor: docked ? "#00000000" : this.backdrop(),'),
 ('nativeTheme.on("updated", () => this.win', 'nativeTheme.on("updated", () => !docked && this.win'),
 ("toolbarOpen: this.toolbarOpen });", "toolbarOpen: this.toolbarOpen, bare: this.bare, strip: this.strip });"),
 ("      this.pageScale = box.scale;", "      this.pageScale = box.scale;\n      this.page.setBorderRadius?.(this.bare ? 9 : 0);"),
 ("  send(state) {", "  setBare(bare) {\n    if (!!this.bare === bare) return;\n    this.bare = bare;\n    this.layout();\n  }\n\n  setStrip(strip) {\n    if (!!this.strip === strip) return;\n    this.strip = strip;\n    this.layout();\n  }\n\n  send(state) {"),
],
"main/shell.js": [
 ("    const has = Boolean(owner && this.browser(owner, { root: slot.worktree, repo: slot.repo }).tabs.length);\n",
  """    const wt = owner ? this.browser(owner, { root: slot.worktree, repo: slot.repo }) : null;
    this.window.setBare(!!slot.bare);
    // Herdr's tab in front says which page: there is no row of tabs to pick one from.
    if (slot.bare && wt && wt.active !== slot.page && wt.tabs.some((t) => t.id === slot.page)) {
      this.put(withActive(wt, slot.page));
      if (this.current === owner) this.show(owner);
    }
    const has = Boolean(wt && (slot.bare ? wt.tabs.some((t) => t.id === slot.page) : wt.tabs.length));
    this.writePages();
"""),
 ("  push() {\n", """  /** Every page as Herdr's top bar and tabs draw it, and what a key pressed in a page asks of Herdr. */
  writePages() {
    clearTimeout(this.writing);
    this.writing = setTimeout(() => {
      if (!this.frames) return;
      const owners = {};
      for (const wt of this.browsers.values()) {
        owners[wt.owner] = this.tabsOf(wt.owner).map((tab) => {
          const record = this.live.get(tab.id);
          const nav = record?.view.webContents.navigationHistory;
          return { ...tab, favicon: null, back: !!nav?.canGoBack(), forward: !!nav?.canGoForward(), devtools: !!record?.devtools,
            grab: this.grab?.tab === tab.id ? this.grab.mode : null, notes: (this.notes.get(wt.owner) || []).filter((n) => n.browserPageId === tab.id).length };
        });
      }
      const text = JSON.stringify({ run: process.pid, ask: this.asked || null, owners });
      if (text === this.pagesText) return;
      try {
        fs.mkdirSync(this.frames, { recursive: true });
        fs.writeFileSync(path.join(this.frames, "pages.json.tmp"), text);
        fs.renameSync(path.join(this.frames, "pages.json.tmp"), path.join(this.frames, "pages.json"));
        this.pagesText = text;
      } catch (error) {
        this.log(`pages: ${error.message}`);
      }
    }, 40);
  }

  ask(what) {
    this.asked = { n: (this.asked?.n || 0) + 1, what };
    this.writePages();
  }

  push() {
    this.writePages();
"""),
 ('    this.emit("tabs", { owner, tabs: this.tabsOf(owner) });\n    if (this.slot', '    this.emit("tabs", { owner, tabs: this.tabsOf(owner) });\n    this.writePages();\n    if (this.slot'),
 ("      docked: this.options.dock,\n    };", "      docked: this.options.dock,\n      bare: !!this.window.bare,\n    };"),
 ('          return this.window.setToolbarOpen(!!message.open);', '          this.window.setStrip(!!message.strip);\n          return this.window.setToolbarOpen(!!message.open);'),
 ('      case "newTab":\n', '      case "newTab":\n        if (this.window.bare) return this.ask("newTab");\n'),
 ('    if (key === "l") return event.preventDefault(),', '    if (key === "l" && this.window.bare) return event.preventDefault(), this.window.win.blur(), this.ask("address");\n    if (key === "l") return event.preventDefault(),'),
 ("    if (/^[1-9]$/.test(key)) {", "    if (/^[1-9]$/.test(key) && !this.window.bare) {"),
 ("await Promise.all([this.window.toolbar.webContents.capturePage(), view.webContents.capturePage()]);", "await Promise.all([(this.window.bare ? view : this.window.toolbar).webContents.capturePage(), view.webContents.capturePage()]);"),
 # The last frame is drawn in Herdr before the window goes, so nothing blinks; a window that came back meanwhile stays.
 ("      this.window.hide();\n      this.emit(\"docked\", { shown: false, frame: this.frame || null });",
  "      this.emit(\"docked\", { shown: false, frame: this.frame || null });\n      setTimeout(() => !this.dock?.state?.shown && this.window.conceal(), this.slot?.cover ? 60 : 0);\n      // Out of sight for longer: really hidden then, so a page nobody sees doesn't draw.\n      clearTimeout(this.resting);\n      this.resting = setTimeout(() => !this.dock?.state?.shown && this.window.hide(), 20_000);"),
 # A click in the page closes a menu of Herdr's sidebar.
 ('    wc.on("did-start-loading", () => ((record.loading = true)', '    wc.on("before-mouse-event", (_e, mouse) => mouse.type === "mouseDown" && this.window.bare && this.ask("press"));\n    wc.on("did-start-loading", () => ((record.loading = true)'),
],
"main/state.js": [("https://duckduckgo.com/?q=%s", "https://www.google.com/search?q=%s")],
"main/protocol.js": [('  "downloads.list": [],\n', '  "downloads.list": [],\n  ui: ["owner", "message"],\n')],
"main/ops.js": [("shown: shell.window.win.isVisible(),", "shown: shell.window.win.isVisible() && !shell.window.concealed,"),
  ('    "downloads.list": () =>', '''    // What a button of Herdr's top bar asks of the page in front.
    ui: (r) => {
      const m = r.message || {};
      if (shell.current !== r.owner) throw new Error("that page is not in front");
      if (m.type === "menu") return void shell.menus.open(String(m.name), m);
      if (m.type === "recap" || m.type === "finding") {
        shell.window.focusToolbar();
        return void shell.window.send({ ...shell.uiState(), [m.type === "recap" ? "focusRecap" : "focusFind"]: true });
      }
      return void shell.act(r.owner, m);
    },
    "downloads.list": () =>''')],
"ui/toolbar.js": [
 ('  send("open", { open: !suggestions.hidden || !$("rename").hidden || !$("draft").hidden || !$("recap").hidden });',
  '  send("open", { open: !suggestions.hidden || !$("rename").hidden || !$("draft").hidden || !$("recap").hidden, strip: !!state.bare && !$("finder").hidden });'),
 ("  if (state.draft) openDraft(state.draft);\n", '''  document.documentElement.classList.toggle("bare", !!state.bare);
  if (state.focusRecap) showRecap(true);
  const strip = !!state.bare && !$("finder").hidden;
  if (strip !== draw.strip) ((draw.strip = strip), setOpen());
  if (state.draft) openDraft(state.draft);
'''),
 ("Math.max(84, Math.min(", "Math.max(state.bare ? 8 : 84, Math.min("),
],
"ui/newtab.html": [("Type an address above (<kbd>⌘L</kbd>), or", "Type an address in the top bar (<kbd>⌘L</kbd>), or")],
"ui/newtab.js": [("Type an address above (⌘L).", "Type an address in the top bar (⌘L).")],
}
CSS = """
/* In Herdr's window: only the find field, the notes and their card, over the page. */
.bare #bar { height: 0; border: 0; background: none; }
.bare #tabs, .bare #row > :not(#finder) { display: none !important; }
.bare #finder:not([hidden]) { position: fixed; top: 8px; right: 10px; width: min(320px, calc(100vw - 20px)); height: 34px; margin: 0; background: var(--panel); }
.bare #recap { top: 8px; }
"""
MARK = "In Herdr's window"

def main():
    undo = "--undo" in sys.argv
    css = os.path.join(ROOT, "ui/toolbar.css")
    done = MARK in open(css).read()
    if undo:
        for rel in [*EDITS, "ui/toolbar.css"]:
            f = os.path.join(ROOT, rel)
            if os.path.exists(f + ".orig"): os.replace(f + ".orig", f)
        return print("the original files are back")
    if done: return print("already changed")
    out = {}
    for rel, edits in EDITS.items():
        text = open(os.path.join(ROOT, rel)).read()
        for a, b in edits:
            if text.count(a) != 1: sys.exit(f"{rel} is not the version this was written for ({text.count(a)}x {a[:60]!r}): nothing was changed")
            text = text.replace(a, b)
        out[rel] = text
    out["ui/toolbar.css"] = open(css).read() + CSS
    for rel, text in out.items():
        f = os.path.join(ROOT, rel)
        shutil.copy2(f, f + ".orig")
        open(f + ".tmp", "w").write(text); os.replace(f + ".tmp", f)
    print(f"changed {len(out)} files in {ROOT}")
main()
