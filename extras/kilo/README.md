# Kilo's status

`herdr-status.js` is a plugin for Kilo Code. It tells Herdr whether Kilo is working, waiting for an answer or idle. Without it Herdr doesn't list Kilo as an agent. OpenCode reports this by itself.

Install it by copying the file to `~/.config/kilo/plugin/` and restarting Kilo. Setup check can do it too, from its own copy in `mods/workdeck-setup-check/kilo/`: change both files together.

It works only in Kilo's own window, not in `kilo run` or `kilo serve`, which may run inside another agent's terminal.
