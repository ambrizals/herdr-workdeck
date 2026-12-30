# Scripts

| File | What it does |
|---|---|
| `sync.py` | **Only for the maintainer.** Deletes `mods/` and `layouts/` here and rebuilds them, `keys.json` and `programs.json` from the maintainer's Herdr folder, where the mods are called `my-*`. READMEs that exist only here are kept |
| `readmes.test.mjs` | Fails when a mod has no README, or its README doesn't mention one of its files |

Don't run `sync.py` to install or update Workdeck. The README of the project has the install steps.
