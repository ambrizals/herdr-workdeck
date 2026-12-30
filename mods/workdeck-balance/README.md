# Balance

`workdeck-balance`: what is left with each provider, at the bottom of the sidebar.

## Good to know

- Each program uses its own sign-in. No key is read here, and it must stay that way.

## Files

| File | What it does |
|---|---|
| `main.js` | What is left with each provider, above Spaces in the sidebar |
| `balances.mjs` | What is left with each provider: `node balances.mjs` prints { at, rows: [...] }. Each app's own command asks its provider and handles its own sign-in |

Tests: `node --test mods/workdeck-balance/*.test.*js` from the top of the repository.

## Where it comes from

Written for Workdeck.
