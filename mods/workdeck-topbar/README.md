# Top bar

`workdeck-topbar`: the one bar at the top: title, context, cost and buttons of whatever is in front, and the tabs of the right panel.

## Good to know

- Every page and tab uses this bar. Add a small `*-bar.js` or `*-tab.js` file for a new one, with a short hook in `main.js`; don't draw a second header.
- `helper.mjs` is the program that answers what mods ask again and again. A new question is a new entry in its `jobs`, with everything that comes in checked. `helper.js` asks it, and works without it too.
- The helper listens on 127.0.0.1 only and needs a key.
- `file-tab.js`, `design-tab.js`, `draw-tab.js` and `diagram-tab.js` open tabs for files, FigCraft, drawings and draw.io diagrams.
- In a split of terminals only, this bar folds away: each window has its own header (`usage-pane.js`) and the right panel its own strip. The layout has both places ready (`header` of the panes, and `side-head`).
- `modules.js` knows which parts are turned off.

## Files

| File | What it does |
|---|---|
| `main.js` | The top bar: the selected window's title, how full its agent's context is, what the session cost, its subagents and the window's buttons |
| `asks-watch.js` | Watches Claude Code, OpenCode and Kilo Code for questions (workdeck-asks/asks.mjs), as the top bar is always on screen |
| `check-bar.js` | The top bar of a Setup check tab (mods/workdeck-setup-check): its title, what needs a step, when it looked, and its buttons |
| `db-bar.js` | The top bar of a DB Explorer tab: what is open, how careful to be with it, its views and its buttons |
| `design-tab.js` | FigCraft in a tab of its own: a page of the Browser tab (mods/cockpit-browser), from the server in this folder |
| `design-full.js` | When this bar folds away for a FigCraft tab, which has its own header. The right sidebar keeps its tabs, in the strip that `split-menu.js` draws. Known before the page has loaded, so the bar doesn't flash |
| `drag.js` | Dual-engine cross-surface drag (Workspace / Tab / Pane) + edge auto-scroll |
| `space-bar.js` | The top bar of a space's page: its name, folder and buttons |
| `space-fit.js` | What of that bar fits in a width |
| `tests-bar.js` | Tests (mods/workdeck-tests): its views, the environment with its two addresses, Run and Stop |
| `diagram-tab.js` | Diagrams (mods/workdeck-diagram): the same for draw.io, with its versions and what to do when a file changed on both sides |
| `draw-tab.js` | Drawings (mods/workdeck-draw): a page of the Browser tab, and what the top bar shows for it |
| `file-tab.js` | Opens files and diffs in tabs of their own, for the Files and Git panels, the diff's edit button and links in terminals |
| `fill.mjs` | Fills OpenCode's and Kilo's windows up to the border |
| `helper.js` | Asks the helper (helper.mjs), and does it the slow way, a program for each look, whenever that doesn't answer |
| `helper.mjs` | One small server for what the mods read again and again (context, cost, subagents, questions, sessions): starting Node for every look costs more than the look |
| `usage-bar.js` | The usage bar: context, what is left, cost, model and the sign of its subagents |
| `usage-logic.js` | What the bar and its popup say and what fits, and the steps of opening and closing, with nothing drawn |
| `usage-control.js` | When the popup is open: one per bar. Reads macOS's Reduce motion |
| `usage-popup.js` | The popup of subagents that rolls down under the bar |
| `usage-pane.js` | In a split, each window's own header with its title and usage bar |
| `split-menu.js` | In a split, a window's "…" menu and Close button, and the strip with the right panel's tabs |
| `under.js` | Where a menu goes that a button opens: under the button and in line with it, inside the window. The same file is in each mod that opens such a menu |
| `modules.js` | The parts someone turned off in Setup check (shared "modules.off"): they are left out here, and say so when asked for |
| `node.sh` | Runs node wherever it is installed: an app started from the Dock doesn't have the terminal's PATH |
| `pins.js` | A copy of workdeck-agents/pins.js (a mod can't import another's files): change them together |
| `checks-mark.js` | The mark on the PRs tab: checks run, how many failed, or all passed |
| `side-tabs.js` | Which of the right panel's tabs fit in a width |
| `view.js` | A copy of workdeck-agents/view.js (a mod can't import from another): change both |

Tests: `node --test mods/workdeck-topbar/*.test.*js` from the top of the repository.

## Where it comes from

A copy from Herdbook. Changed: usage, cost, panel tabs, page controls and the helper. Credits and licence: [NOTICE](../../NOTICE).
