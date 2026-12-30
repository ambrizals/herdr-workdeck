# Files

`file-explorer`: the Files panel: the folder of the terminal in front, with Git state, search, rename, move and delete.

## Good to know

- A click opens the file through `workdeck-topbar/file-tab.js`.
- Pinned files and folders are kept for each project, in shared state as `file-explorer.pins`.
- The panel has no title. What its two buttons did is in the right-click menu.

## Files

| File | What it does |
|---|---|
| `main.js` | A lazy file browser for the focused pane's folder |
| `pins.js` | The pinned files and folders: which ones a folder shows, their order, and what a rename does to them |
| `app-config.js` | External app presets and validation, shared by the settings dialog and the three menus |
| `confirm.js` | Asks before entries are deleted for good, where there is no Trash (`askToDelete()`) |
| `controls.js` | The controls of docs/agents/design.md ("Controls"), one builder for each: its sizes, its colors and its states |
| `external-apps.js` | Shared desktop actions |
| `icons.js` | Which icon a file or a folder gets, as VS Code picks one from an icon theme: the whole name first, then its extensions from the longest ("d.ts" before "ts"), then the plain one |
| `menu.js` | The panel's right-click menu, opened as a popup with props { menu: { root, on, path, dir, project, repo, tab, diff, history, selection } }. `path` (under root) is the file or folder … |
| `naming.js` | Names a file or a folder |
| `ops.js` | What the panel does to files, and how its menu and dialogs ask for it |
| `selection.js` | The rows selected in the tree, and what a change to several of them does: pure functions on paths under the folder shown (main.js keeps the state) |
| `sh.js` | `sh` on every computer: `exec("sh", args, options)` that also works on Windows |
| `shortcut.js` | A key binding as Herdr's menus show it ("cmd-shift-n" -> "⇧⌘N" on macOS, "Ctrl ⇧ N" elsewhere) |
| `slide.js` | The right panel's tabs slide in: from the right when the new tab is further right, else from the left |

Tests: `node --test mods/file-explorer/*.test.*js` from the top of the repository.

## Where it comes from

A copy from herdr-powertools. Changed: sliding, and files open in new tabs. Credits and licence: [NOTICE](../../NOTICE).
