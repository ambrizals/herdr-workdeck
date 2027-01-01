# Workdeck

[![Tests](https://github.com/ambrizals/herdr-workdeck/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/ambrizals/herdr-workdeck/actions/workflows/tests.yml)

A [Herdr](https://herdr.dev) layout for running several coding agents (Claude Code, OpenCode, Kilo Code) side by side: projects and tabs on the left, the agent's name, context use and cost in the top bar, and Files, Git, PRs, Issues and an Inbox on the right.

![Workdeck](preview.png)

*Sample projects and balances.*

**[Watch the demo video](https://youtu.be/BWgkCG-6Hpo)**: three agents work on a made-up shop. They draw a design, a sketch and a data model with Workdeck's tools, build a checkout, and the Tests tab finds a bug and confirms the fix.

## Screenshots

All with made-up data.

### A space in its own window

Right-click a space and choose **Open in separate window**. It shows only that space, with the same tabs and the same running agents.

![A space in its own window](screenshots/separate-window.png)

### History

Under a space's tabs: its conversations with every agent, and closed terminals. This is one being read, with the agent's work folded into lines.

![Reading an earlier conversation](screenshots/history.png)

### Tabs with subagents

Each tab is a card. Its subagents are listed inside with status and time.

![Tabs with subagents](screenshots/subagents.png)

### Context and cost

The bar beside the title shows how full the agent's context is, what is left and what the session cost. Point at it, and a list of its subagents rolls down, each with its own context, cost, time and model. Click the purple sign to keep the list open, or a row to read that subagent.

![The usage bar with its list of subagents](screenshots/usage.png)

### Split windows

Split a tab, and each terminal gets its own title, usage bar **…** menu (split, zoom) and Close button. The right sidebar stays, with its tabs above it. A menu that a button opens stands right under that button; a right-click menu opens at the pointer.

![Three agents in one tab, with the Git panel](screenshots/split.png)

### Inbox

Questions and permission requests from every project, answered from the card.

![Inbox](screenshots/inbox.png)

### Files

Files open in a tab of their own, with changed lines highlighted.

![Files](screenshots/files.png)

### Git

Commit graph with search, changes and commit box. A change opens as a diff. Each commit shows how its checks went, and **View run** opens every job and step of the GitHub Actions run, with logs.

**PRs** follows the checks of your pull request while they run. Its tab in the top bar shows whether they run, failed or passed, and a message tells you when one fails.

![Git](screenshots/git.png)

### Database

Browse and edit SQLite, Postgres and MySQL. Edited cells are yellow and new rows green, and nothing is written until you press Save.

![Database](screenshots/database.png)

### Database diagram

How the tables are connected.

![Database diagram](screenshots/diagram.png)

### Drawings

Excalidraw drawings, kept as files in your project. You draw, or an agent does. This is the page itself; in Herdr its name and buttons are in the top bar.

![An order flow drawn in Excalidraw](screenshots/drawing.png)

### Diagrams

Detailed diagrams in draw.io: database designs, UML, data flow. An agent made this one from a list of tables.

![A shop database drawn in draw.io, with keys and relations](screenshots/drawio.png)

### Tests

API tests with k6 and UI tests with Playwright, from one list of cases kept in your project. Overview shows what passed and what needs attention.

![Overview of a project's tests](screenshots/tests-overview.png)

A case has its steps, test data and expected results, with its script beside it.

![A test case and its script](screenshots/tests-cases.png)

After a run you see expected and actual values, and for a UI test also the page and what it asked the API.

![A run with a failed UI test](screenshots/tests-runs.png)

**Sign-ins** are for everything behind a login. You set one up once (a login request, an API key, or the login page itself) and add the cases that use it: they are listed under it. One sign-in is shared by as many cases as you add: a run signs in once, and all of them start from it, API and UI cases alike when the app keeps its session in a cookie.

![Sign-ins: the cases of a sign-in listed under it, and its form](screenshots/tests-signins.png)

**Secrets** keeps test passwords and keys in the Keychain. Your files hold only the name, and so does what agents are given. How safe that is, and what it can't prevent, is explained behind **How safe is a value?**

![Names of secrets, where they are used, and which one is missing](screenshots/tests-secrets.png)

**Startup** is optional. It starts what the tests need, such as a database, test data, a backend and a frontend, in order, and waits until each one is ready. It asks you before it runs a command for the first time, and again when the command changes.

![Startup: four steps, with the form and output of the backend](screenshots/tests-startup.png)

A run then gets the app ready first. What is already running is used as it is.

![A run that is getting ready: three steps done, the frontend is starting](screenshots/tests-startup-run.png)

When a case does not pass, the box **What happened** says which step, what came instead, whether it is about your app or about the test, and the file and line. **Explain** and **Explain and fix** send it to an agent you choose. You see the text first, and nothing is sent without a press.

![A case whose test broke: what happened, where, what to try, and the two buttons for an agent](screenshots/tests-why.png)

**Whole output** shows every line with the errors marked, also for each startup step, with the lines from the moment the case ran. Secrets are dots.

![The whole output of a startup step, with the lines from the moment a case ran](screenshots/tests-output.png)

![Choosing the agent, and the text it gets](screenshots/tests-send.png)

If a project has UI cases but no Playwright, its space's page says so and shows the command that adds it.

![The window that adds Playwright to a project](screenshots/playwright.png)

### Setup check

What Workdeck needs, what you have, and the command for the rest. Nothing is installed without your click.

![Setup check](screenshots/setup-check.png)

Further down, parts you don't use can be turned off.

![Parts of Workdeck with their switches](screenshots/parts.png)

### Kubernetes

Browse a cluster, and select several resources to scale or delete.

![Kubernetes](screenshots/kubernetes.png)

## Spaces

- **Click a space** to see its page: a question that waits for you, and its tabs as cards. Click a card, or use the arrow keys and Enter, to open its terminal. Esc goes back.
- Choosing a space brings you back to where you left it: the same tab, or its page. Choosing the space you are in shows its page. `ctrl-1` to `ctrl-9` and `cmd-alt-[` and `]` do the same.
- The top bar of a space's page has its name, folder and buttons. The page shows its Git branch, how its last GitHub Actions run went, and its last tag, each only when there is one. Click the branch to switch it or make a new one. In a project with UI tests it also says which Playwright they use, and offers the command when it is missing.
- **History** is on that page too, under the open tabs: the Claude Code, OpenCode and Kilo Code conversations of the space's folder and the folders in it, also ones started outside Herdr, and its closed terminals. Filter by agent, or search. **Read** shows a conversation or the text a terminal had, **Continue** opens a conversation in a new tab, **Go to tab** shows one that is open already, and **Open again** starts a new terminal in the same folder without running the old command. Right-click a row to copy its text or hide it from the list. A space on your home folder lists only that folder itself.
- **Filter the list** with *All*, *Needs you* and *Running*.
- **Open in separate window**, on the page or in the right-click menu, gives a space a window of its own. Closing that window, or **Move back**, returns it. Nothing running stops.
- In a separate window, `ctrl-cmd-s` or a click on the space's name brings the main window forward. Point at the top bar for its buttons.

Each separate window is a second copy of Herdr, about 160 MB, with its settings in `~/.config/herdr-app-windows`. Browser tabs show only in the main window. Add database and Kubernetes connections in the main window: changes made in two windows at once can overwrite each other. Made and tested on macOS only.

## Install

Made on macOS with Herdr 0.1.21. Not tried on Windows or Linux.

In Herdr, ask your agent:

> Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/ambrizals/herdr-workdeck

Or by hand, from a clone. This never overwrites a mod you already have, it only names it:

```sh
H="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
for m in mods/*; do [ -d "$m" ] || continue; n=$(basename "$m"); [ -e "$H/mods/$n" ] && echo "already there, skipped: $n" || cp -R "$m" "$H/mods/$n"; done
[ -e "$H/layouts/workdeck.json" ] && echo "layout already there" || cp layouts/workdeck.json "$H/layouts/"
herdr-app do layout.switch '{"name":"workdeck"}'
```

Several borrowed mods here are changed (see [NOTICE](NOTICE)). If you already have the original of one, such as `git-panel`, Workdeck runs with yours, but files may open differently and the panel won't slide.

Then merge what you want of `keys.json` into your own, and `programs.json` if you use Kilo.

### Check what is missing

Click **Setup check** at the bottom of the sidebar. It looks for the programs below, says what each one is for, and shows the command to install it.

### Turn off what you don't use

Scroll down in **Setup check** to **Parts of Workdeck**. You can turn off DB Explorer, Kubernetes, FigCraft, Drawings, Diagrams, Tests, PRs, Issues and YouTube Music. A part that is off isn't in the **+** menu or the top bar, and its shortcut says that it is off. Tabs that are open stay, and nothing you saved is removed. It can still be in the `cmd-shift-p` list.

### Optional parts

| For | You need |
|---|---|
| Context use, cost, Inbox, balances | `node` 22.13 or later (it reads SQLite). Homebrew, nvm, Volta, fnm, mise and asdf are found |
| PRs and Issues | [`gh`](https://cli.github.com), signed in |
| PRs | the helper: `cd helper/branch-pr && go build -o "$H/mods/branch-pr/bin/herdr-pr" .` |
| Issues from Linear instead of GitHub | the same in `helper/branch-issue`, to `mods/branch-issue/bin/herdr-linear`, and `"provider": "linear"` in its settings |
| Kilo's status and subagents | copy `extras/kilo/herdr-status.js` to `~/.config/kilo/plugin/` and restart Kilo |
| Kubernetes | `kubectl` |
| DB Explorer | Docker for databases in containers, `psql` for saved Postgres connections, Python 3 for SQLite files |
| Drawings (Excalidraw) | `node` 22.13 or later. Pick Drawing in the + menu to download it (about 32 MB), then [connect your agents](#draw-with-excalidraw-and-your-agents) |
| Diagrams (draw.io) | `node` 22.13 or later. Pick Diagram in the + menu to download it (56 MB), then [connect your agents](#detailed-diagrams-with-drawio-and-your-agents) |
| Tests | `node` 22.13 or later, [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/) for API cases, and `@playwright/test` for UI cases, in the project or, when the project can use it, installed for the whole computer. The space's page offers the command |
| YouTube Music | macOS and Google Chrome, with *Allow JavaScript from Apple Events* on |
| FigCraft (interface designs) | `node` 18 or later. Pick FigCraft in the + menu to download it, then connect your agents: see [its guide](mods/workdeck-figcraft/README.md). It opens in your normal browser |
| Browser in the + menu | the [Cockpit](https://github.com/quaresc/cockpit) browser, not included, and [the add-on for it](extras/cockpit-browser/README.md) (macOS). The row is hidden without it |

## Design with FigCraft and your agents

Draw interface designs in [FigCraft](https://github.com/storytold/figcraft), or let OpenCode, Kilo or Claude Code draw them. Designs are `.figcraft` files in your project, and an open design updates when an agent saves it.

![A sample coffee menu open in a FigCraft tab, with the right sidebar and its tabs beside it](screenshots/figcraft.png)

1. **Download it.** Pick **FigCraft** in the **+** menu and press **Download FigCraft** (about 140 MB).
2. **Connect your agents.** This finds the ones you have and backs up each settings file it changes. Add `--undo` to take it out again.

   ```sh
   node "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/workdeck-figcraft/connect.mjs"
   ```

3. **Start a new agent session** and ask:

   | Agent | How |
   |---|---|
   | OpenCode, Kilo | Press Tab to choose the **designer** agent, or write `@designer` |
   | Claude Code | Just ask, or start with `/figcraft` |

   > Draw a login screen for a phone: a title, email and password fields, and a Sign in button. Save it as designs/login.figcraft.

   > Open designs/login.figcraft and add a "Forgot password?" link under the button.

In OpenCode and Kilo, **designer** has eight easy tools and also works on small models. For components, styles and unusual layouts, choose **designer-pro**: it has all of FigCraft's tools and needs a strong model.

The agent tools are set up for macOS only so far. FigCraft opens in your normal browser. Saving, conflicts, earlier versions and exports are explained in [the full guide](mods/workdeck-figcraft/README.md).

## Draw with Excalidraw and your agents

Draw flows and sketches in [Excalidraw](https://github.com/excalidraw/excalidraw), or let OpenCode, Kilo or Claude Code draw them. Drawings are `.excalidraw` files in your project, and an open drawing updates when an agent changes it.

1. **Download it.** Pick **Drawing** in the **+** menu, or press `cmd-shift-e`, and press **Download**.
2. **Connect your agents.** This gives the ones you have four tools (list, read, create, change) and a short guide. It backs up each settings file it changes. Add `--undo` to take it out again, or name only some, such as `opencode kilo`.

   ```sh
   node "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/workdeck-draw/connect.mjs"
   ```

3. **Start a new agent session** and ask:

   > Draw the checkout flow as drawings/checkout.excalidraw: cart, payment, a "Paid?" decision, then shipping or a reminder.

   > Read drawings/checkout.excalidraw and add a refund step after shipping.

In the drawings list, **From the database diagram** turns the tables open in DB Explorer into a drawing. Drawings open in a Herdr tab when you have the [Cockpit browser](extras/cockpit-browser/README.md), otherwise in your normal browser. More in [the full guide](mods/workdeck-draw/README.md).

## Detailed diagrams with draw.io and your agents

For database designs, UML, data flow and detailed architecture there is [draw.io](https://github.com/jgraph/drawio), with 16 templates. Diagrams are `.drawio` files in your project. They save by themselves, and earlier versions are kept on your computer.

1. **Download it.** Pick **Diagram** in the **+** menu and press **Download draw.io**. After that it works without internet or an account.
2. **Connect your agents.** OpenCode and Kilo get a `diagram` subagent, the only one with these tools. Claude Code gets the tools and a short guide. It backs up each settings file it changes, and `--undo` takes it out again.

   ```sh
   node "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/workdeck-diagram/connect.mjs"
   ```

   If your main agent may call only some subagents, allow `diagram` there too.
3. **Start a new agent session** and ask:

   > @diagram Make a database design of this project from its migrations.

   > @diagram Add a payments table to diagrams/shop.drawio that refers to orders.

Agents use Excalidraw for quick sketches and draw.io for the rest. A very small model may still choose the wrong one: name `@diagram` then. More in [the full guide](mods/workdeck-diagram/README.md).

## Test your API and pages

Pick **Tests** in the **+** menu and press **Set up tests**. That adds a `tests/` folder to the project of the space:

| In `tests/` | What |
|---|---|
| `config.yaml` | Environments, each with a UI address and an API address of its own, what to start first, and sign-ins |
| `cases/` | The test cases, one file per feature |
| `api/`, `ui/` | Your k6 scripts and Playwright tests |

- **Scripts:** a case describes the steps and expected results. You or an agent write its k6 or Playwright script; Tests runs it.
- **Order:** a case can need another one first, such as signing in, and use a value from it. If that one fails, the case is blocked and not run.
- **Startup (optional):** in **Tests**, **Startup**, press **Look at them** to pick commands found in the project, or **Add by hand**. If you start your app yourself, leave it empty, or choose **Run without startup**. Tests stops only what it started itself.
- **Test data:** fixed or random values. A failed case can run again with the same values.
- **Passwords** don't belong in these files. Write a name such as `$CUSTOMER_PASSWORD` there, and set its value in **Tests**, **Secrets**. It is kept in the macOS Keychain, and agents are only given the name. An environment variable of that name works too.
- **Protection:** an environment marked `run: never`, such as production, can't be run.

Tests run on your computer, not on GitHub. Results stay there too, outside the project. Sign-ins have their own view; the other parts of `config.yaml` are edited as text. The file format is in [the full guide](mods/workdeck-tests/README.md).

### Let an agent do it

Three agents work with these files, in OpenCode, Kilo Code and Claude Code:

| Agent | What it does |
|---|---|
| `e2e` | Leads. Start it yourself, or let another agent call it |
| `e2e-scope` | Reads the project and says what isn't tested, with a few suggestions |
| `e2e-writer` | Writes the cases you agreed to, with their scripts, and runs them |

You get a numbered list first and choose. Nothing is written before that. A new test has to fail once with a wrong value before it counts.

1. **Add them.** For all three tools, or name the ones you want, such as `kilo`. Files it changes are backed up, and `--undo` takes the agents out again.

   ```sh
   node "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/workdeck-tests/agents/connect.mjs"
   ```

   If your main agent may call only some agents, add `--allow-from <its name>`. You can also copy the files by hand from `mods/workdeck-tests/agents/`.
2. **Start a new session** and choose `e2e`, or ask your own agent to use it:

   > What is not tested in the orders part?

They write only test files, use the `local` environment unless you name another, and never ask for a password. A test script is a program, so read what they wrote. More in [their guide](mods/workdeck-tests/agents/README.md).

## Edit databases

- **Rows:** double-click a cell to change it. Add, duplicate and delete rows, then **Save**. All of it is saved, or nothing. If someone else changed a row meanwhile, you see both values.
- **Tables:** add, rename, change and remove columns, indexes and links. You see the SQL first, and a warning when data would be lost.
- **Local, Staging or Production:** set this for each connection under **Info**. The first label is only guessed from the name. Production opens read-only, asks for the database's name before editing, turns editing off after 15 minutes, and blocks drop and empty.
- **Import and export:** CSV, JSON and SQL. A large import is saved in parts.

The protection guards against mistakes. It isn't a security boundary: for that, sign in with a database user that can only read. Tables without a primary key or a suitable unique index stay read-only. Tested with Postgres 16 and 17, MySQL 8.4 and SQLite.

## What it reads and runs

Mods run with your permissions. These reach outside their own folder:

- **Top bar, Inbox, subagents**: read Claude Code's transcripts in `~/.claude`, and OpenCode's and Kilo's databases in `~/.local/share`, to work out context, cost and open questions. The Inbox types your answer into the agent's terminal when you click one.
- **Separate windows**: start a second Herdr with its own folder, `~/.config/herdr-app-windows`, that links to your mods and to what they save. On macOS, `osascript` brings a window forward.
- **Balance**: runs `kilo profile` and asks `claude` for your plan's limits. Each program uses its own sign-in, and no key is read.
- **Agent Usage**: reads the agents' local usage records, and Codex's sign-in file to tell accounts apart.
- **Git, PRs, Issues, and a space's page**: run `git` and `gh`. They create a repository, add a remote, switch branches, commit, push, comment or merge only when you click.
- **Kubernetes**: runs `kubectl` against the clusters you choose. It can delete things, after a confirmation. A Kubernetes secret's value is read only when you click Reveal or Copy.
- **FigCraft**: downloads FigCraft's web version and command-line tool from its GitHub releases when you press Download, and checks them against fixed checksums. A small server on this computer only, with a key in its address, reads and saves `.figcraft` files. `connect.mjs` changes your agents' settings, only when you run it, and keeps copies.
- **DB Explorer**: runs `docker exec`, `psql` or Python against the databases you choose. It writes only while editing is on, which it is from the start for a database labelled Local.
- **Drawings**: downloads Excalidraw's packages from npm when you press Download, and checks each against a fixed checksum. A small server on this computer only, with a key in its address, reads and saves `.excalidraw` files in the project. Sending a drawing to an agent uses the clipboard. `connect.mjs` changes your agents' settings, only when you run it, and keeps copies.
- **Diagrams**: downloads draw.io from its own repository on GitHub when you press Download, at one fixed commit, and checks every file against a fixed checksum. The page can't reach the internet. A small server on this computer only, with a key in its address, reads and saves `.drawio` files in the project. `connect.mjs` changes your agents' settings, only when you run it, and keeps copies.
- **Tests**: runs the k6 scripts and Playwright tests of your project against the environment you choose, when you press a Run button or an agent you use runs its command. Startup commands come from the project's files and run with your account, only after you allowed each one in the Startup view. They stop when you press Stop or close Herdr. This is a guard rail: a program under your account could change what is remembered as allowed. It reads a password from the Keychain only when a run needs it, and removes known secrets from saved results. A screenshot of a failed page is kept as it was.
- **Setup check**: asks each program for its version, and `gh` whether you are signed in, after each start. You can turn the start check off on its page. An install command runs only when you click it, in a terminal tab.
- **Helper**: one small Node.js program reads context, cost, subagents, questions and session names for the bars and lists. It listens only on this computer (`127.0.0.1`), needs a key that only your user can read, and ends after 3 minutes without questions. Without it, the mods start a program for each look.
- **History**: read only, from `~/.claude/projects` and the OpenCode and Kilo Code databases in `~/.local/share`. The list needs titles, folders, times, models and costs; a conversation's text is read when you open or copy it. Of a very long one only the newest part is shown. Nothing is copied or sent, and hiding a row doesn't delete the conversation.
- **Closed terminals**: Workdeck remembers the name, folder and time (and for agents the conversation id) of the last 40 closed ones of each space. It doesn't save their text. That comes from Herdr, which seems to keep it for about a day.
- **FigCraft, Drawings and Diagrams** each run a server on this computer while a page is open. It ends about 10 minutes after the last page is closed.
- **YT Music**: a small background script controls the YouTube Music tab in Chrome.

## Changing it

`scripts/sync.py` rebuilds `layouts/`, `mods/`, `keys.json` and `programs.json` from the Herdr home the layout is made in. It never reads Herdr's saved state. It is for the maintainer: it replaces those folders, so don't run it on your own copy. To contribute, edit `mods/` here.

Working with a coding agent? `AGENTS.md` and the skills in `.claude/skills/` tell Claude Code, OpenCode and Kilo Code what is where, the rules for a change, and how to test it. Each folder has a README too: start with [mods](mods/README.md).

```sh
node --test $(find mods scripts -name '*.test.*js')
for m in branch-pr branch-issue; do (cd helper/$m && go test ./...); done
```

GitHub runs these on Linux for each change, and DB Explorer's tests with a real Postgres and MySQL. It runs them on macOS too, in a workflow of its own, when it has a machine free; that one is optional.

## Credits

Workdeck stands on other people's work, above all [Herdbook](https://github.com/zylbeyondlimits/herdr-herdbook). Each source, its licence and what was changed is in [NOTICE](NOTICE), with the licence texts in [licenses/](licenses).

## Licence

The parts written for Workdeck are [MIT](LICENSE). Borrowed parts keep their own licences.
