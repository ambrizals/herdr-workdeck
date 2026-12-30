# FigCraft for Herdr

Interface designs in a tab, saved as `.figcraft` files in your project, and drawn by you or by your agents. It uses the web version and the command-line tool of [FigCraft](https://github.com/storytold/figcraft) (MIT or Apache-2.0, still an alpha), which are downloaded from its releases and checked against their published checksums. You don't need the desktop app or an account.

## Set up

1. Pick **FigCraft** in the **+** menu. The first time, press **Download FigCraft** (about 140 MB). It is kept in `data/workdeck-figcraft`.
2. Give your agents the tools:

   ```sh
   node ~/.config/herdr-app/mods/workdeck-figcraft/connect.mjs
   ```

   It finds OpenCode, Kilo and Claude Code, and copies every settings file it changes to `data/workdeck-figcraft/agents-bak` first. Name one to do only that one (`… connect.mjs opencode`); `--undo` takes it out again.
3. Start a **new session** of your agent: running ones don't pick it up.

You need Node.js 18 or newer. The agent tools are for macOS here; FigCraft has Linux and Windows builds, which `paths.mjs` doesn't list yet. The tab uses the Browser tab of [Cockpit](https://github.com/quaresc/cockpit) as it was changed in the setup this comes from; otherwise your normal browser opens.

## Ask an agent

| Agent | How |
| --- | --- |
| OpenCode | Press Tab until **designer** is chosen, or write `@designer` and what you want. On the command line: `opencode run --agent designer "…"` |
| Kilo | The same: the **designer** agent, or `@designer` |
| Claude Code | Just ask, or start with `/figcraft` |

For example:

> Draw a login screen for a phone: a title, email and password fields, and a Sign in button. Save it as designs/login.figcraft.

> Open designs/login.figcraft and add a "Forgot password?" link under the button.

> Build the screen in designs/login.figcraft as a React component.

With the top bar showing (see "One header" below), its copy button copies the start of such a prompt for the design you have open. A model that can see pictures does better, as it checks its own work with screenshots; others get by with sizes and positions.

In OpenCode and Kilo only the designer has the tools. Their descriptions take about 13,000 tokens of every request, so your other agents stay as they were.

## Good to know

- **One header:** FigCraft has its own, so Herdr's top bar is hidden while a design is alone in its tab. The bar and its buttons for the design are there when the tab is split or the left sidebar is hidden.
- **Tab or browser:** with the Browser tab installed, the small switch on the FigCraft row in the **+** menu says where designs open: `tab`, or `browser` for your own (Safari, Edge, or whichever you have set). With the top bar showing, its arrow button opens the design in front there once.
- **Saving is automatic**, about three seconds after your last change, because agents read the file. The top bar, when it shows, says "Saving…" or "Saved".
- **An agent's change shows up by itself** when it saves. If you changed something at the same time, you are asked: keep yours, load theirs, or save yours as a copy.
- **Earlier versions** are in `data/workdeck-figcraft/versions`, up to 30 for each design.
- **Exports** (PNG, SVG, PDF) go to an `exports` folder beside the design and never replace a file.
- **Agents stay in the project:** the tools can't open or save outside the folder the agent was started in. From your home folder they use `~/Designs`, as the tab does.
- The page comes from a small server that only this computer reaches, with a key in the address. It stops after 12 hours without a design open.
- Text in the tab uses the fonts FigCraft brings, not the ones installed on your computer.

## Files

`server.mjs` and `files.mjs` serve the page and save designs, `page.html` and `page.js` are the page, `open.mjs` is what Herdr calls, `setup.mjs` downloads FigCraft, `mcp.sh` starts the agent tools, `connect.mjs` and `agent/guide.md` set up the agents. Tests: `node --test figcraft.test.mjs`.
