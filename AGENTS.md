# Workdeck, for coding agents

Workdeck is a layout for the [Herdr](https://herdr.dev) desktop app: 33 mods (small JavaScript interfaces), a layout, keys, two Go helpers and add-ons for running Claude Code, OpenCode and Kilo Code side by side. There is no build step and nothing to install.

**Each folder has a `README.md`** with its purpose, what to watch out for and what each file does. Read it before opening the code, and name the files you used from it. If it answers the question, you don't need to read more. `mods/README.md` lists every mod.

## Where things are

| Folder | What |
|---|---|
| `mods/workdeck-*` | Workdeck's own mods |
| `mods/` (the others) | Other people's mods, some changed here. See `NOTICE` before changing or copying one |
| `layouts/workdeck.json` | Which mod is where in the window |
| `keys.json`, `programs.json` | Shortcuts, and how Kilo is recognised |
| `helper/branch-pr`, `helper/branch-issue` | Go programs for PRs and for Linear issues |
| `extras/kilo`, `extras/cockpit-browser` | Kilo's status plugin, and browser tabs for people who have Cockpit |
| `scripts/` | `sync.py` is only for the maintainer. See below |
| `.github/workflows/tests.yml` | Unit, integration and Go tests |
| `.github/workflows/tests-macos.yml` | The unit tests on a Mac. Optional |

`README.md` is for people. `RECIPE.md` is for an agent that installs the layout. Herdr's own guide for mods is `~/.config/herdr-app/AGENTS.md` on a computer with Herdr: read it before writing interface code.

## Skills

They are in `.claude/skills/`, where Claude Code, OpenCode and Kilo Code all look. If yours doesn't load them, read the file.

- `workdeck-map`: which mod does what, and how they talk to each other. Start here to find something.
- `workdeck-change`: the rules for changing or adding a mod.
- `workdeck-test-release`: running the tests, the CI, and making a release.

## Rules that always hold

- **Never run `scripts/sync.py` unless the maintainer asks.** It deletes `mods/` and `layouts/` here and rebuilds them from the maintainer's own Herdr folder. Anywhere else that loses files.
- Never change files in `~/.config/herdr-app`, or an agent's settings, without being asked. Mods there are live: a saved file runs at once.
- Never print or save keys, tokens, passwords, or the text of someone's terminals and conversations.
- Never write to an agent's own data (`~/.claude`, `~/.local/share/opencode`, `~/.local/share/kilo`). Workdeck only reads it.
- Tests, examples and screenshots use made-up data only.
- Commit, push, tag and release only when asked.
