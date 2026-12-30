# Layout

`workdeck.json` says which mod is where in the window, how large each area is, and which mods open links. Herdr reads it from `~/.config/herdr-app/layouts/`.

- Areas have an `id`, such as `sidebar`, `spaces`, `panel` and `panel-body`. Mods look for some of them by name, so search `mods/` before renaming one.
- Every mod named here must exist in `mods/`, under the same name.
- Shortcuts are in [`keys.json`](../keys.json) under `layout:workdeck`.
- `scripts/sync.py` writes this file from the maintainer's own layout.
