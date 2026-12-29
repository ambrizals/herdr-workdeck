# Workdeck

A dark workspace for running several coding agents at once. The left sidebar lists provider balances, projects and the active project's tabs. The top bar names the focused agent and shows how full its context is and what it has cost. The right panel holds Files, Git, PRs, Issues and an Inbox of questions the agents are waiting on.

![Workdeck](preview.png)

## What you see

- **Whole window**: theme `moss` when dark, `paper` when light. Dividers are 1px in the border color.
- **Left sidebar**, 251px, which is also its minimum, up to 480px. From the top: name and search (46px); Balance, one row for each provider; Spaces, one row for each project with a colored initial and its status; Tabs, one outlined card for each tab, with its panes and subagents inside; YouTube Music while it plays; Settings and Add machine.
- **Top bar**, 42px: agent icon and tab name, a pill with the context bar and percentage, a pill with the cost in an inner pill and the model's name, then the window buttons, the sidebar icon and the right panel's tabs.
- **Centre**: terminal panes with 1px borders, 10px corners and 8px gaps. The focused pane's border is the accent color. Terminal padding is 12px at the sides and none above or below, so full-screen programs fill the pane.
- **Right panel**, 446px at first, from 288 to 908px.
- **Status bar**, 28px: machine, branch, number of agents and how many need you.

## How it behaves

- **Status**: a space shows Running with a spinner, Needs you in red, or Idle. A tab's card shows the same for its agent, with how long it has run.
- **Context pill**: colors separate reading, writing and running commands. Hovering dims the bar and shows the tokens used over it. Clicking opens Agent Usage.
- **Subagents** are listed in the tab's card with status and time. Their context and cost count in the top bar. Clicking one opens it.
- **Tabs** can be pinned from their card. **+** offers a terminal, DB Explorer, Kubernetes, FigCraft and the installed agents.
- **Spaces** that are closed stay in the history (clock icon) and can be opened again.
- **Right panel**: choosing a tab slides the old content out and the new in. Tabs that don't fit go into a dropdown. The sidebar icon, or `ctrl-cmd-g`, slides the whole panel away.
- **Files and changes** open in tabs of their own: a file in the editor with changed lines highlighted, a change as a side-by-side diff.
- **Inbox**: a new question from Claude Code, OpenCode or Kilo opens the panel by itself. Questions and permissions can be answered on the card.

## Built from

`layouts/workdeck.json`:

```
root (row)
├ sidebar (column)  brand · balance · spaces · agents · yt-music · sidebar-footer
└ work (column)
  ├ tabs            workdeck-topbar
  ├ work-body (row)
  │ ├ main-side     gap-left · main (the active tab) · panel-toggle
  │ └ panel         panel-body (stack: files · changes · prs · issues · asks) · gap-right
  └ status          workspace-status
```

- **Blocks**: `workdeck-chrome` (twice, the second with `props: { "footer": true }`), `workdeck-balance`, `workdeck-spaces`, `workdeck-agents`, `yt-music`, `workdeck-topbar`, `file-explorer`, `git-panel`, `branch-pr`, `branch-issue`, `workdeck-asks`, and `workdeck-panel-toggle`, which is only an 8px gap.
- **Opened as tabs or popups**: `file-editor`, `git-diff`, `better-changes`, `workdeck-db-explorer`, `kube`, `agent-usage`, `workdeck-figcraft`, `workdeck-new-menu`, `workdeck-side-menu`, `workdeck-sub-list`, `workdeck-subagents`, `workdeck-yt-queue`, `workdeck-menu`, `workdeck-rename`. `workdeck-panel-ghost` draws the panel's slide.
- **Used by others**: `workdeck-pane-controls/context.mjs` reads context, cost and subagents. `editor-links` opens file links from terminals.
- **Shipped with Herdr**: `workspace-status`, `picker`, `menu`, `machine-add`, `worktree`.
- **Programs run**: `node`, `git`, `gh`, `hc`, `sh`, and when you use those parts `kilo`, `claude`, `kubectl`, a database client and `osascript`. The README says what each part reads.

## Watch out

- `node` must be 22.13 or later, or context, cost and balances stay empty.
- PRs need the Go helper built into `mods/branch-pr/bin/`. It isn't in the repository. Issues use `gh` alone.
- Kilo reports no status until `extras/kilo/herdr-status.js` is in its plugin folder.
- Mods can't import from each other's folders, so files such as `slide.js` are in several. Change them all together.
- An installed original of a borrowed mod is never replaced. The panel then works without the changes made here.
- FigCraft is downloaded on first use, and agents get its tools only after `node mods/workdeck-figcraft/connect.mjs`. Ask before running that: it changes their settings.
- `terminal_padding` is `[horizontal, vertical]`.

## Done when

- `herdr-app check` passes for every folder in `mods/`.
- `herdr-app do layout.switch '{"name":"workdeck"}'`, then `herdr-app status` shows `"layout": "workdeck"` and no errors.
- With an agent running, its space says Running and the top bar shows its context and cost.
- Each right panel tab opens, and `herdr-app do workdeck-topbar.side` hides and shows the panel.
