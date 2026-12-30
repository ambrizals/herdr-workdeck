# Better Changes

`better-changes`: a Git sidebar with staging and commit, and the diff tab it opens.

## Good to know

- The class in `main.js` is put together from the files in `git/` and `views/`, so a method may live in any of them.
- Its copies talk through shared `better-changes.*`.

## Files

| File | What it does |
|---|---|
| `main.js` | Better Changes: a Git sidebar, and the diff tab it opens in the centre |
| `file-icons.js` | Picks a file's or folder's icon from Better Icons, the way VS Code's Material Icon Theme does |
| `panel.js` | What a key does to the panel, as the commands to run |
| `settings.js` | a mod's preferences from the `settings` key of its installed mod.json, merged over the defaults its code ships with |
| `syntax.js` | code as coloured runs, for views that draw their own rows |
| `git/model.js` | Pure transformations: Git output → changed files → tree/diff display rows |
| `git/reads.js` | Reading from Git, with no view state: each function takes a `git(args)` runner and returns plain data |
| `git/repository.js` | The mod's Git state: following the repository, changing the index, history, commit and amend |
| `views/diff.js` | The diff: opening a file in the centre tab, reading it, and drawing it |
| `views/pane-header.js` | The header row above each pane, as Herdr's own `pane` mod draws it, with one addition: a Better Changes diff shows the file instead of the mod's name |
| `views/sidebar.js` | The sidebar: its tabs, options menu, file groups and commit views |
| `views/ui.js` | The design kit: Herdr's own conventions, measured from its shipped mods, as tokens and small components |

This mod has no tests here.

## Where it comes from

A copy from munza's herdr-mods. Changed: opens in a tab, with its controls in the top bar. Credits and licence: [NOTICE](../../NOTICE).
