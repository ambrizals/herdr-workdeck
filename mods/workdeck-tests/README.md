# Tests

Runs a project's tests from `tests/`: API cases with k6, UI cases with Playwright. There are two parts: the command and the files it reads (below), and the Tests tab (see "The window").

```
node tests.mjs init                          # copies tests/lib/case.js, makes a sample config, ignores config.local.yaml
node tests.mjs check                         # reads and checks every file; lists all problems
node tests.mjs list [--json]                 # the cases, by feature
node tests.mjs run [--env local] [--feature orders] [--case ORD-004] [--failed] [--same-values <run>] [--json]
```

Exit codes: 0 all passed, 1 something failed, was blocked or errored, 2 nothing could run (bad files, unknown or refused environment, no k6, nothing selected). `check` exits 1 when it finds problems. A signal stops the run at once, after stopping its running child: SIGINT exits 130, SIGTERM 143, SIGHUP 129; the private folder is deleted.

## The window

"Tests" in the + menu or the command palette (`workdeck-topbar.tests`) opens the tab for the space's folder. The top bar (`workdeck-topbar/tests-bar.js`) shows the environment and the run buttons; the tab tells it what to show through the shared value `workdeck-tests.top`. A run is a separate process (`run --events`): closing the tab stops it, and when the app quits or is killed the run notices that its parent is gone and stops itself.

The views, remembered per space:

- Overview (first): cases, passed, failed (blocked and error named), needs update; each feature with its bar and a run button; what needs attention; the last 12 runs.
- Cases: the list, the editor of one case and its script, with the case's part marked.
- Runs: earlier runs and one run (cases, steps, checks, values, what a failed UI case saw), following a run live; run again, run what did not pass, run with the same values, add made-up values to the list, remove old runs.

A project with no case yet starts in Cases.

For driving the tab from a script: `workdeck-tests.do:<space>:press:<id>` presses an element, `workdeck-tests.do:<space>:type:<field>:<text>` types in a field.

## The project's files

- `tests/config.yaml`: environments (`ui`, `api`, `apis`, `run: never`) and sign-ins. Git holds it; no secrets in it.
- `tests/config.local.yaml`: optional, the same shape, overrides the shared file on this computer. Git ignores it.
- `tests/cases/<feature>.yaml`: one file per feature, with its cases.
- `tests/api/*.js`: k6 scripts, one per feature; each exports `cases({ "ID": ({ me, data, given }) => {...} })`.
- `tests/lib/case.js`: the helper the k6 scripts import (copied by `init`).
- `tests/lib/ui.js`: the helper the Playwright tests import (copied by `init`): `setupCase`, `expectEqual`, `expectVisible`, `saveSignIn`, `DATA`, `UI`, `API`.
- `tests/ui/*.spec.js` and `playwright.config.js`: the Playwright tests; each test's title starts with its case id. The project installs Playwright, never the tests.

## Rules that matter

- A secret is `$NAME`. It is read from the environment variable `NAME`, else from the Keychain (service `workdeck-tests:<project folder>`, account `NAME`). `TESTS_KEYCHAIN` names another program to read it (tests use a fake one). A missing secret stops the run before the first request and names only the secret.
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
- `TESTS_K6` names the k6 program (default `k6` on the PATH). A ui case needs `node_modules/.bin/playwright` in the project; nothing is installed.

## Files

| File | What |
|---|---|
| `tests.mjs` | The command: init, check, list, run, and what the screen calls |
| `yaml.mjs` | Reads the small part of YAML the files use; refuses the rest with the line number |
| `config.mjs` | Reads and checks the config, the case files and the scripts, all problems at once |
| `order.mjs` | Which cases run, and in which order, with what they need |
| `data.mjs` | Random values from a seed |
| `secrets.mjs` | Gets secrets by name; hides them in text, data and results |
| `run.mjs` | The safety check, sign-ins, running k6 and Playwright, the results |
| `results.mjs` | Where results go; earlier runs; the commit and branch |
| `lib/case.js` | The k6 helper: `cases`, `expect`, `give`, `API` |
| `lib/ui.js` | The Playwright helper: records checks (`checks.json`), keeps evidence for a failed ui case (screenshot, page, failed API requests, console errors) |
| `*.test.mjs` | Unit tests with `node:test`; `run.e2e.test.mjs` uses real k6 and two local servers (skipped without k6); `run.playwright.test.mjs` uses a fake Playwright; `run.ui.e2e.test.mjs` uses the real one when `TESTS_PLAYWRIGHT_DEMO` names a folder with it installed (skipped with a message otherwise) |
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
- `tools`: `k6` (the program answers `version`) and `playwright` (`node_modules/.bin/playwright` exists).

### The saving commands

Each reads one JSON object on standard input and prints one result. Only the lines of the case that changes are written; the comments, blank lines, the other cases and the line ends stay byte for byte. The new text is read back and checked with the project's own checks first (a new problem refuses the save). Written through a temporary file and a rename. `config.local.yaml` is never written.

| Command | Input | Result |
|---|---|---|
| `save` | `{ "file": "orders.yaml" (or "tests/cases/orders.yaml"), "id": "ORD-1", "seen": "<sha of the file when read>", "next": { ...the whole case... } }` | `{ ok, sha, messages }` |
| `add` | `{ "file", "seen", "after": "<case id, or omit for the end>", "next" }` | `{ ok, sha, messages }` |
| `remove` | `{ "file", "id", "seen" }` | `{ ok, sha, messages }` |
| `new-feature` | `{ "file": "shop.yaml", "feature": "Shop: new", "next": { ...its first case... } }` | `{ ok, sha, messages }` (a file with no case is refused) |
| `confirm` | `{ "id": "ORD-1" }` | `{ ok, fingerprint, kept }`: the fingerprint of the case as it is in the files now, kept in `confirmed.json` |

A failed save answers `{ ok: false, reason, messages }`: `changed` (the file was edited since `seen`: load it again and choose), `invalid` (the text would not be read back as asked, or the project would get a new problem; the file is not touched), or `missing` (no such file or case). `messages` lists the reasons, and the comments that a change removed.

### Earlier runs

| Command | Input | Result |
|---|---|---|
| `runs` | | `{ ok, results, runs }`: a short summary of every run, newest first (`file`, `started`, `environment`, `duration_ms`, `counts`, `total`, `what`, `commit`, `branch`, `uncommitted`, `ids`). Kept in `runs.cache` so each file is read once |
| `run-detail <file>` | | `{ ok, run }`: the run file; a screenshot is `{ path, width, height }` |
| `remove-runs` | `{ "dry": true, "keep": 20 }` then `{ "files": [...] }` | `{ ok, files }` then `{ ok, removed }`. Only plain files named like a run, in the results folder, and their picture folders |

A run file also has `selection` (`ids`, `feature`, `failed`) and, for each case, its `steps` as they were.

### `node tests.mjs run ... --events`

Without `--events` nothing changes. With it, one JSON line per event as it happens:

```json
{"event":"start","total":3,"order":["PRD-001","ORD-001","ORD-002"]}
{"event":"case","id":"PRD-001","state":"running","ms":0}
{"event":"case","id":"PRD-001","state":"passed","ms":22}
{"event":"case","id":"ORD-001","state":"failed","ms":46}
{"event":"end","code":1,"file":"/path/to/data/workdeck-tests/shop/2026-12-31T04-11-45-585Z_local_ff8c.json"}
```

`state` is `running`, `passed`, `failed`, `blocked` or `error` (the same words as the results). A case needed with `run: once` is reported under its own id; a case needed with `run: every` is not (it runs again inside the case that needs it). The example lines are illustrative, not a real run. `end` has the exit code and the result file (`null` when nothing ran); with exit code 2 it also has `message`, the reason. Secrets are hidden as everywhere else.
