#!/bin/sh
# FigCraft's tools for an agent (MCP over stdin and stdout), without a window. It reads and writes in the agent's
# project folder only; started from the home folder or the disk itself, it works in ~/Designs.
here=$(cd "$(dirname "$0")" && pwd -P)
data=${FIGCRAFT_DATA:-$here/../../data/$(basename "$here")}
for cli in "$data"/cli/*/figcraft-cli; do :; done
if [ ! -x "$cli" ]; then
  echo "FigCraft isn't set up yet: open FigCraft from Herdr's + menu once, or run: node $here/setup.mjs" >&2
  exit 1
fi
root=${FIGCRAFT_ROOT:-$(pwd -P)}
if [ "$root" = "/" ] || [ "$root" = "$(cd "$HOME" && pwd -P)" ]; then root="$HOME/Designs"; mkdir -p "$root"; fi
cd "$root" || exit 1
exec "$cli" mcp --headless --automation-read-root "$root" --automation-write-root "$root"
