# Space page

`workdeck-space-page`: the page of a space: its question, its tabs as cards, and its History.

## Good to know

- Shown while shared `space.page` names a space. The title and buttons for reading go to the top bar through `space.page.read`.
- History joins conversations from `workdeck-spaces/talks.mjs` with closed terminals from shared `space.closed` and `workdeck-spaces/closed.mjs`.
- Commands: `herdr-app do workdeck-space-page.read:<key>`, `.back`, `.find`, `.again:<key>`, `.copy:<key>`, `.remove:<key>`.
- Hiding a row never deletes the agent's conversation.

## Files

| File | What it does |
|---|---|
| `main.js` | A space's page, in place of its terminal: what waits for you, and its tabs as cards |
| `closed-view.js` | The history under a space's open tabs: the conversations of its agents and its closed terminals, and what one of them says |
| `closed.js` | The rules of History without app imports: joining, filtering, days, folding an agent's work into lines |
| `drag.js` | Dual-engine cross-surface drag (Workspace / Tab / Pane) + edge auto-scroll |
| `page.js` | What a space's page shows, worked out from Herdr's lists |

Tests: `node --test mods/workdeck-space-page/*.test.*js` from the top of the repository.

## Where it comes from

New, with `drag.js` from Herdbook. Credits and licence: [NOTICE](../../NOTICE).
