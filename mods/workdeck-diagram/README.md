# Diagrams (draw.io)

Detailed diagrams as a tab: `.drawio` files of the project, edited with draw.io's own editor on this computer. For a quick sketch there is Excalidraw (`workdeck-draw`).

- **+ menu › Diagram**, or a click on a `.drawio` file in Files. New ones go in the project's `diagrams/`.
- **From a template**: 16 of them (4 general, 8 UML, 4 data flow).
- The page has no bar of its own: name, saved or not, Versions, Send to an agent, Export and More are in the top bar (`workdeck-topbar/diagram-tab.js`).
- Saves by itself. A change from outside (an agent, Git) is taken in; with changes on both sides it asks. Earlier versions are kept in `data/workdeck-diagram`, not in the project.

## Download
draw.io isn't in this folder. The first use downloads it (56 MB, 46 MB on disk) from its own repository on GitHub, at the commit in `lock.json`, and checks every file. After that it needs no internet, and the page may not reach any. To remove it, delete `data/workdeck-diagram/versions`.

## Agents
`node connect.mjs opencode kilo` adds a **diagram** subagent to OpenCode and Kilo (`@diagram`, or your build agent calls it), with four tools: list, read, create, change. It makes database designs with keys and relations, UML and data flow; it reads the project and changes only `.drawio` files. `--undo` takes it out. If your main agent may call only some subagents, allow `diagram` there. For a sketch, agents use Excalidraw (`workdeck-draw`).

## Files
| File | What |
|---|---|
| `main.js` | The windows: list, templates, versions, export, agents, more |
| `open.mjs` | What the windows and the top bar call; starts the server |
| `server.mjs`, `files.mjs`, `xml.mjs` | The page's server (this computer only), reading and saving, draw.io's XML |
| `page.html`, `page.js` | The page: saving, both sides changed, export |
| `editor.html`, `editor.js` | draw.io itself inside the page, and its look |
| `setup.mjs`, `tar.mjs`, `lock.json` | The download and its checks; `make-lock.mjs` makes `lock.json` for another version |
| `diagram.mjs`, `mcp.sh` | The agents' tools; `diagram.mjs` also works from a terminal |
| `build.mjs`, `layout.mjs`, `route.mjs`, `tree.mjs` | Tables, shapes and links by name: their places, and lines round the boxes |
| `connect.mjs`, `agent/guide.md` | Adds the tools and the agent; what the agent is told |
| `templates/` | Made by `make-templates.mjs` and `make-previews.mjs` |

Tests: `node --test *.test.mjs`. draw.io is Apache-2.0; its icon sets have terms of their own.
