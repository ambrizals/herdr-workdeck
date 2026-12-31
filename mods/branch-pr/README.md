# PRs

`branch-pr`: the PRs panel: the pull request of the current branch, and those of the whole repository, with checks and reviews.

## Good to know

- Needs the Go program in [helper/branch-pr](../../helper/branch-pr/README.md), built to `bin/herdr-pr`. `bin/` isn't in the repository.

- Checks are read by themselves (`github/live.js`): every 5 seconds while they run and the panel is open, every 15 when it is closed, and rarely when nothing runs.
- A click on a job opens the run window of `git-panel`.
- It keeps `branch-pr.checks` in shared state for the mark on the PRs tab in the top bar.

## Files

| File | What it does |
|---|---|
| `agent-name.js` | What an agent is called in a list: its given name, else the title of its conversation. The same file is in `git-panel`, `branch-pr` and `branch-issue` |
| `no-git.js` | What the panel shows in a folder without Git, or in a repository that isn't on GitHub, with the button that helps. The same file is in `git-panel`, `branch-pr` and `branch-issue` |
| `main.js` | Branch PR: a pull-request sidebar, for the current branch and the whole repository |
| `file-icons.js` | Picks a file's or folder's icon from Better Icons, the way VS Code's Material Icon Theme does |
| `settings.js` | a mod's preferences from the `settings` key of its installed mod.json, merged over the defaults its code ships with |
| `setup.js` | Shown when the program this panel needs isn't ready: what is missing, the command, and the way to the setup check (mods/workdeck-setup-check), which runs it |
| `slide.js` | The right panel's tabs slide in: from the right when the new tab is further right, else from the left |
| `actions/agents.js` | Handing work to the agents: who is on this PR, and what to send them |
| `actions/changes.js` | What this panel writes to GitHub, always from an explicit click: merging and closing, re-requesting a review, and comments, replies and resolving |
| `actions/menus.js` | The one popup open at a time, shared by every chooser in the panel |
| `actions/worktrees.js` | Checkouts of a PR: those that exist, and making a new one as a new space |
| `github/discovery.js` | Which repository and PR this copy is looking at, following the space, its checkout and its branch |
| `github/live.js` | Keeps the checks up to date, says when one fails or all are done, and tells the top bar |
| `github/model.js` | What GitHub's answers mean, as plain functions: no Herdr, no drawing |
| `github/reads.js` | Reads through the helper, which holds the `gh` calls |
| `state/saved.js` | What survives a reload: each repository's filters and open PR, each PR's tab and filters, and which comments have been read |
| `views/checks.js` | The Checks tab: how all checks stand, each workflow with its jobs, the step under way or the failed one, and handing a failure to an agent |
| `views/conversation.js` | The Comments tab: everything said on the PR, and answering it or handing it on |
| `views/detail.js` | A PR: its tabs, what stands in the way of merging it, and the Overview tab |
| `views/files.js` | The Files tab: what the PR changes, file by file |
| `views/list.js` | The two lists, and what sits around them: messages, the footer and refresh |
| `views/ui.js` | The design kit: Herdr's own conventions, measured from its shipped mods, as tokens and small components, with only what this mod uses |
| `views/worktrees.js` | The Overview's worktrees: a row per checkout, and the form for a new one |

Tests: `node --test mods/branch-pr/live.test.mjs`.

## Where it comes from

A copy from munza's herdr-mods. Changed: sliding, how files open, and live checks. Credits and licence: [NOTICE](../../NOTICE).
