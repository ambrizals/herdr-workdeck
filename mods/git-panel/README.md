# Git

`git-panel`: the Git panel: commit graph, branches, tags and stashes, changes, and the commit box.

## Good to know

- A click on a file asks `git-diff` to show it.
- The window for a GitHub Actions run is `run-window.js`, also when it is opened from the PRs panel. GitLab keeps the small one in `failure.js`.
- GitHub gives a job's log only when the job is done. Until then the steps are live and the log isn't.
- A new repository is never made in the home folder or above it, and an own `.gitignore` is never written over.
- `git-guard.js` keeps commands safe. Use it for every new Git command.

## Files

| File | What it does |
|---|---|
| `agent-name.js` | What an agent is called in a list: its given name, else the title of its conversation. The same file is in `git-panel`, `branch-pr` and `branch-issue` |
| `keep.js` | What was read of the last eight repositories, shown at once on coming back while it is read again |
| `make-branch.js` | The "New branch" row of the branch picker: when it is offered, and what the panel is asked to do |
| `connect.js` | Making a repository, its remotes, and putting it on GitHub: what is run and what the answers mean. No Herdr in it, so its tests use the real git |
| `connect-window.js` | The small windows for that. PRs and Issues open them too, with props { connect: { kind, root, on } } |
| `no-git.js` | What the panel shows in a folder without Git, or in a repository that isn't on GitHub, with the button that helps. The same file is in `git-panel`, `branch-pr` and `branch-issue` |
| `main.js` | The Git panel: the history of the repository the focused pane is in, as a graph, with its branches, remotes, tags and stashes, and what is not committed yet |
| `checkout.js` | Find spaces whose live terminals are in a checkout of the chosen local branch |
| `confirm.js` | Asks before something is deleted or discarded |
| `controls.js` | The controls of docs/agents/design.md ("Controls"), one builder for each: its sizes, its colors and its states |
| `failure.js` | A read-only window for a failed GitLab pipeline |
| `forge.js` | Which service a repository is on: hub.js reads GitHub and gitlab.js GitLab, with the same functions |
| `git-guard.js` | Safe ways to run Git, the same file as in `git-diff` |
| `git.js` | What git is asked, and what its answers mean |
| `gitlab.js` | What GitLab knows about a repository, in the shape hub.js gives for GitHub: its open merge requests, its pipelines and its releases, read with the `glab` program on the repository's own … |
| `hub.js` | What GitHub knows about a repository: its open pull requests, its workflow runs and its releases, read with the `gh` program on the repository's own machine |
| `lanes.js` | Where each commit of a history is drawn, and the lines between them |
| `menu.js` | The panel's right-click menu, opened as a popup with props { menu: { root, on, branch, head, remotes, hub, forge, kind, … } }. `branch` is the one HEAD is on (null: detached) and `head` its … |
| `under.js` | Where a menu goes that a button opens: under the button and in line with it, inside the window. The same file is in each mod that opens such a menu |
| `naming.js` | Names a new branch or tag |
| `ops.js` | What the panel does to a repository, and how its menu and dialogs ask for it |
| `refs.js` | What the Refs view lists, from what the panel read: its sections, their rows in order, what a filter leaves of them and how many are held back |
| `review-base.js` | The two branch pickers use the refs the panel has already read on the checkout's machine |
| `rows.js` | A list that takes the arrow keys, Enter and the keys of its rows: the Refs view, and the files of the lower half |
| `run-model.js` | What a GitHub Actions run says, as plain functions: states, times, the log split by step, and the order of the jobs |
| `run-read.js` | Reads a run, its jobs, logs, notes and artifacts with `gh`, and runs it again, cancels it or downloads a file |
| `run-window.js` | The window for a GitHub Actions run: every job and step, live, with logs, a summary and artifacts |
| `sh.js` | `sh` on every computer: `exec("sh", args, options)` that also works on Windows |
| `slide.js` | The right panel's tabs slide in: from the right when the new tab is further right, else from the left |
| `write.js` | A commit message written by a coding agent's command-line program, with the change and earlier messages as its prompt |
| `writer-claude.js` | Writes a commit message with Claude Code: `claude -p`, without tools |
| `writer-codex.js` | Writes a commit message with Codex: `codex exec`, after taking its tools away |
| `writer-copilot.js` | Writes a commit message with the GitHub Copilot CLI: `copilot -p`, without tools |

Tests: `node --test mods/git-panel/run-model.test.mjs`. The original's own tests need helpers that aren't here.

## Where it comes from

A copy from herdr-powertools. Changed: sliding, how files open, the look of the graph and the header, commit search, and the window for a run. Credits and licence: [NOTICE](../../NOTICE).
