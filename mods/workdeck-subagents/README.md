# Subagent history

`workdeck-subagents`: what a subagent was asked, thought, ran and said.

## Good to know

- `history.mjs` also reads whole conversations for History (`workdeck-spaces/talks.mjs`). Test both after a change.

## Files

| File | What it does |
|---|---|
| `main.js` | The history of an OpenCode, Kilo Code or Claude Code session's own subagents: the list at the left, what the chosen one was asked, thought, ran and said at the right |
| `history.mjs` | OpenCode's and Kilo Code's own subagents, read-only from their local databases, and Claude Code's from their logs (a subagent is <session>/<id> there): node history.mjs list … |

Tests: `node --test mods/workdeck-subagents/*.test.*js` from the top of the repository.

## Where it comes from

Written for Workdeck.
