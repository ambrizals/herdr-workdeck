# Setup check

`workdeck-setup-check`: what Workdeck needs, what is installed, how to install the rest, and the switches for parts nobody uses.

## Good to know

- `checks.js` holds the list of programs and of parts. A new dependency belongs there and in `check.sh`.
- A check only looks. An install command runs in a terminal tab after a click, never by itself.
- `check.sh` must not print sign-in details.
- The switches write shared `modules.off`, which `workdeck-topbar/modules.js` reads.

## Files

| File | What it does |
|---|---|
| `main.js` | Setup check: which programs Workdeck needs, which are ready, and what to do about the rest |
| `check.sh` | One check: looks for a program where the mod that uses it looks, and prints what it found as key=value lines |
| `checks.js` | What the setup check knows, without the app: the parts, reading versions, deciding a part's state, the counts, the banner and the report |
| `look.js` | The pieces the setup check is drawn with |
| `run.sh` | Runs the command of a check in a terminal tab, after the person's click: it is shown first, and its exit code goes to a file for the setup check |
| `scan.js` | Runs the checks (check.sh) and keeps what they found for every copy of this mod: the page, the banner, the results |
| `kilo/herdr-status.js` | Tells Herdr what Kilo is doing |

Tests: `node --test mods/workdeck-setup-check/*.test.*js` from the top of the repository.

## Where it comes from

Written for Workdeck.
