# Workdeck

A dark workspace for running several coding agents at once. The left sidebar lists projects, the active project's tabs and provider balances. Clicking a project shows a page with its tabs as cards. The top bar names the focused agent and shows how full its context is and what it has cost. The right panel holds Files, Git, PRs, Issues and an Inbox of questions the agents are waiting on.

![Workdeck](preview.png)

## What you see

- **Whole window**: theme `moss` when dark, `paper` when light. Dividers are 1px in the border color.
- **Left sidebar**, 300px, which is also its minimum, up to 480px. From the top: name and search (46px); filters (All, Needs you, Running) and Spaces, a 44px row for each project with a colored initial, its tabs and agents, and its status in a pill; Tabs, one outlined card for each tab, with its panes and subagents inside; Balance, one row for each provider; YouTube Music while it plays; Settings, Setup check with a count of what needs attention, and Add machine.
- **Top bar**, 42px: agent icon and tab name, a pill with the context bar and percentage, a pill with the cost in an inner pill and the model's name, then the window buttons, the sidebar icon and the right panel's tabs.
- **Space page**, in place of the centre and right panel: a red banner for a waiting question, and its tabs as cards in one to three columns. The top bar then holds the project's name, folder and buttons.
  Under the name: up to three boxes, for the branch (changes, to push; opens a menu to switch or make one), the last GitHub Actions run (opens its window) and the last tag. What isn't there has no box.
  Under the tabs: **History**, a list by day with All, one chip for each agent found, and Terminals, a search, eight rows and then 20 more at a time. It joins the agents' own conversations of the folder (`workdeck-spaces/talks.mjs`) with the closed terminals. A row shows model, folder, cost and time, or Read and Continue, Go to tab or Open again under the pointer. Reading one replaces the page: a conversation as blocks with the work between folded into lines, a terminal as its text. The top bar then holds back, its title, Find, Copy all and the same action.
- **Centre**: terminal panes with 1px borders, 10px corners and 8px gaps. The focused pane's border is the accent color. Terminal padding is 12px at the sides and none above or below, so full-screen programs fill the pane.
- **Right panel**, 446px at first, from 288 to 908px.
- **Status bar**, 28px: machine, branch, number of agents and how many need you.

## How it behaves

- **Status**: a space shows Running in yellow, Needs you in red, Done in blue, or Idle. A tab's card shows the same for its agent, with how long it has run.
- **Context pill**: colors separate reading, writing and running commands. Hovering dims the bar and shows the tokens used over it. Clicking opens Agent Usage.
- **Subagents** are listed in the tab's card with status and time. Their context and cost count in the top bar. Clicking one opens it.
- **Tabs** can be pinned from their card. **+** offers a terminal, DB Explorer, Kubernetes, FigCraft, Drawing (Excalidraw), Diagram (draw.io), Tests and the installed agents.
- **Drawing, Diagram, DB Explorer and Setup check** put their title, state and buttons in the top bar. No page has a header of its own.
- **Parts that can be turned off** are listed in Setup check (shared `modules.off`). A part that is off is left out of the + menu and the panel tabs. Agent status and the Inbox always stay on.
- **DB Explorer** groups its list by type. Changes wait for Save, and what may run depends on the connection: Local, Staging or Production.
- **Clicking a space** brings back what it showed when you left it: its tab, or its page. The first time, and when it is in front already, it shows its page and moves the keyboard there. A card, a tab in the sidebar, or Esc leads to the terminal. `ctrl-1` to `ctrl-9`, and next and previous space, do the same as a click.
- **Open in separate window** (right-click a space, or its page) starts a second Herdr that shows only that space, with a layout made from this one. Both windows share the terminals.
- **Spaces** that are closed stay in the history (clock icon) and can be opened again.
- **Right panel**: choosing a tab slides the old content out and the new in. Tabs that don't fit go into a dropdown. The sidebar icon, or `ctrl-cmd-g`, slides the whole panel away.
- **Files and changes** open in tabs of their own: a file in the editor with changed lines highlighted, a change as a side-by-side diff.
- **Inbox**: a new question from Claude Code, OpenCode or Kilo opens the panel by itself. Questions and permissions can be answered on the card.

## Built from

`layouts/workdeck.json`:

```
root (row)
├ sidebar (column)  brand · spaces · agents · balance · yt-music · sidebar-footer
└ work (column)
  ├ tabs            workdeck-topbar
  ├ work-body (row)
  │ ├ main-side     gap-left · main (the active tab) · panel-toggle
  │ └ panel         panel-body (stack: files · changes · prs · issues · asks) · gap-right
  ├ space-page      workdeck-space-page (hidden until a space is clicked)
  └ status          workspace-status
```

- **Blocks**: `workdeck-chrome` (twice, the second with `props: { "footer": true }`), `workdeck-balance`, `workdeck-spaces`, `workdeck-agents`, `yt-music`, `workdeck-topbar`, `file-explorer`, `git-panel`, `branch-pr`, `branch-issue`, `workdeck-asks`, and `workdeck-panel-toggle`, which is only an 8px gap.
- **Opened as tabs or popups**: `file-editor`, `git-diff`, `better-changes`, `workdeck-db-explorer`, `kube`, `agent-usage`, `workdeck-figcraft`, `workdeck-draw`, `workdeck-diagram`, `workdeck-tests`, `workdeck-setup-check`, `workdeck-new-menu`, `workdeck-side-menu`, `workdeck-sub-list`, `workdeck-subagents`, `workdeck-yt-queue`, `workdeck-menu`, `workdeck-rename`. `workdeck-panel-ghost` draws the panel's slide. `workdeck-toast` shows notifications.
- **Separate windows**: `workdeck-spaces/own.sh` and `own.mjs` start them, in `~/.config/herdr-app-windows`.
- **Used by others**: `workdeck-pane-controls/context.mjs` reads context, cost and subagents. `editor-links` opens file links from terminals.
- **Shipped with Herdr**: `workspace-status`, `picker`, `menu`, `machine-add`, `worktree`.
- **Programs run**: `node`, `git`, `gh`, `hc`, `sh`, and when you use those parts `kilo`, `claude`, `kubectl`, a database client and `osascript`. The README says what each part reads.

## Watch out

- `node` must be 22.13 or later, or context, cost and balances stay empty.
- PRs need the Go helper built into `mods/branch-pr/bin/`. It isn't in the repository. Issues use `gh` alone.
- Kilo reports no status until `extras/kilo/herdr-status.js` is in its plugin folder.
- Mods can't import from each other's folders, so files such as `slide.js` are in several. Change them all together.
- An installed original of a borrowed mod is never replaced. The panel then works without the changes made here.
- FigCraft is downloaded on first use, and agents get its tools only after `node mods/workdeck-figcraft/connect.mjs`. Ask before running that: it changes their settings. The same goes for Excalidraw and `node mods/workdeck-draw/connect.mjs`, for draw.io and `node mods/workdeck-diagram/connect.mjs`, and for the end-to-end test agents and `node mods/workdeck-tests/agents/connect.mjs`.
- `terminal_padding` is `[horizontal, vertical]`.

## Done when

- `herdr-app do mod.open '{"name":"workdeck-setup-check"}'` opens the setup check, and nothing the person uses is missing.
- `herdr-app check` passes for every folder in `mods/`.
- `herdr-app do layout.switch '{"name":"workdeck"}'`, then `herdr-app status` shows `"layout": "workdeck"` and no errors.
- `herdr-app do workdeck-spaces.page:<space id>` shows that space's page.
- With an agent running, its space says Running and the top bar shows its context and cost.
- Each right panel tab opens, and `herdr-app do workdeck-topbar.side` hides and shows the panel.
