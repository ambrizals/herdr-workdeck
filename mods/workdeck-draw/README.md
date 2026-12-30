# Drawings

[Excalidraw](https://github.com/excalidraw/excalidraw) (MIT) in a tab, for flows and sketches kept as `.excalidraw` files in the project. The person draws, or an agent does.

- **Open one**: the + menu, Drawing. The window lists the project's drawings; type to search, or a new name. New ones go in `drawings/`. A click on an `.excalidraw` file in Files opens it too.
- **The top bar** (`workdeck-topbar/draw-tab.js`) has the name, "Saved", all drawings, send to an agent, export, open in your browser and load again. The page has no bar of its own.
- **Send to an agent** puts a prompt in the agent's input. It isn't sent until you press Enter. It goes over the clipboard, so that holds the prompt afterwards.
- **From the database diagram**: DB Explorer leaves `{title, tables, links}` in shared `draw.from`; the top bar sees it and draws it.

## Setup
The first time, a click downloads version 0.18.1 (about 32 MB) from registry.npmjs.org into `data/workdeck-draw/versions/`. `lock.json` pins 96 packages with npm's checksum and one for each of the 467 files used. Nothing of it runs during setup. Without the window: `node setup.mjs`.

Why 0.18.1: it is npm's latest. Its packages are ES modules that a browser can't load as they are, so `link.mjs` rewrites their imports to addresses in that folder. The last ready-made browser file is 0.17.6, which lacks newer arrows and fonts and would drop them from a file on save. React is 18, as Excalidraw's own parts need. Pasting Mermaid text is left out.

Another version: see the first lines of `make-lock.mjs`.

## Files and safety
- The server (`server.mjs`) listens on 127.0.0.1 only, with a random key in the address, and one key for each project. It reads and writes `.excalidraw` files inside the project, up to 50 MB; no links out of it, no hidden folders. It stops after 2 hours without a page.
- The page may contact only that server (Content-Security-Policy). Collaboration and libraries are off.
- It saves shortly after a change. When an agent changed the file meanwhile, both are put together; if both changed the same shape, it asks. Earlier versions are in `data/workdeck-draw/earlier/`.
- Files are plain JSON in a fixed order without Excalidraw's counters, so a small change is a small diff.

## Agents
`node connect.mjs` gives opencode, kilo and claude four tools (`mcp.sh`: list, read, create, change) and a skill; `--undo` takes them out. Changed settings are copied to `data/workdeck-draw/agents-bak/` first. Without it an agent can use `node draw.mjs`.

Tests: `node --test draw.test.mjs`
