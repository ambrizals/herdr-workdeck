# End-to-end test agents

Three agents for Claude Code, OpenCode and Kilo Code that work with [Tests](../README.md): test cases kept in files, API cases run with k6 and UI cases with Playwright. Say "test the checkout" and you get the right cases, written and run.

| Agent | What it does |
|---|---|
| `e2e` | Plans and leads. Looks at what is there, has the gaps found, proposes what must be started first, **asks you** which cases and startup steps to add, has them written, runs them, reports. Works as your main agent or called by another agent. |
| `e2e-scope` | Read only. Compares routes, pages, API or a branch's changes with the existing cases, and suggests a few new ones with their risk and source lines. |
| `e2e-writer` | Writes and runs only the cases (and startup steps) you agreed to, shows that each can fail, and reports where the app is wrong. |

## Before you start

The agents run Tests as one command, `sh "<the Tests mod>/tests.sh" ...`.

- The Tests mod at `~/.config/herdr-app/mods/workdeck-tests/` (or `$HERDR_APP_HOME/mods/workdeck-tests/`). Without it the agents say so and stop.
- `k6` for API cases, Playwright in the project for UI cases. The agents never install anything without asking.

## Install

With the installer:

```sh
node connect.mjs                          # every tool found: opencode, kilo, claude
node connect.mjs claude                   # only one
node connect.mjs --project ~/code/shop    # into the project's own agent folders
node connect.mjs --allow-from build       # also let your agent "build" call e2e
node connect.mjs --undo                   # take it out again (with the same tools and --project)
```

It never replaces an agent of yours with the same name (then it installs nothing for that tool). A file it changes is first copied to `data/workdeck-tests/agents-bak/` in the Herdr folder.

By hand: copy all three files of one folder.

| Tool | From | For you | For one project |
|---|---|---|---|
| Claude Code | `claude/` | `~/.claude/agents/` | `.claude/agents/` |
| OpenCode | `opencode/` | `~/.config/opencode/agents/` | `.opencode/agents/` |
| Kilo Code | `kilo/` | `~/.config/kilo/agents/` | `.kilo/agents/` |

Start a new session afterwards. In Claude Code, a project's agents run their write limit only after you accept the folder's trust question.

## What to say

As your main agent (`claude --agent e2e`; in OpenCode and Kilo pick `e2e` with Tab):

- "test the checkout"
- "what is not tested in this branch?"
- "write a test that an empty cart is refused"
- "run the order tests"
- "why did the last run fail?"
- "set up what has to run before the tests"

## Startup

This is optional: if you start your app yourself, you don't need it, and the agents don't insist. A project can list in `tests/config.yaml` the commands a run starts first (database, test data, backend, frontend); see [Tests](../README.md). The agents propose steps from `startup find`, write only the ones you agree to, and start them only through Tests. **A new or changed command runs only after you allow it in Herdr: Tests, Startup.** The agents stop there and wait for you.

From another agent: "use the e2e agent to check the order pages", or `@e2e` where the tool has it. `e2e` cannot ask you when it was called: it returns a numbered list, and the calling agent asks you. Answer with the numbers.

### An agent that only calls the agents it lists

Add `e2e` to it (or use `--allow-from <agent>`):

- Claude Code (only matters when it is the main agent): in `tools:`, `Agent(reviewer, e2e)`.
- OpenCode, at the end of `permissions:`: `- action: subagent`, `resource: e2e`, `effect: allow` (old style: `e2e: allow` as the last line under `permission:` `task:`).
- Kilo: `e2e: allow` as the last line under `permission:` `task:`.

### Agents calling agents

`e2e` must have the answer of an agent it calls before it ends its turn.

- Claude Code: it calls `e2e-scope` and `e2e-writer` in the foreground where the tool allows that.
- Kilo: it calls them; a call waits for the answer unless background subagents are asked for.
- OpenCode runs a called agent in the background and wakes `e2e` with its answer. When your own agent called `e2e`, it does both roles itself.

In Claude Code and Kilo, when your agent calls `e2e`, and `e2e` calls the other two, that is two levels.

- Claude Code allows it by default (the limit is `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`).
- Kilo allows one level by default. To allow two: `"subagent_depth": 2` in `kilo.json`.

Without it `e2e` does the two roles itself, by the same rules. Nothing else changes.

## Choosing a model

The files name no model: each agent uses the one you use. To fix one, add a line to the installed file (the installer backs it up and replaces it on the next run), or set it in the tool's settings:

- Claude Code: `model: sonnet` (or `opus`, `haiku`) in the file.
- OpenCode: `model: provider/model` in the file, or `agents.e2e.model` in `opencode.json`.
- Kilo: `model: provider/model` in the file, or `agent.e2e.model` in `kilo.json`.

`e2e-scope` reads a lot and writes nothing, so a cheaper model can do. Give `e2e-writer` a strong one.

## What they may do, and not

They do: read the project, run the Tests commands, write in `tests/` (and `playwright.config.*` when it is missing), send real requests to the `local` environment.

They do not: use another environment unless you name it, or one marked `run: never`; read or ask for a password, or open `.env`; install anything without asking; commit or push; change the app's code; change a check to make it pass; allow a startup command; start or stop the app's servers except through Tests, kill a process or free a port.

How far each tool holds them to it:

| | OpenCode and Kilo | Claude Code |
|---|---|---|
| Writing | only `tests/` and `playwright.config.*`; `tests/config.yaml` asks; `config.local.yaml` never | a hook on Edit and Write does the same. Shell commands follow your own permission settings |
| Shell | only the Tests commands (and for `e2e` a few reading `git` commands); `init`, `save`, `remove` and another environment ask. `startup`, `startup find`, `output`, `start` and `stop` run without asking for `local` |  your own permission settings |
| `e2e-scope` | cannot edit or run anything | only Read, Grep and Glob |

These are guard rails, not a sandbox: a test script is a program, and running tests runs it. Your settings are added to these; `--auto` or a bypass mode answers the questions for you. Look at the changes in `tests/` before you commit them.

In Claude Code, to stop being asked for each Tests command, add to your `settings.json` (with your own home folder):

```json
{ "permissions": { "allow": [
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" state *)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" check)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" list)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" why *)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" why)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" secrets)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup --json)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup find)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup find --json)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup output *)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup start)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup start --env local)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup stop)",
  "Bash(sh \"/home/you/.config/herdr-app/mods/workdeck-tests/tests.sh\" startup stop --env local)"
] } }
```

The `startup` lines name the local environment only, so another one still asks. The one exception: `startup output *` also reads the output of another environment (it changes nothing).

## Files

| File | What |
|---|---|
| `roles/` | The one text of each role and the shared rules. Change these |
| `build.mjs` | Makes the files of each tool from `roles/`, with their permissions. `--check` says what is out of date |
| `claude/`, `opencode/`, `kilo/` | The ready files: `e2e.md`, `e2e-scope.md`, `e2e-writer.md` |
| `connect.mjs` | The installer |
| `agents.test.mjs` | The made files, permissions, the Claude write hook, the commands the texts name |
| `connect.test.mjs` | The installer, in made-up home folders |

## Tests

```sh
node --test *.test.mjs
AGENTS_DEMO=/path/to/a/demo/project node --test *.test.mjs   # also runs the texts' commands and examples there
```
