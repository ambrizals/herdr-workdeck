---
name: workdeck-map
description: Map of the Workdeck project - which mod does what, where its data comes from, and how mods talk to each other. Use to find where a feature lives, to explain how Workdeck works, or before changing code you don't know yet.
---

# Map of Workdeck

Each folder in `mods/` is one mod. `mod.json` describes it and `main.js` draws it. Other `.js` files are its parts, `.mjs` files are Node.js programs it runs, and `*.test.*js` are its tests. The folder's `README.md` lists every file with what it does: read that first.

## On screen

| Place | Mods |
|---|---|
| Sidebar, top to bottom | `workdeck-chrome` (name, search, footer), `workdeck-spaces` (spaces), `workdeck-agents` (tabs as cards), `workdeck-balance`, `yt-music` |
| Subagents in a tab's card | `workdeck-agents`; their history opens in `workdeck-subagents` |
| The usage bar and its list of subagents | `workdeck-topbar/usage-*.js`; in a split, each window's header is `usage-pane.js` and its menu `split-menu.js` |
| Top bar | `workdeck-topbar`: the one bar for every page and tab |
| Centre, when a space is clicked | `workdeck-space-page`: tabs as cards, the Git row (`facts-view.js`, `facts.js`), and History (`closed-view.js`, `closed.js`) |
| Whether a space opens its page or its tab | `workdeck-spaces/choose.js`, `pick()` in its `main.js` |
| Tabs that aren't terminals | `file-editor`, `git-diff`, `workdeck-db-explorer`, `kube`, `workdeck-figcraft`, `workdeck-draw`, `workdeck-diagram`, `workdeck-tests`, `workdeck-setup-check` |
| Panel on the right | `file-explorer`, `git-panel`, `branch-pr`, `branch-issue`, `workdeck-asks` (Inbox) |
| Menus and small windows | `workdeck-new-menu` (+), `workdeck-menu`, `workdeck-side-menu`, `workdeck-rename`, `workdeck-toast` |

`layouts/workdeck.json` says which mod sits where.

## Where to look for a feature

| Feature | Files |
|---|---|
| Context use, cost, model | `workdeck-pane-controls/context.mjs`; Claude Code's subagents in `claude-subs.mjs` |
| Open questions and answers | `workdeck-asks/asks.mjs`, `answer.mjs` |
| Conversations in History | `workdeck-spaces/talks.mjs`; reading one uses `workdeck-subagents/history.mjs` |
| Closed terminals | `workdeck-spaces/history.js`, `closed.mjs` |
| Spaces in their own window | `workdeck-spaces/own.mjs`, `own.sh` |
| Turning parts off | `workdeck-topbar/modules.js`, with the switches in `workdeck-setup-check` |
| What is installed | `workdeck-setup-check/check.sh`, `checks.js` |
| Database engines and SQL | `workdeck-db-explorer/logic.js`, `catalog.js`, `ddl.js`, `edit.js`; running it in `connect.js` |
| Production protection | `workdeck-db-explorer/guard.js` |
| Agents drawing designs or diagrams | `workdeck-figcraft`, `workdeck-draw` (Excalidraw) and `workdeck-diagram` (draw.io): `connect.mjs`, `mcp.sh`, `agent/guide.md`. The easy design tools for small models are `simple.mjs` and `parts.mjs` in `workdeck-figcraft` |
| Secrets for tests | `workdeck-tests/secrets-*.mjs`, `keychain.mjs`; the hidden field is `secret-input.js` |
| Test cases, and running them with k6 and Playwright | `workdeck-tests/tests.mjs` (commands), `run.mjs`, `save.mjs`; its top bar is `workdeck-topbar/tests-bar.js` |
| Starting an app before its tests | `workdeck-tests/startup.mjs` (order, permission, ready checks), `startup-keeper.mjs` (holds the services), `startup-view.js` |
| Why a test did not pass, its whole output, sending it to an agent | `workdeck-tests/why-model.js` (kinds and words), `why.mjs` (the `why` command), `output.mjs` and `output-model.js` (kept output, error lines), `output-window.js`, `send-model.js` and `send-actions.js`, `sent.mjs` (what was sent) |
| Agents that suggest, write and run test cases | `workdeck-tests/agents`: change `roles/*.md`, then run `build.mjs`; `connect.mjs` installs them |
| Which Playwright a project uses | `workdeck-tests/playwright.mjs`, shown by `workdeck-space-page/playwright-part.js` |

## How data moves

- **The helper**, `workdeck-topbar/helper.mjs`, is one Node.js program that answers questions for the mods (context, questions, sessions, closed terminals, conversations). It listens on `127.0.0.1` with a random port and key, and ends after 3 minutes without questions. Mods ask it through `helper.js`, which starts a program for that one question when the helper doesn't answer.
- **Between mods**: `shared("name")` and `setShared("name", value)`. The most used are `space.page` (the page in sight), `space.windows` (spaces in their own window), `space.closed`, `space.sessions` and `modules.off`. Search for the name to see who writes it.
- **Commands** reach a mod as `herdr-app do <mod>.<command>`; the mod waits for them with `nextCommand()`.
- **Agents' data** is only read: Claude Code's logs in `~/.claude/projects`, and the SQLite databases of OpenCode and Kilo Code in `~/.local/share`.
