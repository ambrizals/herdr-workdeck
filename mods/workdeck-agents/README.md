# Tabs

`workdeck-agents`: the Tabs list in the sidebar: a card for each tab, with the agent's status, time and subagents.

## Good to know

- Reads shared `space.page` and `space.windows` to know which space it shows.
- `drag.js`, `motion.js`, `shifts.js` and `beside.js` are also in `workdeck-spaces`; `pins.js`, `own-rows.js` and `view.js` are in other mods too. Change every copy.

## Files

| File | What it does |
|---|---|
| `main.js` | A changed copy of herdbook-agents: it also lists the subagents OpenCode and Kilo Code run inside themselves (own.js), below their agent |
| `beside.js` | A menu of the sidebar, kept inside the sidebar: the Browser tab is a window above Herdr's, which has to hide for a popup over it, and that looks as if its page loaded again |
| `design.js` | What a page of FigCraft shows, for its tab's name |
| `drag.js` | Dual-engine cross-surface drag (Workspace / Tab / Pane) + edge auto-scroll |
| `groups.js` | Pure helpers for the Workspace -> Tab -> Pane tree and pane row labels |
| `motion.js` | Smooth changes for a list, shared by workdeck-spaces and workdeck-agents (a mod can't import from another: change both) |
| `own-rows.js` | What the list shows of an agent's own subagents: running ones first, then the newest, then "N more" |
| `own.js` | The subagents OpenCode, Kilo Code and Claude Code run inside themselves: they have no terminal, so Herdr doesn't list them |
| `pins.js` | Pinned tabs, of any kind: shared "my-tabs.pinned" is a list of tab ids, the first pinned first |
| `shifts.js` | How far each item of a column was from where it is now (px), after items came, went or changed places |
| `view.js` | Shows a subagent as a terminal: its own agent program, opened on the subagent's session, in the window of the agent it belongs to |
| `watch.mjs` | Follows a Kilo Code subagent in a terminal while it runs, then opens it in Kilo Code itself |

Tests: `node --test mods/workdeck-agents/*.test.*js` from the top of the repository.

## Where it comes from

A copy from Herdbook. Changed: tab cards, subagents, pins and motion. Credits and licence: [NOTICE](../../NOTICE).
