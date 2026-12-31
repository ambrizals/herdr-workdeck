#!/bin/sh
# Runs node wherever it is installed: an app started from the Dock doesn't have the terminal's PATH. The usual folders and
# node's own are added to PATH, so that k6 is found and Playwright (a script that starts with "env node") can start.
PATH="${PATH:-/usr/bin:/bin}:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/go/bin"; export PATH
go() { n=$1; shift; PATH="$PATH:$(dirname "$n")"; exec "$n" "$@"; }
for n in "$(command -v node)" "$HOME/.volta/bin/node" "$HOME/.local/share/mise/shims/node" "$HOME/.asdf/shims/node"; do
  [ -x "$n" ] && go "$n" "$@"
done
n=$(ls -d "$HOME"/.nvm/versions/node/v*/bin/node "$HOME"/.local/share/fnm/node-versions/v*/installation/bin/node 2>/dev/null | awk -F/v '{print $NF"\t"$0}' | sort -t. -k1,1n -k2,2n -k3,3n | tail -1 | cut -f2)
[ -x "$n" ] && go "$n" "$@"
echo "Node.js isn't installed" >&2; exit 127
