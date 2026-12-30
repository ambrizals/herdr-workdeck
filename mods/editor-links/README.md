# Links to files

`editor-links`: a cmd-click on a file path in a terminal opens the file at that line.

## Good to know

- Has no window of its own. The layout names it under `link_handlers`.

## Files

| File | What it does |
|---|---|
| `link.js` | Cmd-click (Ctrl-click) on a file path in a terminal: the file opens in its tab's editor (`file-editor`), at the line and column the path ends with: `src/app.ts:42`, `src/app.ts:42:7` … |

This mod has no tests here.

## Where it comes from

A copy from herdr-powertools. Changed: opens files in new tabs. Credits and licence: [NOTICE](../../NOTICE).
