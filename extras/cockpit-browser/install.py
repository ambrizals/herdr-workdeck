#!/usr/bin/env python3
"""Makes Cockpit's browser mod one page per Herdr tab, with its buttons in Workdeck's top bar.

    python3 install.py          # needs Cockpit and its mod in mods/cockpit-browser
    python3 install.py --undo   # puts Cockpit's own files back

It looks first whether every change fits this version of Cockpit. If one doesn't, nothing is changed."""
import os, shutil, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
MOD = Path(os.environ.get("HERDR_APP_HOME") or Path.home() / ".config/herdr-app") / "mods/cockpit-browser"
SHELL = Path(os.environ.get("COCKPIT_BROWSER_DIR") or Path.home() / ".local/share/cockpit/herdr/bin/browser")
CHANGED = ["web.js", "link.js", "mod.json"]
OWN = sorted(p.name for p in (HERE / "files").iterdir())


def fits(dry):
    cmd = ["patch", "-p1", "-s", "-f", "--no-backup-if-mismatch", "-d", str(MOD), "-i", str(HERE / "changes.patch")]
    return subprocess.run(cmd[:1] + (["--dry-run"] if dry else []) + cmd[1:], capture_output=True, text=True)


def shell(*args):
    r = subprocess.run([sys.executable, str(HERE / "patch-shell.py"), str(SHELL), *args], capture_output=True, text=True)
    return r.returncode == 0, (r.stdout + r.stderr).strip()


def main():
    if not (MOD / "web.js").exists():
        sys.exit(f"Cockpit's browser mod is not in {MOD}: install it first, see README.md")
    if not (SHELL / "main/shell.js").exists():
        sys.exit(f"Cockpit's browser is not in {SHELL}: run `cockpit browser install` first")
    done = (MOD / "pages.js").exists()
    if "--undo" in sys.argv:
        for name in CHANGED:
            if (MOD / f"{name}.orig").exists():
                os.replace(MOD / f"{name}.orig", MOD / name)
        for name in OWN:
            (MOD / name).unlink(missing_ok=True)
        ok, said = shell("--undo")
        print("Mod: Cockpit's own files are back\nBrowser:", said)
        sys.exit(0 if ok else 1)
    if not done and (r := fits(True)).returncode:
        sys.exit(f"This version of Cockpit's mod is not the one this was written for: nothing was changed\n{r.stdout}{r.stderr}")
    ok, said = shell()
    if not ok:
        sys.exit(f"Browser: {said}")
    if not done:
        for name in CHANGED:
            shutil.copy2(MOD / name, MOD / f"{name}.orig")
    for name in OWN:
        shutil.copy2(HERE / "files" / name, MOD / name)
    if not done and (r := fits(False)).returncode:
        sys.exit(f"The mod could not be changed; --undo puts it back\n{r.stdout}{r.stderr}")
    print(f"Mod: {'updated' if done else 'changed'}\nBrowser: {said}\nQuit Cockpit's browser once, so that it starts with the changes.")


main()
