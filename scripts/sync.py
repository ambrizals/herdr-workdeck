#!/usr/bin/env python3
"""Rebuilds layouts/, mods/, keys.json and programs.json from the Herdr home this layout is made in.

    python3 scripts/sync.py            # from ~/.config/herdr-app
    HERDR_APP_HOME=… python3 scripts/sync.py

The live mods are called my-*; here they are workdeck-*, so that installing never meets a mod of the
same name. Saved state (data/, shared.json, view.json) is never read.
"""
import difflib, json, os, re, shutil, sys
from pathlib import Path

HOME = Path(os.environ.get("HERDR_APP_HOME") or Path.home() / ".config/herdr-app")
REPO = Path(__file__).resolve().parent.parent
MINE = ["topbar", "agents", "spaces", "asks", "balance", "db-explorer", "diagram", "draw", "figcraft", "new-menu", "pane-controls",
        "panel-ghost", "panel-toggle", "setup-check", "side-menu", "sub-list", "space-page", "subagents", "tests", "toast", "yt-queue"]
NAMES = {f"my-{x}": f"workdeck-{x}" for x in MINE}
NAMES |= {"herdbook-menu": "workdeck-menu", "herdbook-rename": "workdeck-rename"}
CHROME = "my-chrome"  # from Herdr's workspace-chrome, under a name of its own: Herdr puts its own files back
UPSTREAM = ["agent-usage", "better-changes", "branch-issue", "branch-pr", "editor-links", "file-editor",
            "file-explorer", "git-diff", "git-panel", "kube", "yt-music"]
# Their tests need helpers that live in herdr-powertools.
NO_TESTS = {"agent-usage", "editor-links", "file-editor", "file-explorer", "git-diff", "git-panel"}
# Except these, which are our own.
OWN_TESTS = {"run-model.test.mjs", "agent-name.test.mjs", "make-branch.test.mjs", "keep.test.mjs", "connect.test.mjs", "pins.test.mjs"}
SKIP_DIRS = {"node_modules", ".git", "bin", "__pycache__"}
TEXT = {".js", ".mjs", ".cjs", ".json", ".md", ".py", ".sh", ".svg", ".txt", ""}
KEYS = {"global": ["alt-f2", "ctrl-cmd-g", "cmd-shift-u", "cmd-shift-k", "ctrl-shift-d"],
        "mod:file-editor": None, "mod:file-editor > Input": None, "mod:file-explorer": None}

pattern = re.compile(r"(?<![\w-])(" + "|".join(sorted(map(re.escape, NAMES), key=len, reverse=True)) + r")(?![\w-])")
LAYOUT = ('shared("layout") === "herdbook"', 'shared("layout") === "workdeck"')  # what the mods do only in this layout
rename = lambda text: pattern.sub(lambda m: NAMES[m[1]], text).replace(*LAYOUT)


def swap(text, old, new):
    if text.count(old) != 1:
        sys.exit(f"sync: expected once, found {text.count(old)} times: {old!r}")
    return text.replace(old, new)


def copy(src, name):
    for path in sorted((HOME / "mods" / src).rglob("*")):
        rel = path.relative_to(HOME / "mods" / src)
        if path.is_dir() or SKIP_DIRS & set(rel.parts) or path.name.endswith((".d.ts", ".tmp")) or path.name in ("jsconfig.json", ".DS_Store"):
            continue
        if name in NO_TESTS and ".test." in path.name and path.name not in OWN_TESTS:
            continue
        out = REPO / "mods" / name / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        if path.suffix in TEXT:
            out.write_text(rename(path.read_text()))
            shutil.copymode(path, out)
        else:
            shutil.copy2(path, out)


def patch(rel, old, new):
    file = REPO / rel
    file.write_text(swap(file.read_text(), old, new))


def walk(node):
    if isinstance(node, dict):
        yield node
        node = list(node.values())
    if isinstance(node, list):
        for x in node:
            yield from walk(x)


def cockpit():
    """What this layout changes in Cockpit's browser mod: files of its own, and a patch for three of Cockpit's."""
    src, out = HOME / "mods/cockpit-browser", REPO / "extras/cockpit-browser"
    if not (src / "mod.json.orig").exists():
        return
    (out / "files").mkdir(exist_ok=True)
    for name in ("tab.js", "pages.js", "ctl.mjs", "pages.test.mjs", "placed.test.mjs"):
        (out / "files" / name).write_text(rename((src / name).read_text()))
    shutil.copy2(src / "patch-shell.py", out / "patch-shell.py")
    text = ""
    for name in ("web.js", "link.js", "mod.json"):
        old, new = (src / f"{name}.orig").read_text(), rename((src / name).read_text())
        text += "".join(difflib.unified_diff(old.splitlines(True), new.splitlines(True), f"a/{name}", f"b/{name}"))
    (out / "changes.patch").write_text(text)


def main():
    # Most READMEs of the folders are written here, not in the Herdr home.
    kept = {p: p.read_text() for d in ("mods", "layouts") for p in [REPO / d / "README.md", *(REPO / d).glob("*/README.md")] if p.exists()}
    for d in ("mods", "layouts"):
        shutil.rmtree(REPO / d, ignore_errors=True)
        (REPO / d).mkdir()
    for src, name in NAMES.items():
        copy(src, name)
    copy(CHROME, "workdeck-chrome")
    for name in UPSTREAM:
        copy(name, name)
    # Issues come from GitHub here, without a Linear account.
    patch("mods/branch-issue/main.js", 'provider: "linear",', 'provider: "github",')
    schema = REPO / "mods/branch-issue/mod.schema.json"
    data = json.loads(schema.read_text())
    for node in walk(data):
        if isinstance(node.get("provider"), dict) and node["provider"].get("default") == "linear":
            node["provider"]["default"] = "github"
    schema.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")

    layout = json.loads(rename((HOME / "layouts/herdbook.json").read_text()))
    for node in walk(layout):
        if node.get("mod") == CHROME:
            node["mod"] = "workdeck-chrome"
        if "link_handlers" in node:  # the Cockpit browser is a program of its own
            node["link_handlers"] = [x for x in node["link_handlers"] if x != "cockpit-browser"]
        if node.get("id") == "panel":
            node.pop("hidden", None)
        if node.get("id") == "panel-body":
            node["active"] = "files"
        if node.get("id") == "root":
            node["title"] = "Workdeck"
            node["theme"] = {"light": "paper", "dark": "moss"}
    (REPO / "layouts/workdeck.json").write_text(json.dumps(layout, indent=2) + "\n")

    keys = json.loads(rename((HOME / "keys.json").read_text()))
    out = {k: {x: keys[k][x] for x in (v or keys[k]) if x in keys[k]} for k, v in KEYS.items() if k in keys}
    out["layout:workdeck"] = keys.get("layout:herdbook", {})
    (REPO / "keys.json").write_text(json.dumps(out, indent=2) + "\n")
    programs = json.loads((HOME / "programs.json").read_text())["programs"]
    (REPO / "programs.json").write_text(json.dumps({"programs": {"kilo": programs["kilo"]}}, indent=2) + "\n")
    plugin = Path.home() / ".config/kilo/plugin/herdr-status.js"
    if plugin.exists():
        shutil.copy2(plugin, REPO / "extras/kilo/herdr-status.js")
    cockpit()
    for p, text in kept.items():
        if p.parent.is_dir() and not p.exists():
            p.write_text(text)
    print(f"{sum(p.is_dir() for p in (REPO / 'mods').iterdir())} mods written to {REPO / 'mods'}")


main()
