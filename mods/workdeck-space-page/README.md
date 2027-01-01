# Space page

`workdeck-space-page`: the page of a space: its question, its Git facts, its tabs as cards, and its History.

## Good to know

- Shown while shared `space.page` names a space. Its name, folder and buttons are in the top bar (`workdeck-topbar/space-bar.js`), and so are the title and buttons for reading, through `space.page.read`.
- History joins conversations from `workdeck-spaces/talks.mjs` with closed terminals from shared `space.closed` and `workdeck-spaces/closed.mjs`.
- Commands: `herdr-app do workdeck-space-page.read:<key>`, `.back`, `.find`, `.again:<key>`, `.copy:<key>`, `.remove:<key>`.
- A box of the Git row is drawn only when there is something to say. Git is read every 4 seconds while the page shows, GitHub every minute, or every 8 seconds while a run is under way.
- **View run** opens the window of `git-panel`.
- Hiding a row never deletes the agent's conversation.

## Files

| File | What it does |
|---|---|
| `main.js` | A space's page, in place of its terminal: what waits for you, and its tabs as cards |
| `closed-view.js` | The history under a space's open tabs: the conversations of its agents and its closed terminals, and what one of them says |
| `closed.js` | The rules of History without app imports: joining, filtering, days, folding an agent's work into lines |
| `drag.js` | Dual-engine cross-surface drag (Workspace / Tab / Pane) + edge auto-scroll |
| `facts.js` | The rules of the Git row without app imports: what `git` and `gh` print, the words, and the list of branches |
| `under.js` | Where a menu goes that a button opens: under the button and in line with it, inside the window. The same file is in each mod that opens such a menu |
| `facts-view.js` | Reads and draws the Git row, and the menu that switches the branch |
| `playwright-part.js` | The Playwright box of that row: only in a space with Tests set up and UI cases |
| `page.js` | What a space's page shows, worked out from Herdr's lists |

Tests: `node --test mods/workdeck-space-page/*.test.*js` from the top of the repository.

## Where it comes from

New, with `drag.js` from Herdbook. Credits and licence: [NOTICE](../../NOTICE).
