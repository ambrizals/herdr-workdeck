# Cockpit's browser in Herdr tabs

[Cockpit](https://github.com/quaresc/cockpit) has a Chromium browser for the Herdr app. This add-on makes each of its pages a Herdr tab, with the address and buttons in Workdeck's top bar. FigCraft designs and drawings then open in a tab too, and not in your normal browser.

Made for macOS and Cockpit 1.10.9. With another version, the installer says so and changes nothing.

1. Install [Cockpit](https://github.com/quaresc/cockpit#install), run `cockpit browser install`, and turn on **Side browser: Chromium** in its settings.
2. Copy its browser mod, `packages/browser/mods/cockpit-browser` in Cockpit's repository, to `~/.config/herdr-app/mods/`.
3. Run this from the Workdeck folder:

   ```sh
   python3 extras/cockpit-browser/install.py
   ```

4. Quit Cockpit's browser once. **Browser** is now in the **+** menu.

An update of Cockpit can put its own files back: run the installer again. To update the add-on, pull Workdeck and run it again. `--undo` takes it out.

While you drag the edge of a sidebar, a still picture of the page stands in for it: the page is a window of its own and can't keep up. The live page is back when you stop.

What it changes: `web.js`, `link.js` and `mod.json` of the mod (`changes.patch`), and some files of the browser itself in `~/.local/share/cockpit` (`patch-shell.py`). Each original is kept beside it as `.orig`.

Cockpit is by quaresc, MIT: see [LICENSE](LICENSE).
