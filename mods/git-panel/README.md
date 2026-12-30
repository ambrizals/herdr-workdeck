# Git

`git-panel`: the Git panel: commit graph, branches, tags and stashes, changes, and the commit box.

## Good to know

- A click on a file asks `git-diff` to show it.
- `git-guard.js` keeps commands safe. Use it for every new Git command.

## Files

| File | What it does |
|---|---|
| `main.js` | The Git panel: the history of the repository the focused pane is in, as a graph, with its branches, remotes, tags and stashes, and what is not committed yet |
| `checkout.js` | Find spaces whose live terminals are in a checkout of the chosen local branch |
| `confirm.js` | Asks before something is deleted or discarded |
| `controls.js` | The controls of docs/agents/design.md ("Controls"), one builder for each: its sizes, its colors and its states |
| `failure.js` | A read-only window for one GitHub Actions run or GitLab pipeline |
| `forge.js` | Which service a repository is on: hub.js reads GitHub and gitlab.js GitLab, with the same functions |
| `git-guard.js` | Safe ways to run Git, the same file as in `git-diff` |
| `git.js` | What git is asked, and what its answers mean |
| `gitlab.js` | What GitLab knows about a repository, in the shape hub.js gives for GitHub: its open merge requests, its pipelines and its releases, read with the `glab` program on the repository's own … |
| `hub.js` | What GitHub knows about a repository: its open pull requests, its workflow runs and its releases, read with the `gh` program on the repository's own machine |
| `lanes.js` | Where each commit of a history is drawn, and the lines between them |
| `menu.js` | The panel's right-click menu, opened as a popup with props { menu: { root, on, branch, head, remotes, hub, forge, kind, … } }. `branch` is the one HEAD is on (null: detached) and `head` its … |
| `naming.js` | Names a new branch or tag |
| `ops.js` | What the panel does to a repository, and how its menu and dialogs ask for it |
| `refs.js` | What the Refs view lists, from what the panel read: its sections, their rows in order, what a filter leaves of them and how many are held back |
| `review-base.js` | The two branch pickers use the refs the panel has already read on the checkout's machine |
| `rows.js` | A list that takes the arrow keys, Enter and the keys of its rows: the Refs view, and the files of the lower half |
| `sh.js` | `sh` on every computer: `exec("sh", args, options)` that also works on Windows |
| `slide.js` | The right panel's tabs slide in: from the right when the new tab is further right, else from the left |
| `write.js` | A commit message written by a coding agent's command-line program, with the change and earlier messages as its prompt |
| `writer-claude.js` | Writes a commit message with Claude Code: `claude -p`, without tools |
| `writer-codex.js` | Writes a commit message with Codex: `codex exec`, after taking its tools away |
| `writer-copilot.js` | Writes a commit message with the GitHub Copilot CLI: `copilot -p`, without tools |

This mod has no tests here.

## Where it comes from

A copy from herdr-powertools. Changed: sliding, and how files open. Credits and licence: [NOTICE](../../NOTICE).
