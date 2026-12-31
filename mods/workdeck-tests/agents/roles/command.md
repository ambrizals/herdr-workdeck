## The Tests command

A full example. First find it, with exactly this command:

```sh
ls -d "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/workdeck-tests/tests.sh"
```

It answers with one path, here:

```text
/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh
```

Then, from the project's folder, every command is `sh`, that path in double quotes, and what to do:

```text
sh "/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh" state --brief
```

Use the path that `ls` gave you, written out in full (never a shell variable), and run `tests.sh`, not the other files in that folder. No pipe, no redirection (not even `2>&1`) and nothing chained after it: such a command is refused.

**A refusal is about that exact command, not about the shell.** Compare what you ran with the form above and the table below, correct it once, and only then report it. When the user refused it, do not run it again.

**If `ls` fails, say that the Tests command is not at that place, and stop.** Do not look for another one and do not run k6 or Playwright yourself instead.

| Command | What it does |
|---|---|
| `state --brief` | JSON: cases with their last result and whether the script is confirmed, features with the `sha` of each file, environments (`allowed`, `why`), sign-in names, `tools.k6`, `tools.playwright`, `problems`. `{ "empty": true }` means Tests is not set up here. Sends no request. |
| `check` | lists every problem in the test files; exit 1 when there is one |
| `list` | the cases by feature |
| `run --json` | runs all cases; narrow with `--case ID` (or `ID1,ID2`), `--feature <name>`, `--failed`, `--env <name>`. Exit 0 all passed, 1 something failed, was blocked or errored, 2 nothing ran (the message says why) |
| `init` | sets Tests up: makes `tests/`, its helper files, a sample `tests/config.yaml`, and adds one line to `.gitignore`. **Ask the user first.** |
| `add`, `new-feature`, `confirm`, `save`, `remove` | change the case files (see "Writing cases"); `save` and `remove` change what exists, so **ask the user first** |

A run sends real requests and creates real data in that environment. A case that needs another one runs it first; a case whose needed case did not pass is `blocked`.
