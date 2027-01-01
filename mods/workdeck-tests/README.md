# Tests

Runs a project's tests from `tests/`: API cases with k6, UI cases with Playwright. There are two parts: the command and the files it reads (below), and the Tests tab (see "The window").

```
node tests.mjs init                          # copies tests/lib/case.js, makes a sample config, ignores config.local.yaml
node tests.mjs check                         # reads and checks every file; lists all problems
node tests.mjs list [--json]                 # the cases, by feature
node tests.mjs run [--env local] [--feature orders] [--case ORD-004] [--failed] [--same-values <run>] [--skip-missing] [--no-start] [--json]
node tests.mjs why [ID] [--run <run>] [--output] [--json]   # why a case did not pass, in words; see "When something does not pass"
node tests.mjs secrets                       # JSON: the names, where they are used, set or not; never a value
node tests.mjs startup [find|start|stop|output <name>] [--env local] [--for api|ui] [--json]   # see "Startup"
```

Exit codes: 0 all passed, 1 something failed, was blocked or errored, 2 nothing could run (bad files, unknown or refused environment, no k6, nothing selected). `check` exits 1 when it finds problems. A signal stops the run at once, after stopping its running child: SIGINT exits 130, SIGTERM 143, SIGHUP 129; the private folder is deleted.

## The window

"Tests" in the + menu or the command palette (`workdeck-topbar.tests`) opens the tab for the space's folder. The top bar (`workdeck-topbar/tests-bar.js`) shows the environment and the run buttons; the tab tells it what to show through the shared value `workdeck-tests.top`. A run is a separate process (`run --events`): closing the tab stops it, and when the app quits or is killed the run notices that its parent is gone and stops itself.

The views, remembered per space:

- Overview (first): cases, passed, failed (blocked and error named), needs update; each feature with its bar and a run button; what needs attention; the last 12 runs.
- Cases: the list, the editor of one case and its script, with the case's part marked.
- Runs: earlier runs and one run (cases, "What happened" on one that did not pass, steps, checks, values, the output from its first error, what a failed UI case saw), following a run live; run again, run what did not pass, run with the same values, add made-up values to the list, remove old runs.
- Sign-ins (after Runs): who the tests can be, with the cases of the chosen sign-in listed under it, and its form. See "Sign-ins".
- Startup: what runs before the tests on the chosen environment, and the form of one step. See "Startup".

A project with no case yet starts in Cases.

For driving the tab from a script: `workdeck-tests.do:<space>:press:<id>` presses an element, `workdeck-tests.do:<space>:type:<field>:<text>` types in a field.

## When something does not pass

A case that did not pass says why, first, in words made by code from the result (`why-model.js`; no AI, and a fact the result does not hold is left out):

- **What happened**: one headline, one sentence with what came instead (and for a UI case the request that failed and what the console said just before), then the facts: Kind, Where (`file:line` of the test file, when the stack has it), Before (the last run in which this case passed, when one of the last 60 runs has it), and one thing to try.
- **Kinds**: a check failed (the app answered wrongly) · the test itself broke · nothing answers (connection refused, no such host: **Open Startup** in place of "Explain and fix") · too slow (a timeout) · a sign-in was refused (**Open Secrets** for a 401 or 403) · a secret is not set · not run because of another case · the run ended early · a startup step failed · and "Error" with the first error line for anything else.
- **Output**: every line k6 or Playwright gave about the case is kept (see below). The case shows the part from a few lines before its first error, with the error lines marked; **Whole output** opens every line with numbers, a search, "Only errors", "Wrap lines", the list of the errors, "Copy all" and "Open file". Its choices: this case, the whole run, and one for each startup step that ran (its own output). For a step, the lines it printed while the case ran are marked when the keeper noted their times; an output from before that has no times, and the window then says so and shows the end.
- **Ask an agent**: "Explain" (it changes nothing) and "Explain and fix" (it fixes the cause and runs the case again). A dialog shows the agents open on this computer (this space first), "A new agent, in a new tab" when an agent program is installed, and exactly the text it gets. The text goes the way the other tabs send theirs: `workdeck-topbar` puts it in the agent's input and the person presses Enter (a new agent gets it as its first message). With no agent: "Copy for an agent". Nothing is sent without a press. The text is short: what Tests saw, and the `why` commands that give the rest.
- After sending, the case and its line in the list say "Sent to <tab> · <agent> · Explain and fix · 14:35" with "Go to that tab"; sending the same again within 10 minutes asks first. When a later run passes the case, it says so with "Show", and lists the files Git says changed in the project since the send (by anyone: it cannot be known who changed them, so no author and no line counts are shown).
- Several not passed: "All N at once" under the list; cases with the same first error are one group in the question.
- A run that did not begin (a startup step failed), a step in Startup that did not start, and a run that ended early have the same box and the same two buttons.

What is kept, all outside the project:

- `<results folder>.outputs/<run>/<case>.log` and `run.log`: the output of each case and of the whole run, with secrets already replaced by dots, mode 600. One output is at most 900 kB: a longer one keeps its start and its end, and one line between them says how many lines went. Removing a run removes its outputs.
- `logs/<step>.log.times` beside a startup step's log: one line per line of the log with the moment it was written.
- `data/my-tests-sent/<folder name>-<hash>.json`: what was sent (ids, run, which agent's tab, when) and Git's state at that moment (the commit and a hash of each changed file), to say later which files changed. No output and no values. `TESTS_SENT_DATA` changes the folder.

`why` for agents and terminals, from the project's folder:

```
sh tests.sh why                       # the cases of the last run that did not pass, each with its headline
sh tests.sh why ORD-006               # one case: what happened, kind, the failed check, first error line, where, before, try
sh tests.sh why ORD-006 --output      # every kept line of its output
sh tests.sh why --run 2026-01-01T10   # another run: its file name or the start of it (runs have no numbers)
sh tests.sh why ORD-006 --json        # the same as JSON: kind, headline, sentence, about, try, where, before, failed_checks, output
```

Without an id, a run that did not begin or ended early is explained as a whole, and `--output` prints the whole run's output. Exit code 2 when there is no such run or case. `TESTS_COMMAND` (set by `tests.sh`) is how the hints name the command.

Limits: a run whose runner is killed leaves no results for the cases it had done; it is kept as "ended early" with what the runner printed, and only secrets held in environment variables are hidden there (the Keychain is not read for it). The output of a UI case is made from Playwright's JSON report (steps, what the test printed, errors, the failed requests and console errors Tests records), not from a terminal recording.

## Sign-ins

For everything behind a login. A sign-in is written once in `tests/config.yaml`, and a case only says who it is signed in as (`signed_in_as`). **One sign-in is for as many cases as name it**: a run signs in once (`login: saved`, the default) and every one of those cases starts from it; a case with `login: fresh` signs in again by itself. When a sign-in has both a request and a login page case, a run that has both kinds of case signs in once for both: see "One sign-in for a run" below.

The view:

- **Who the tests can be**: each sign-in with its kind and how many cases use it, and "Nobody" with the cases that have none. "+ New sign-in" is in the top bar and under the list.
- **The form**, in one of three kinds. *Request*: the request that signs in (method, path, body), what to take from the answer (`body.<name>`, `header.<name>`, `cookie.<name>`) and the headers sent with every API request (`{token}` is a value taken). *Header*: an API key or a token you already have; no request is made. *Test case*: the login page itself, a UI case that runs once per run before the others. "UI cases start from" adds such a case to a Request or Header sign-in, so UI cases can use it too.
- **Its cases, under it**: the chosen sign-in shows the cases that sign in with it in the list, each with its id, title and API or UI; a case with a fresh login says "fresh". A press opens the case in Cases. After seven it says how many more; a press shows all. The cross on a row takes that case out (it signs in as nobody), and **Undo** puts it back as it was. **+ Add a case** opens the cases that do not use it yet, with a search: a press adds one at once, and the window stays for the next. A case that used another sign-in moves to this one, and its row says which ("now Admin"). A UI case can be added only when the sign-in has a login page case, and that case itself never. In a narrow tab, where the list and the form are not side by side, the cases are below the form.
- **What goes in Git**: the lines as they will be written. A password is `$NAME`; its value is set in Secrets.
- A sign-in that cases use keeps its name and cannot be deleted: choose other cases first. One that is only in `tests/config.local.yaml` is shown and changed in that file.

Saving changes only the lines of that sign-in in `tests/config.yaml` (`signins-save.mjs`): comments, the environments and the other sign-ins stay byte for byte, the new text is read back, and a new problem in the project refuses the save. Adding or taking out a case saves that case the way Cases does.

**One sign-in for a run.** A sign-in with a `request` and a `ui_case` would sign in twice in a run that has API and UI cases, once for each, and an app that keeps one session per user ends the first when the second starts. So when all of this holds, the saved API cases send the cookies that the login page case left, and no sign-in request is sent:

- the sign-in has `request` and `ui_case`, and everything in `take` is a `cookie.<name>`;
- the run has the login page case itself, or a UI case that signs in with it (`login: saved`);
- the run has an API case that signs in with it (`login: saved`).

The login page case then runs once, before the first case. The result of such an API case says `via: <the login page case>`. If that case does not pass, the API cases are `blocked` by it, as the UI cases are. A cookie that the page did not leave is an error that names it. Everything else is as before: a run with API cases only sends the request once, a `take` from the body or a header keeps request and page apart, and `login: fresh` always signs in by itself (an API case with its request, a UI case with the login page case), which in a one-session app ends the shared session. So in a run that shares a login, the cases with a fresh login of that sign-in run after the cases that share it (unless one of those needs it). A case whose own script logs in as that user, such as a test of the login request, gets `signed_in_as` with `login: fresh` for the same reason: that is how the run knows to keep it for the end.

Not there yet: trying a sign-in from the view, keeping one between runs, cookies typed by hand, and signing in by hand in a browser.

## Secrets

Files, results and agents have only the name, `$NAME`. A person sets the value in the Secrets view (the last one): Set, Replace, Remove and "New secret".

- Kept in the Mac's Keychain: service `workdeck-tests:<folder name>:<8 letters from a hash of the folder's real path>`, account `NAME` (all environments) or `NAME@environment`. A run takes the environment variable `NAME` first, then the one for its environment, then the one for all. A run started in a terminal can have other environment variables than the app.
- Two folders with one name do not share values, and a moved or copied folder starts with none. An entry under the old service (`workdeck-tests:<folder name>`) is not used until "Use it here" is pressed.
- A value goes from the screen to `secrets-cli.mjs` once, over a local address with a one-time word, and from there to `security -i` on standard input: never an argument of a program, never a file. It is read back and compared. Line breaks are refused.
- Outside the project, `data/my-tests-secrets/` keeps names, dates, the fields marked "not a secret" and the "ask before a run" choice. No values. `TESTS_SECRETS_DATA` changes the folder.
- "Ask me before each run that uses it" is off for `local` and suggested for other environments. When it is on, the tab asks first, and a run from a terminal stops before anything is sent.
- The Overview shows a plain password, token or key found in `config.yaml` or a case, with "Move to Secrets". A value that was committed must be changed too.
- These are guard rails: a program running under your account, a test script among them, can read what you can.

## Startup

Optional. A project without `start:` works exactly as before: no line, count, banner or field anywhere says anything about startup. With steps, a run first starts what the tests need, waits until each is ready, and afterwards keeps or stops it.

```yaml
environments:
  local:
    ui: http://localhost:3000
    api: http://localhost:8080
    after_run: keep            # keep (default) or stop
    start:                     # in order; each waits until the one above is ready
      - name: Database         # letters, digits, spaces and . _ - ; at most 40; unique in the environment
        service: docker compose up db     # keeps running. Exactly one of service or task
        ready: port 5432       # services only: "port N", an http(s) address, or "text <words in its output>"
      - name: Test data
        task: npm run db:seed  # runs and ends; ready when it ends with code 0
        in: backend            # a folder inside the project (not through a link that leaves it)
      - name: Backend
        service: npm run dev
        in: backend
        env: { JWT_KEY: $JWT_KEY }        # $NAME is a secret
        ready: http://localhost:8080/health
        wait: 60               # seconds, default 60
      - name: Frontend
        service: npm run dev
        in: frontend
        ready: http://localhost:3000
        for: ui                # api or ui: only for those cases
```

`tests/config.local.yaml` may change `after_run` and the settings of a step (matched by name) or add steps. `check` reports every mistake with its file and step.

The rules:

- Order of a run: secrets and safety checks, permission, a look at what already answers, the rest one by one, sign-ins, cases, then `after_run`. An environment with `run: never` starts nothing, and nothing is sent to it.
- A service whose ready check already answers is used as it is ("was running") and never stopped or restarted. A task runs in every run. Only the steps the chosen cases need run (`for`).
- Permission: a command runs only after a person allowed it in the Tests tab. It is remembered in `data/my-tests-startup/` for exactly this folder, environment, name, kind, command, folder and env. Any change asks again, also one through `config.local.yaml`. No command of `tests.mjs` can allow: the tab sends what it showed to `startup-allow.mjs` over a local address with a one-time word. The runner checks again and starts exactly what was allowed. The question shows a command as it is; line breaks and invisible characters are written as codes.
- Ready checks. An address: one GET without a body, redirects not followed, 1.5 s at most; any answer below 500 counts as ready. A port: a connection to 127.0.0.1 or ::1, nothing is sent. A text: the words in the step's output (such a service is never "was running").
- A port that is open but does not pass the address check before the start: the step fails and names the program (from `lsof`). Tests leaves it alone.
- If a step fails: later steps do not start, no case runs, none counts as failed, earlier results stay, and the exit code is 2. The run is saved with `cases: []`, `startup` and `not_begun`. What this run had started is stopped, unless `after_run: keep` is written in the file. A step that is not ready in time is stopped too.
- A keeper (`startup-keeper.mjs`, one per project and environment) holds the services, so they outlive the run. Each command is `/bin/sh -c` in its own process group. Tests stops only what it started: the whole group, after checking the process number and its start time. Never by name or port.
- Kept services stop with Stop, or when Herdr closes (the keeper watches the app). A start from a terminal belongs to Herdr while Herdr is open, else to the shell that ran it. A keeper that was killed leaves `state.json`: the next `startup stop` or start stops what it left, each process checked. A run that is killed while a step starts: the keeper stops that step.
- Output goes line by line into `logs/<name>.log` with secret values as dots, also in other forms such as base64. A file is cut at 1 MB (the older half goes); the output of the start before is kept as `.1`. A secret reaches the command as an environment variable, never as an argument.
- A signal to `run` or `startup start` stops the step that is starting, then exits with 130, 143 or 129 as before. With `after_run: stop`, what the run started is stopped too.

The commands. None of them can allow a command.

- `startup [--env local] [--json]`: the steps with their state and `allowed`, and whether the environment's addresses answer (`Address  ui  http://localhost:3000  answers`). Starts nothing. Exit 0, also with no steps.
- `startup find [--json]`: commands found in `package.json` scripts and compose files, in the project's folder and one or two folders deep, each with a suggested `ready`. Only reads.
- `startup start [--env local] [--for api|ui] [--step <name>] [--wait <seconds>]`: starts without tests. Exit 2 when permission is needed or a step fails.
- `startup stop [--env local] [--step <name>]`: stops what Tests started. Exit 0, also when nothing ran.
- `startup output <name> [--env local] [--lines 40]`: the last lines of a step. Exit 0 for a step that never ran; 2 for an unknown name.
- `run` starts the steps by itself; `run --no-start` leaves them out and tests what is there. The tab offers the same as "Run without startup".
- `state` and a saved run have `startup: { steps: [{ name, kind, state, seconds, message }] }` only when there are steps. States: `was_running`, `running`, `finished`, `starting`, `waiting`, `not_needed`, `not_allowed`, `failed`, `off`. `state` sends no request; `state --brief` adds one `line` (how many steps, how many need permission).

The view: the steps top to bottom with their state, "Try it" (start without tests), "+ Add" (by hand, or from what `startup find` found), and "After a run". The form of a step saves into `tests/config.yaml` and keeps comments (`startup-save.mjs`); a step of `config.local.yaml` is shown but changed in that file. With no step the view says it is optional. Runs shows "Getting ready" at the head of a run, and a run that did not begin.

Limits: permission is a guard rail, as a program under your account could write the file that remembers it. A service that puts itself in another process group or session can escape a stop. `text` checks see only what the command prints. "Was running" trusts whatever answers at the address. Results are kept by folder name, so two projects with one name share the Runs list (as before).

`TESTS_STARTUP_DATA` changes the data folder; `TESTS_KEEPER_IDLE` (ms) how long an idle keeper stays.

## The project's files

- `tests/config.yaml`: environments (`ui`, `api`, `apis`, `run: never`) and sign-ins. Git holds it; no secrets in it.
- `tests/config.local.yaml`: optional, the same shape, overrides the shared file on this computer. Git ignores it.
- `tests/cases/<feature>.yaml`: one file per feature, with its cases.
- `tests/api/*.js`: k6 scripts, one per feature; each exports `cases({ "ID": ({ me, data, given }) => {...} })`.
- `tests/lib/case.js`: the helper the k6 scripts import (copied by `init`).
- `tests/lib/ui.js`: the helper the Playwright tests import (copied by `init`): `setupCase`, `expectEqual`, `expectVisible`, `saveSignIn`, `DATA`, `UI`, `API`.
- `tests/ui/*.spec.js` and `playwright.config.js`: the Playwright tests; each test's title starts with its case id. Tests never installs Playwright by itself (see below).

## Rules that matter

- A secret is `$NAME`. It is read from the environment variable `NAME`, else from the Keychain (see "Secrets"). A missing secret stops the run before the first request and names only the secret; `run --skip-missing` runs the other cases instead.
- Secret values, tokens and cookie values are replaced by dots in every result and line of output.
- An environment with `run: never` is never run, and neither is one that shares a host with it. This is checked before the first request.
- Random values come from a seed per case per run. The results keep the seed and the values; `--same-values <run>` repeats them.
- A case needed with `run: once` runs once per run; `run: every` runs again for each case that needs it. A case whose needed case did not pass is `blocked`, and says which case caused it. A cycle is reported by `check`, including one through a sign-in: a ui case signed in with a sign-in counts as needing that sign-in's `ui_case`.
- A sign-in needs at least one of `request`, `send` or `ui_case`. `take` reads `body.<path>`, `header.<name>` or `cookie.<name>` (from Set-Cookie). A sign-in with only `send` (for example `X-Api-Key: $DELIVERY_KEY`) makes no request.
- A case may have `rows:` (a list of maps) beside `data`: it runs once per row, the row values are added to the data, and it passes only when every row passes. A case with rows cannot give values to another case with `take`.
- `config.local.yaml` may not change an environment that `config.yaml` marks `run: never`. Hosts are compared without a trailing dot.
- `--grep` for Playwright matches the whole case id (`ORD-1` does not match `ORD-10`); the id is escaped.
- A ui case that a sign-in uses always writes its storage state, also when it ran as an ordinary needed case.
- `--same-values <run>` keeps each value by place (`ORD-004>ORD-001` for a needed `every` case), so a repeated run gives every place its own values again.
- Seeds are 16 hex characters (64 bits); a random email has a 10-character random tail (about 51 bits).
- Hiding: every known secret value, token and cookie value is replaced by dots, also in its URL-encoded, JSON-escaped and base64 forms. Storage values shorter than 8 characters are not remembered; strings inside JSON values are. Only free text is hidden in a result (titles, messages, checks, data, given values, addresses); status, ids, causes, seeds, commit, and counts are never changed.
- In `tests/lib/case.js`, an undefined expected value is an error that names the check; objects are compared without regard to key order.
- A YAML key `__proto__` is refused with its line number.
- A case with no checks is `error`, never `passed`.
- Results go to `data/workdeck-tests/<project>/` in the Herdr folder (`TESTS_DATA` or `--data` changes it), one JSON file per run.
- A failed ui case keeps its evidence in a folder beside the run's JSON (`<run>/<place>.png`); it is never written into the project.
- `TESTS_K6` names the k6 program (default `k6` on the PATH; Setup check has a row for it). Nothing is installed.

## Which Playwright runs

`playwright.mjs` answers this for the runner, the Tests tab and the space's page. It reads files and runs nothing of a project.

1. The project's own `@playwright/test`, also one hoisted to the top of its workspace.
2. Else the one installed for the whole computer: in `npm root -g` of the Node that runs, or the global folders of pnpm, yarn and bun. It runs with `NODE_PATH` set for that program only. Node ignores `NODE_PATH` for ES modules, so a project with `"type": "module"` in the nearest `package.json`, or `.mjs`/`.mts` specs or config, needs its own.
3. Else UI cases can't run; the message gives the command.

The Chromium build comes from `playwright-core/browsers.json`: the headless shell, or full Chromium with `headless: false` or `channel: "chromium"` in the config. It is looked for in `PLAYWRIGHT_BROWSERS_PATH`, else `~/Library/Caches/ms-playwright` (Linux: `~/.cache/ms-playwright`). A config with another `channel`, or only Firefox or WebKit, is left alone.

The answer of `npm root -g` is kept for 10 minutes in `data/workdeck-tests/npm-root.json`. npm prints `***` for parts of a path that look like a token; then the `lib/node_modules` beside Node is used. `TESTS_GLOBAL_ROOTS` (a path list, empty for none) replaces the global folders, for tests.

`node tests.mjs playwright [--project <folder>]` prints it: `show` (false without tests or UI cases), `state` (`project`, `global`, `unusable`, `missing`), `ready`, `fix` (`add`, `download`), `why`, and the commands per package manager.

The "Add Playwright" and "Download Chromium" window (`add-window.js`, words in `add-model.js`) shows the command, why that package manager (the lock file, also of the workspace above), what it changes and how to undo it. Only "Run in a terminal tab" runs it, in the project's folder.

On the space's page a part says which one is used. It is drawn only when the folder has `tests/config.yaml` and a UI case, the space is on this computer and Tests is not turned off in Setup check. It looks again when the page opens, when the window comes back, when Git's state changes and when an install it started ends; it does not poll.

## Files

| File | What |
|---|---|
| `tests.sh` | The command as one path, for people and agents: `sh tests.sh state --brief` (runs `tests.mjs` through `node.sh`). The end-to-end test agents that use it are in [agents/](agents/README.md) |
| `agents/connect.mjs` | Adds those agents to OpenCode, Kilo and Claude Code, and takes them out again |
| `agents/build.mjs` | Makes the agent files of each tool from `agents/roles/` |
| `tests.mjs` | The command: init, check, list, run, and what the screen calls |
| `yaml.mjs` | Reads the small part of YAML the files use (a map in `{ }` on one line only as the value of a key); refuses the rest with the line number |
| `config.mjs` | Reads and checks the config, the case files and the scripts, all problems at once |
| `order.mjs` | Which cases run, and in which order, with what they need |
| `data.mjs` | Random values from a seed |
| `secrets.mjs` | Gets secrets by name; hides them in text, data and results |
| `keychain.mjs` | The Keychain through `security`: look up, read, add, remove |
| `secrets-cli.mjs` | What the screen calls to list, save, remove and move secrets |
| `secrets-store.mjs`, `secrets-uses.mjs`, `secrets-list.mjs` | What is kept outside the project; where each name is used; the rows of the view |
| `secrets-find.mjs`, `secrets-lines.mjs`, `secrets-write.mjs` | Plain passwords in the files; the lines a new secret adds; writing them |
| `secret-model.js`, `secret-input.js` | The logic of the view with nothing drawn; the hidden field |
| `secrets-view.js`, `secrets-dialogs.js`, `secrets-actions.js` | The Secrets view, its questions, and what it does |
| `startup.mjs` | Startup for a run: permission, which steps are needed, ready checks, starting through the keeper, stopping, and the list with states |
| `startup-keeper.mjs`, `startup-proc.mjs` | The process that holds the services and writes their output; telling a process by number and start time, and stopping its group |
| `startup-cli.mjs`, `startup-find.mjs`, `startup-save.mjs` | The `startup` commands; commands found in a project; writing the steps into `tests/config.yaml` |
| `startup-allow.mjs` | The only way to allow a command: one request from the tab |
| `startup-model.js` | The logic of the view with nothing drawn: form and file, words of a state and a failure, the question |
| `menu-place.js` | Where a menu of the tab stands: under the control that opens it and in line with it, inside the tab |
| `startup-view.js`, `startup-dialogs.js`, `startup-actions.js` | The Startup view and what it adds to Runs; its questions; what it does |
| `startup-fixtures.mjs` | For the startup tests: a made-up project with tiny servers |
| `signins-save.mjs` | The sign-ins with the cases that use each; writing one sign-in into `tests/config.yaml`; adding a case to one and taking it out |
| `signin-model.js` | The logic of the Sign-ins view with nothing drawn: form and file, mistakes in words, the lines for Git, which cases can be added to a sign-in |
| `signins-view.js`, `signins-dialogs.js`, `signins-actions.js` | The Sign-ins view; "Add a case" and the question before removing; what it does |
| `fake-security.mjs` | A stand-in for `security`, for the tests |
| `playwright.mjs` | Which Playwright and Chromium a project uses, and what would add either |
| `add-window.js`, `add-model.js` | The window that adds Playwright or downloads Chromium |
| `run.mjs` | The safety check, sign-ins, running k6 and Playwright, the results and the output of each case |
| `output.mjs`, `output-model.js` | The output of a case as text (from k6, from Playwright's report), where in the test file it happened, keeping and reading the files; with nothing drawn: which lines are errors, the part around the first, search, wrapping, cutting, the times of a step's lines |
| `why-model.js`, `why.mjs` | "What happened" in words: the kind, headline, sentence and what to try, for a case, a startup step and a run that ended early; the `why` command and the last run in which a case passed |
| `ended.mjs` | Keeps a run whose runner went away without a result as one that ended early |
| `send-model.js`, `sent.mjs` | The text for an agent, the groups by first error, the agents to choose from, the words of the mark; remembering what was sent, and what passed and changed since |
| `why-view.js`, `output-window.js`, `send-actions.js` | The "What happened" box, the mark of what was sent and the output of a case; the "Whole output" window; what they do (reading outputs, copying, the question which agent, sending) |
| `results.mjs` | Where results go; earlier runs; the commit and branch |
| `lib/case.js` | The k6 helper: `cases`, `expect`, `give`, `API` |
| `lib/ui.js` | The Playwright helper: records checks (`checks.json`), keeps evidence for a failed ui case (screenshot, page, failed API requests, console errors) |
| `*.test.mjs` | Unit tests with `node:test`; `run.e2e.test.mjs` uses real k6 and two local servers (skipped without k6); `run.why.e2e.test.mjs` runs failing cases with real k6 and checks the kept outputs, `why` and that secrets are dots (skipped without k6); `run.playwright.test.mjs` uses a fake Playwright; `run.ui.e2e.test.mjs` uses the real one when `TESTS_PLAYWRIGHT_DEMO` names a folder with it installed (skipped with a message otherwise) |
| `mod.json`, `main.js` | The Tests tab: one per space; its state, loading, saving, running |
| `list-view.js`, `editor-view.js`, `script-view.js` | The three columns: cases, the case, its script |
| `ui.js`, `dialogs.js`, `icons/` | Shared parts of the view, the questions, icons |
| `model.js`, `checks.js` | The logic of the screen with nothing drawn (tested in `model.test.mjs`) |
| `runs.mjs` | Earlier runs: short summaries, one run, removing old ones |
| `overview-view.js`, `overview-model.js` | The Overview and its logic |
| `runs-view.js`, `runs-actions.js`, `runs-model.js` | The Runs view, what it does, and its logic |
| `state.mjs` | Everything the screen shows, in one answer; sends no request and reads no secret |
| `save.mjs` | Saves, adds and removes a case; changes only its own lines in the file |
| `fingerprint.mjs` | Whether a case still is what its script was confirmed for |
| `code.js` | Colours the script and finds the case's part in it |
| `api.js`, `node.sh` | Calls `tests.mjs`; starts, watches and stops a run |

Tests: `node --test *.test.mjs`

## For the screen: state, save and the events

Every command below prints one JSON object (except `run --events`, see the end). A folder with no `tests/config.yaml` gives `{ "empty": true }`.

### `node tests.mjs state [--data <folder>]`

Reads the files, the results and the tools. It sends no request and reads no secret (the Keychain is not called). Example (cut to one environment, one feature and one case; the real answer has all of them, and every field is always present):

```json
{
  "empty": false,
  "project": "shop",
  "folder": "/path/to/shop",
  "results": "/path/to/data/workdeck-tests/shop",
  "problems": [],
  "environments": [
    { "name": "local", "ui": "http://localhost:13000", "api": "http://localhost:18080", "apis": { "payments": "http://localhost:18080/v2" }, "run": "always", "allowed": true, "why": null },
    { "name": "production", "ui": "https://shop.example.com", "api": "https://api.example.com", "apis": {}, "run": "never", "allowed": false, "why": "production is marked run: never" }
  ],
  "sign_ins": ["customer"],
  "features": [ { "feature": "Orders", "file": "tests/cases/orders.yaml", "sha": "fd2c...", "cases": 8 } ],
  "cases": [
    {
      "id": "ORD-002", "title": "Refuse an order over ten items", "description": null,
      "feature": "Orders", "file": "tests/cases/orders.yaml", "type": "api",
      "signed_in_as": "customer", "login": "saved",
      "needs": [ { "case": "PRD-001", "take": "product_id", "run": "once" } ],
      "data": { "name": "random full_name", "qty": 99 }, "rows": null,
      "steps": [],
      "script": { "path": "tests/api/orders.js", "text": "...the script, at most 200 KB...", "truncated": false },
      "confirmation": "unconfirmed",
      "last": { "status": "passed", "run": "2026-12-31T04-11-45-585Z_local_ff8c.json", "when": "2026-12-31T04:11:45.585Z", "duration_ms": 22, "cause": null, "message": null, "failed_checks": [] }
    }
  ],
  "tools": { "k6": true, "playwright": true }
}
```

- `project`, `folder`: the name and the folder. `results`: where the run files and `confirmed.json` are.
- `problems`: the same list `check` prints (`file`, `message`).
- `environments`: every environment; `allowed` and `why` say whether a run may use it and why not (`safety`).
- `sign_ins`: only the names. Never a secret or its value.
- `features`: the file of each feature with the sha-256 of its text (the screen sends it back as `seen`).
- `cases`: every case with what the editor needs. `edit` is the case exactly as its file has it (no defaults, no empty values added): change it and send it back as `next` to `save`. `state --brief` leaves the script texts out (`text` is `null`), for a screen that reads the scripts itself. `script` is the k6 file for an api case, or the Playwright spec that holds the case's id for a ui case (`null` when none); `text` is `null` when the file is not there, and cut to 200 KB with `truncated: true`.
- `confirmation`: `matches` (the steps, data, rows, needs, type and script are the ones confirmed), `changed` (confirmed, but they differ now), `unconfirmed` (never confirmed, or `confirmed.json` is damaged). The title and the description are not part of it.
- `tools`: the programs a run of the case uses (`k6`, `playwright`), the needed cases and the signing ui case included.
- `last`: the newest run that has the case: `status`, `run` (file name), `when`, `duration_ms`, `cause` (for a blocked case), `message`, and `failed_checks` (`name`, `expected`, `actual`).
- `tools`: `k6` (the program answers `version`) and `playwright` (one of the project or of the computer can run, with its browser). With a UI case there is also `ui` (`state`, `fix`, `version`, `why`) and `playwrightWhy`, the sentence shown when it can't.

### The saving commands

Each reads one JSON object, given in quotes after the command or on standard input, and prints one result (`confirm` also takes just the id). Only the lines of the case that changes are written; the comments, blank lines, the other cases and the line ends stay byte for byte. The new text is read back and checked with the project's own checks first (a new problem refuses the save). Written through a temporary file and a rename. `config.local.yaml` is never written.

| Command | Input | Result |
|---|---|---|
| `save` | `{ "file": "orders.yaml" (or "tests/cases/orders.yaml"), "id": "ORD-1", "seen": "<sha of the file when read>", "next": { ...the whole case... } }` | `{ ok, sha, messages }` |
| `add` | `{ "file", "seen", "after": "<case id, or omit for the end>", "next" }` | `{ ok, sha, messages }` |
| `remove` | `{ "file", "id", "seen" }` | `{ ok, sha, messages }` |
| `new-feature` | `{ "file": "shop.yaml", "feature": "Shop: new", "next": { ...its first case... } }` | `{ ok, sha, messages }` (a file with no case is refused) |
| `confirm` | `{ "id": "ORD-1" }` | `{ ok, fingerprint, kept }`: the fingerprint of the case as it is in the files now, kept in `confirmed.json` |
| `sign-ins` | | `{ ok, seen, files, sign_ins, nobody }`: each sign-in with `name`, `edit` (as `tests/config.yaml` alone has it, `null` when only the local file has it), `shown` (what a run uses), `local`, `secrets` (names) and `cases` (`id`, `title`, `type`, `login`, `file`); `nobody`: the cases without one; `seen`: the sha of `tests/config.yaml`; `files`: the sha of each case file. Only what the files say: a secret is its `$NAME` |
| `signin-save` | `{ "seen", "name": "customer", "was": "<its name until now, or omit for a new one>", "next": { request, body, take, send, ui_case } }`; `"next": null` removes it | `{ ok, sha, messages }`. A sign-in that cases use keeps its name and is not removed |
| `signin-use` | `{ "name": "customer", "use": ["ORD-2", "ORD-3"], "drop": ["ORD-9"], "fresh": ["ORD-3"], "seen": { "<case file>": "<sha>" } }` | `{ ok, done, files, messages }`: the cases in `use` sign in as `name` from now on (those also in `fresh` with `login: fresh`), those in `drop` as nobody. Refused as a whole for an unknown case or a changed file; else the first case that cannot be saved stops it, and `done` says which were |

A failed save answers `{ ok: false, reason, messages }`: `changed` (the file was edited since `seen`: load it again and choose), `invalid` (the text would not be read back as asked, or the project would get a new problem; the file is not touched), or `missing` (no such file or case). `messages` lists the reasons, and the comments that a change removed.

### Earlier runs

| Command | Input | Result |
|---|---|---|
| `runs` | | `{ ok, results, runs }`: a short summary of every run, newest first (`file`, `started`, `environment`, `duration_ms`, `counts`, `total`, `what`, `commit`, `branch`, `uncommitted`, `ids`). Kept in `runs.cache` so each file is read once |
| `run-detail <file>` | | `{ ok, run, context }`: the run file; a screenshot is `{ path, width, height }`; each `output` (of the run, a case, a row) has `path`, the file to read; a case that did not pass has `before` (`{ file, started }` of the last run in which it passed) when there is one; `context.startup` says whether the environment has startup steps |
| `ended <folder of a run> --env <name>` | | `{ ok, file }`: keeps a run that left events and no result as one that ended early (see "When something does not pass") |
| `sent` | | `{ ok, marks }`: what was sent to an agent, newest first, each with `passed` and `changed` |
| `sent-add` | `{ "ids": ["ORD-006"], "run": "<file>", "mode": "explain" or "fix", "agent": { name, program, tab, tab_name, pane, address } or null }` | `{ ok, marks }` |
| `remove-runs` | `{ "dry": true, "keep": 20 }` then `{ "files": [...] }` | `{ ok, files }` then `{ ok, removed }`. Only plain files named like a run, in the results folder, and their picture folders |

A run file also has `selection` (`ids`, `feature`, `failed`) and, for each case, its `steps` as they were. Each case has `at` (when it began), `where` (`file:line` in the test file, when known) and `output` (`{ file, lines, cut, first, errors }`: the kept file from the outputs folder, how many lines, whether it was cut, the number of its first error line and its first 12 error lines); the run has `output` for `run.log`. A run the runner stopped has `stopped` (`{ message, done, total }`), one kept afterwards has `ended_early`; in `runs` both have `ended: true`. In `state`, the `last` of a case that did not pass has `kind` and `headline`.

### `node tests.mjs run ... --events`

Without `--events` nothing changes. With it, one JSON line per event as it happens:

```json
{"event":"start","total":3,"order":["PRD-001","ORD-001","ORD-002"]}
{"event":"case","id":"PRD-001","state":"running","ms":0}
{"event":"case","id":"PRD-001","state":"passed","ms":22}
{"event":"case","id":"ORD-001","state":"failed","ms":46}
{"event":"end","code":1,"file":"/path/to/data/workdeck-tests/shop/2026-12-31T04-11-45-585Z_local_ff8c.json"}
```

With startup steps there are also `{"event":"startup","steps":[...]}` lines (each step with its state; `since` and `wait` while it starts), and `end` has `permission: [names]` when commands wait for the person. `startup start --events` writes the same lines.

`state` is `running`, `passed`, `failed`, `blocked` or `error` (the same words as the results). A case needed with `run: once` is reported under its own id; a case needed with `run: every` is not (it runs again inside the case that needs it). The example lines are illustrative, not a real run. `end` has the exit code and the result file (`null` when nothing ran); with exit code 2 it also has `message`, the reason. Secrets are hidden as everywhere else.
