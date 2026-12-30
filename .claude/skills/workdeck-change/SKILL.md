---
name: workdeck-change
description: Rules and steps for changing or adding a Workdeck mod - layout and design rules, shared code, the helper, privacy, and trying a change in Herdr safely. Use before editing anything in mods/, layouts/, helper/ or extras/.
---

# Change Workdeck

1. **Find the code** with the `workdeck-map` skill, and read the mod's tests.
2. **Read Herdr's guide** for interface code: `~/.config/herdr-app/AGENTS.md` and `herdr.d.ts`. The interface library isn't React or HTML, so don't guess its functions.
3. **Change it**, with the logic in a file without interface code, so that `node --test` can load it (`closed.js` beside `closed-view.js` is an example).
4. **Test it**: see the `workdeck-test-release` skill.
5. **Update the README of the folder** when you add, remove or repurpose a file. `scripts/readmes.test.mjs` fails when one isn't mentioned. A new mod also needs a line in `mods/README.md`.
6. **Update the project's `README.md`** when a person sees the change, and `RECIPE.md` when installing changes. If a mod reads, runs or downloads something new, say so under "What it reads and runs".

## Which copy to edit

- **Most people:** edit `mods/` here.
- **The maintainer** builds the layout in `~/.config/herdr-app`, where the mods are called `my-*`, and copies it here with `scripts/sync.py`. That script replaces `mods/` and `layouts/`, so on the maintainer's computer a change made only here is lost at the next run. Ask which copy to edit if you can't tell.

## Design rules

- One top bar. A page or tab puts its title and buttons in `workdeck-topbar` and never draws a header of its own.
- Don't move or resize the main areas for a new feature.
- Text is 11 to 13 px in lists and bars. Colours come from `theme()`; a fixed colour breaks the other themes.
- Say what happens in plain words. Ask before deleting, and prefer Undo.

## Code rules

- A mod can't import interface code from another mod's folder. Small files such as `slide.js` and `drag.js` are therefore in several mods: change every copy. `.mjs` programs can import from other folders.
- Don't start a program on a timer. Ask the helper, or watch a file. For something new, add a job to `workdeck-topbar/helper.mjs`, check everything that comes in, and keep a way that works without it.
- Don't make a timer for each request: it raised Herdr's own CPU use.
- Pass values to programs as arguments, never inside a shell text. One argument can't be longer than 128 kB on Linux, so send long ones in pieces (`pieces()` in `workdeck-db-explorer/logic.js`).
- Logs and databases of agents can be gigabytes. Open them read-only, and read only the part you need.
- Node.js 22.13 is the oldest supported version. Don't add npm packages.
- Something that is downloaded has a fixed version and a checksum, and starts only after a click.

## Try it in Herdr

- `herdr-app check <full path of the mod>` checks one mod. `herdr-app status` shows errors of the running app, and `herdr-app shot <file.png>` takes a picture.
- Mods in `~/.config/herdr-app/mods` run as soon as they are saved. Make a backup, and copy a change there only when the person asks. `HERDR_APP_HOME` points Herdr at another folder for a separate test window.
- You can't click. Say which mouse and keyboard actions you didn't test.
