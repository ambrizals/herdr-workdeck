# Inbox

`workdeck-asks`: the Inbox panel: questions and permission requests from every project, answered from the card.

## Good to know

- An answer is typed into the agent's terminal, and only after a click.
- `workdeck-topbar/asks-watch.js` looks for questions also while the Inbox is closed.

## Files

| File | What it does |
|---|---|
| `main.js` | The Inbox in the right panel: which agent, in which workspace, waits for an answer, and what it asks |
| `answer.mjs` | Answers an agent from the Inbox, by pressing the keys a person would |
| `asks.mjs` | What Claude Code, OpenCode and Kilo Code are waiting for the person to answer, from their own local records |
| `slide.js` | The right panel's tabs slide in: from the right when the new tab is further right, else from the left |

Tests: `node --test mods/workdeck-asks/*.test.*js` from the top of the repository.

## Where it comes from

Written for Workdeck.
