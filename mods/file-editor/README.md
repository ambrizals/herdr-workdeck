# Editor

`file-editor`: the text editor, in a tab for each file, with find and replace and previews of Markdown and HTML.

## Good to know

- Other mods ask it for a file through shared state. `workdeck-topbar/file-tab.js` opens the tab.

## Files

| File | What it does |
|---|---|
| `main.js` | A text editor that opens as a pane beside the terminals: the files of a tab as a strip of tabs, long lines wrapped (or not, a file at a time), find and replace, Markdown shortcuts and a … |
| `controls.js` | The controls of docs/agents/design.md ("Controls"), one builder for each: its sizes, its colors and its states |
| `diff.js` | Which lines of a text are not as an earlier text had them: the file as the last commit has it, against the editor's text now |
| `document-preview.py` | Read-only local fallbacks |
| `documents.js` | All conversions run on a private staged copy |
| `edit.js` | What the editor's commands do to text |
| `fieldkeys.js` | The keys of this mod's text fields: the section `mod:<name> > Input` of keys.json |
| `html-preview.py` | Serve one HTML file and its project assets to a local browser.""" |
| `lit.js` | The file with its changed lines coloured (main.js, litView()): which rows it has and what each is |
| `markdown-images.mjs` | The same raster extensions as the editor's image preview in preview.js |
| `markdown-media.js` | Pictures and other media in the Markdown preview |
| `media-zoom.mjs` | Scale 1 draws one available preview pixel (or SVG unit) per logical pane pixel |
| `preview.js` | Preview files are staged under data/, where GPUI's image loader can read them |
| `remote.js` | Saving a file on another machine |
| `sh.js` | `sh` on every computer: `exec("sh", args, options)` that also works on Windows |
| `shortcut.js` | A key binding as Herdr's menus show it ("cmd-shift-n" -> "⇧⌘N" on macOS, "Ctrl ⇧ N" elsewhere) |
| `syntax.js` | Lightweight syntax colors for the displayed text |
| `wrap.js` | Visual lines, expressed as UTF-16 offsets into the original displayed line |

This mod has no tests here.

## Where it comes from

A copy from herdr-powertools. Changed: changed lines are highlighted, and its controls are in the top bar. Credits and licence: [NOTICE](../../NOTICE).
