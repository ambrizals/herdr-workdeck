# Spaces

`workdeck-spaces`: the list of spaces in the sidebar, closed spaces, and spaces in a window of their own.

## Good to know

- Writes the state other mods read: shared `space.page`, `space.windows`, `space.closed`, `space.sessions`, `space.colors` and `space.branch`.
- `talks.mjs`, `closed.mjs` and `sessions.mjs` are Node.js programs, also used by the helper. They read agents' data and change nothing.
- `own.sh` starts a second Herdr with its own folder for a separate window. The folder in `own/` is what that window starts with.
- Command: `herdr-app do workdeck-spaces.page:<space id>`.

## Files

| File | What it does |
|---|---|
| `main.js` | A changed copy of herdbook-spaces: every open workspace with what its agents are up to (Running, Needs you, Done, Idle), as workdeck-agents lists only the selected one's tabs |
| `beside.js` | A menu of the sidebar, kept inside the sidebar: the Browser tab is a window above Herdr's, which has to hide for a popup over it, and that looks as if its page loaded again |
| `choose.js` | Where each space was left, its page or a tab (shared `space.last`), and what choosing it shows |
| `closed.mjs` | The closed terminals of a space that Herdr's core still has: `node closed.mjs <space> [t1 t2 …]` prints a list |
| `drag.js` | Dual-engine cross-surface drag (Workspace / Tab / Pane) + edge auto-scroll |
| `history.js` | Closed workspaces, kept so they can be opened again as they were: name, color, place, tabs and the conversations of their agents (Claude Code, OpenCode, Kilo Code) |
| `motion.js` | Smooth changes for a list, shared by workdeck-spaces and workdeck-agents (a mod can't import from another: change both) |
| `own.mjs` | What the window of one space starts with: that space in front, its sound off (the main window has it), and the colors, pins and lists of the main one |
| `own.sh` | A space in a window of its own: a second Herdr with a home of its own and the same herdr-core, so its terminals and tabs are the same ones |
| `recent.js` | Folders of workspaces, kept so a closed one can be opened again |
| `sessions.mjs` | Which conversation each agent has open: `node sessions.mjs t8 t1r …` prints { t8: { agent, id } }. Local files only, and from them only session ids, titles and folders |
| `shifts.js` | How far each item of a column was from where it is now (px), after items came, went or changed places |
| `talks.mjs` | The conversations of Claude Code, OpenCode and Kilo Code in a folder, also those that never ran in Herdr |
| `own/browser/main.js` | Stands in for the Browser tab in a space's own window: the browser is one window, laid over the main one |

Tests: `node --test mods/workdeck-spaces/*.test.*js` from the top of the repository.

## Where it comes from

A copy from Herdbook. Changed: status list, history, motion and separate windows. Credits and licence: [NOTICE](../../NOTICE).
