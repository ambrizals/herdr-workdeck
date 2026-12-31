# Mods

Each folder is one Herdr mod: `mod.json` describes it, `main.js` draws it. Its README says what each file does.

## Workdeck's own, or renamed here

| Mod | Name | What it is |
|---|---|---|
| [workdeck-agents](workdeck-agents/README.md) | Tabs | The Tabs list in the sidebar: a card for each tab, with the agent's status, time and subagents |
| [workdeck-asks](workdeck-asks/README.md) | Inbox | The Inbox panel: questions and permission requests from every project, answered from the card |
| [workdeck-balance](workdeck-balance/README.md) | Balance | What is left with each provider, at the bottom of the sidebar |
| [workdeck-chrome](workdeck-chrome/README.md) | Window frame | The name and search at the top of the sidebar, and Settings, Setup check and Add machine at its foot |
| [workdeck-db-explorer](workdeck-db-explorer/README.md) | DB Explorer | Browse and edit SQLite, Postgres and MySQL: rows, tables, types, a diagram, import and export |
| [workdeck-diagram](workdeck-diagram/README.md) | Diagrams | Detailed draw.io diagrams in a tab, for you and your agents: database designs, UML, data flow |
| [workdeck-draw](workdeck-draw/README.md) | Drawings | Excalidraw drawings in a tab, for you and your agents |
| [workdeck-figcraft](workdeck-figcraft/README.md) | FigCraft for Herdr | FigCraft interface designs in a tab, for you and your agents |
| [workdeck-menu](workdeck-menu/README.md) | Menus | The right-click menus of spaces, tabs and terminals |
| [workdeck-new-menu](workdeck-new-menu/README.md) | The + menu | What opens from +: terminals, agents, DB Explorer, Kubernetes, FigCraft, Drawing, Diagram, Tests and Browser |
| [workdeck-pane-controls](workdeck-pane-controls/README.md) | Terminal buttons and context | The buttons in the corner of a terminal, and the reader of context use, cost and model |
| [workdeck-panel-ghost](workdeck-panel-ghost/README.md) | Panel transition | A picture of the right panel that slides while the real one opens or closes |
| [workdeck-panel-toggle](workdeck-panel-toggle/README.md) | Gap | The empty gap beside the main area and the right panel |
| [workdeck-rename](workdeck-rename/README.md) | Rename | The small window that renames a terminal |
| [workdeck-setup-check](workdeck-setup-check/README.md) | Setup check | What Workdeck needs, what is installed, how to install the rest, and the switches for parts nobody uses |
| [workdeck-side-menu](workdeck-side-menu/README.md) | More panels | The menu with the right panel's tabs that don't fit in the top bar |
| [workdeck-space-page](workdeck-space-page/README.md) | Space page | The page of a space: its question, Git and Playwright facts, its tabs as cards, and its History |
| [workdeck-spaces](workdeck-spaces/README.md) | Spaces | The list of spaces in the sidebar, closed spaces, and spaces in a window of their own |
| [workdeck-sub-list](workdeck-sub-list/README.md) | Subagent list | The list behind the subagents button in the top bar |
| [workdeck-subagents](workdeck-subagents/README.md) | Subagent history | What a subagent was asked, thought, ran and said |
| [workdeck-tests](workdeck-tests/README.md) | Tests | Test cases of a project in a tab: write them, run them with k6 and Playwright, see the results |
| [workdeck-toast](workdeck-toast/README.md) | Messages | The short messages that appear over the window |
| [workdeck-topbar](workdeck-topbar/README.md) | Top bar | The one bar at the top: title, context, cost and buttons of whatever is in front, and the tabs of the right panel |
| [workdeck-yt-queue](workdeck-yt-queue/README.md) | Music queue | The YouTube Music queue, opened from the player in the sidebar |

## Other people's, under their own names

Most are changed here. [NOTICE](../NOTICE) says how, and names the licence.

| Mod | Name | What it is |
|---|---|---|
| [agent-usage](agent-usage/README.md) | Agent Usage | How much of your agents' limits is used, what uses it, and whether it will last |
| [better-changes](better-changes/README.md) | Better Changes | A Git sidebar with staging and commit, and the diff tab it opens |
| [branch-issue](branch-issue/README.md) | Issues | The Issues panel: the issue tracker of the current project |
| [branch-pr](branch-pr/README.md) | PRs | The PRs panel: the pull request of the current branch, and those of the whole repository, with checks and reviews |
| [editor-links](editor-links/README.md) | Links to files | A cmd-click on a file path in a terminal opens the file at that line |
| [file-editor](file-editor/README.md) | Editor | The text editor, in a tab for each file, with find and replace and previews of Markdown and HTML |
| [file-explorer](file-explorer/README.md) | Files | The Files panel: the folder of the terminal in front, with Git state, search, rename, move and delete |
| [git-diff](git-diff/README.md) | Diff | Shows a change: work not committed, a commit, or a comparison |
| [git-panel](git-panel/README.md) | Git | The Git panel: commit graph, branches, tags and stashes, changes, and the commit box |
| [kube](kube/README.md) | Kubernetes | Browse a cluster; logs, shell, YAML, scale, delete, restart, port forwarding and secrets |
| [yt-music](yt-music/README.md) | YT Music | The player at the foot of the sidebar, for the YouTube Music tab in Chrome |

For how they work together, read the `workdeck-map` skill in `.claude/skills/`. For the rules, read `workdeck-change`.
