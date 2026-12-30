# Menus

`workdeck-menu`: the right-click menus of spaces, tabs and terminals.

## Good to know

- Pins are shared with `workdeck-agents` (`pins.js` is a copy).

## Files

| File | What it does |
|---|---|
| `main.js` | Context menus: Herdr's items, plus naming panes and moving panes, agents and tabs to another space |
| `move.js` | Moves terminals to another space with commands every Herdr has: park each one (its pane goes, it keeps running), show the target space, keep them there again |
| `pins.js` | A copy of workdeck-agents/pins.js (a mod can't import another's files): change them together |

This mod has no tests here.

## Where it comes from

A copy from Herdbook. Changed: pins, and moving a space to its own window. Credits and licence: [NOTICE](../../NOTICE).
