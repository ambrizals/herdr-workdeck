# Issues

`branch-issue`: the Issues panel: the issue tracker of the current project. GitHub through `gh`, or Linear.

## Good to know

- Linear needs the Go program in [helper/branch-issue](../../helper/branch-issue/README.md). GitHub needs only `gh`.

## Files

| File | What it does |
|---|---|
| `agent-name.js` | What an agent is called in a list: its given name, else the title of its conversation. The same file is in `git-panel`, `branch-pr` and `branch-issue` |
| `no-git.js` | What the panel shows in a folder without Git, or in a repository that isn't on GitHub, with the button that helps. The same file is in `git-panel`, `branch-pr` and `branch-issue` |
| `main.js` | Branch Issue: a sidebar for the current checkout and its issue tracker |
| `settings.js` | a mod's preferences from the `settings` key of its installed mod.json, merged over the defaults its code ships with |
| `setup.js` | Shown when the program this panel needs isn't ready: what is missing, the command, and the way to the setup check (mods/workdeck-setup-check), which runs it |
| `slide.js` | The right panel's tabs slide in: from the right when the new tab is further right, else from the left |
| `actions/agents.js` | Handing work to the agents: who is on this issue, and what to send them |
| `actions/changes.js` | What this panel writes to Linear, always from an explicit click: state, priority and assignee, and comments and replies |
| `actions/menus.js` | The one popup open at a time, shared by every chooser in the panel |
| `actions/worktrees.js` | Starting work on an issue: its checkouts, and making a new one as a new space |
| `github/panel.js` | The GitHub issues panel |
| `github/reads.js` | Reads issues through `gh` |
| `linear/discovery.js` | Which issues this copy is looking at, following the space, its checkout and its branch |
| `linear/model.js` | What Linear's answers mean, as plain functions: no Herdr, no drawing |
| `linear/reads.js` | Reads through the helper, which holds the key and the GraphQL |
| `state/saved.js` | What survives a reload: the list's filters and open issue, and each issue's tab |
| `views/comments.js` | The Comments tab: everything said on the issue, and answering it or handing it on |
| `views/detail.js` | An issue: its title and numbers, its tabs, and the Overview |
| `views/list.js` | The two lists, and what sits around them: messages, the footer and refresh |
| `views/ui.js` | The design kit: Herdr's own conventions, measured from its shipped mods, as tokens and small components, with only what this mod uses |
| `views/worktrees.js` | The Overview's worktrees: a row per checkout, and the form for a new one |

This mod has no tests here.

## Where it comes from

A copy from munza's herdr-mods. Changed: sliding, and GitHub is the default. Credits and licence: [NOTICE](../../NOTICE).
