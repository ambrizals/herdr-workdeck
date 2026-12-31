## The Tests command

**Your very first command is always the `ls -d` line below**, whatever the message you got says to do first. Look at files and folders with your glob, grep and read tools: in the shell, `ls` (other than that line), `cat`, `find`, `pwd` and `echo` are always refused. A command that was refused before the `ls -d` line says nothing about the Tests command: still run the `ls -d` line.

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
| `run --json` | starts the startup steps the cases need, then runs all cases; narrow with `--case ID` (or `ID1,ID2`), `--feature <name>`, `--failed`, `--env <name>`; `--no-start` leaves the startup steps out (only when the user wants that). Exit 0 all passed, 1 something failed, was blocked or errored, 2 nothing ran (the message says why) |
| `why` | after a run in which something did not pass: its cases that did not pass, each with one line that says why. `why <ID>`: one case in words (what happened, the kind, the failed check with expected and got, the first error line, the file and line, what to try). `why <ID> --output`: every line of its output. `--run <name>`: another run than the last. `--json`. Changes nothing and sends no request. |
| `startup` | the startup steps, each with its state and whether it is allowed. Starts nothing. `--json` |
| `startup find` | commands found in the project, with kind, folder, source and a suggested `ready`. Runs nothing. |
| `startup start`, `startup stop` | without a test run: starts the steps (`--for api` or `--for ui`: only those), or stops what Tests started (only when the user asks, or to restart after an agreed change) |
| `startup output <name>` | the last lines a step printed. Quote a name with a space: `startup output "Test data"` |
| `secrets` | JSON: the names the files use, where, the cases, whether each is set and from where. Never a value. Takes no options; setting and removing are the user's, in Herdr: Tests, Secrets. |
| `init` | sets Tests up: makes `tests/`, its helper files, a sample `tests/config.yaml`, and adds one line to `.gitignore`. **Ask the user first.** |
| `add`, `new-feature`, `confirm`, `save`, `remove` | change the case files (see "Writing cases"); `save` and `remove` change what exists, so **ask the user first** |

**Something did not pass:** run `why`, then `why <ID>` for each case, **before** you open any file. It says whether it is about the app (a check failed), about the test (the test itself broke), or about neither (nothing answers, a sign-in was refused, the run ended early, a startup step failed). Only when that is not enough, read `why <ID> --output`, and only then the test file at the line it names. Passwords and tokens are dots in all of it: never look for their values.

**`Startup needs your permission`:** the user has not allowed a new or changed command. Stop, name the steps, say "allow them in Herdr: Tests, Startup", and go on only when the user says it is done.

**A step did not start:** run `startup output <name>`. Say which step and why, and where the cause is: in the config (propose the fix, change it only with the user's yes) or in the app (report it). Cases that did not run have not failed. A port taken by another program: report it and leave it.

A run sends real requests and creates real data in that environment. A case that needs another one runs it first; a case whose needed case did not pass is `blocked`.

When a value a case needs is not set, nothing runs (exit 2) and the message gives the name. Only when the user agrees to leave those cases out, add `--skip-missing`: the others run and those are `blocked`. An environment can ask the user before a run uses a secret: then the message says to start it in Herdr: Tests, and you say that and stop.
