#!/bin/sh
# Runs node wherever it is installed: an app started from the Dock doesn't have the terminal's PATH.
for n in "$(command -v node)" /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node" "$HOME/.local/bin/node" "$HOME/.local/share/mise/shims/node" "$HOME/.asdf/shims/node"; do
  [ -x "$n" ] && exec "$n" "$@"
done
n=$(ls -d "$HOME"/.nvm/versions/node/v*/bin/node "$HOME"/.local/share/fnm/node-versions/v*/installation/bin/node 2>/dev/null | awk -F/v '{print $NF"\t"$0}' | sort -t. -k1,1n -k2,2n -k3,3n | tail -1 | cut -f2)
[ -x "$n" ] && exec "$n" "$@"
echo "Node.js isn't installed" >&2; exit 127
