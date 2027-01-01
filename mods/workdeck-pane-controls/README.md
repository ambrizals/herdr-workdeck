# Terminal buttons and context

`workdeck-pane-controls`: the buttons in the corner of a terminal, and the reader of context use, cost and model.

## Good to know

- `context.mjs` is used by the helper, the top bar and the subagent lists. A change there shows in many places.
- A tab with Claude Code may only show a conversation that runs in the background (after `/resume`). `claudeSession` in `context.mjs` finds the real one; use it instead of reading `~/.claude/sessions/<pid>.json` yourself.
- It reads the agents' logs and databases, read-only.

## Files

| File | What it does |
|---|---|
| `main.js` | Window buttons at the top right inside each pane, always shown on see-through glass over the content, without a title (the tab bar has it) |
| `claude-subs.mjs` | Claude Code's subagents: each has a log beside the session's own transcript, <session>/subagents/agent-<id>.jsonl, and agent-<id>.meta.json with its task and kind |
| `context.mjs` | How full each terminal's agent context is: `node context.mjs [--state <file>] t8 t1r …` prints { t8: { agent, used, max, model, compacts } }. A terminal without a session is left out |
| `drag.js` | Dual-engine cross-surface drag (Workspace / Tab / Pane) + edge auto-scroll |
| `place.js` | Where a pane's buttons go |
| `under.js` | Where a menu goes that a button opens: under the button and in line with it, inside the window. The same file is in each mod that opens such a menu |

Tests: `node --test mods/workdeck-pane-controls/*.test.*js` from the top of the repository.

## Where it comes from

A copy from Herdbook. Changed: the context and cost reader. Credits and licence: [NOTICE](../../NOTICE).
