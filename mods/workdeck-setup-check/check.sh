#!/bin/sh
# One check: looks for a program where the mod that uses it looks, and prints what it found as key=value lines.
#   check.sh <what> <quick|full> [folders]      quick: no version where the version doesn't matter
# It only reads. Of a sign-in it knows the exit code and nothing else. An app started from the Dock doesn't have
# the terminal's PATH: Herdr gives this script the PATH it gives to every mod.
here=$(cd "$(dirname "$0")" && pwd) mods=$(cd "$here/.." && pwd); data="$mods/../data"
what=$1 mode=$2; [ $# -gt 1 ] && shift 2 || shift $#
mac=; [ "$(uname)" = Darwin ] && mac=1
# For tests: a folder that stands for the computer (bin, home, opt), named in data/workdeck-setup-check/test-root.
R=; if [ -f "$data/workdeck-setup-check/test-root" ]; then
  R=$(cat "$data/workdeck-setup-check/test-root"); PATH="$R/bin:/usr/bin:/bin:/usr/sbin:/sbin" HOME="$R/home" SHELL=/bin/sh; export PATH HOME SHELL
fi
say() { [ -n "$2" ] && printf '%s=%s\n' "$1" "$(printf %s "$2" | head -n 1)"; return 0; }
# A program that doesn't answer is stopped after some seconds.
limit() {
  s=$1; shift; "$@" </dev/null & p=$!
  (sleep "$s"; kill "$p") >/dev/null 2>&1 & w=$!
  wait "$p" 2>/dev/null; r=$?; kill "$w" 2>/dev/null; wait "$w" 2>/dev/null; return $r
}
first() { for x in "$@"; do [ -n "$x" ] && [ -f "$x" ] && [ -x "$x" ] && { echo "$x"; return; }; done; }
version() { [ "$mode" = quick ] || say version "$(limit 6 "$@" 2>/dev/null)"; }
# macOS keeps a stand-in for git and python3 that only opens an installer when Apple's tools are missing.
standin() { [ -n "$mac" ] && [ "$1" = "/usr/bin/$2" ] && ! xcode-select -p >/dev/null 2>&1; }
size() { [ "$mode" = quick ] || say size "$(du -skc "$@" 2>/dev/null | tail -n 1 | cut -f1)"; }

case "$what" in
computer)
  say mac "$mac"
  say brew "$(first "$(command -v brew)" "$R/opt/homebrew/bin/brew" "$R/usr/local/bin/brew")"
  # Where a link to a program can go: a folder Herdr looks in and the person may write to.
  for d in "$HOME/.local/bin" "$HOME/bin" "$R/opt/homebrew/bin" "$R/usr/local/bin"; do
    case ":$PATH:" in *":$d:"*) [ -w "$d" ] && { say links "$d"; break; };; esac
  done;;
git)
  p=$(command -v git); standin "$p" git && { say standin 1; exit 0; }
  say path "$p"; [ -n "$p" ] && say version "$(limit 6 git --version 2>/dev/null)";;
node)
  # node.sh is how every mod starts Node.
  say path "$(limit 6 sh "$mods/workdeck-topbar/node.sh" -p process.execPath 2>/dev/null)"
  say version "$(limit 6 sh "$mods/workdeck-topbar/node.sh" --version 2>/dev/null)";;
agents)
  # Agents start in the person's own shell, so that shell is asked, once for all three.
  ask='for a in claude kilo opencode; do p=$(command -v $a 2>/dev/null | head -n 1); [ -n "$p" ] || continue; printf "\n@@%s.path=%s\n" $a "$p"; '
  [ "$mode" = quick ] || ask="$ask"'printf "\n@@%s.version=%s\n" $a "$($a --version 2>/dev/null | head -n 1)"; '
  # The profile of a shell may print things of its own: only marked lines count.
  limit 12 "${SHELL:-/bin/sh}" -ic "exec sh -c '$(printf %s "$ask done" | sed "s/'/'\\\\''/g")'" 2>/dev/null | sed -n 's/^@@//p'
  [ -f "$HOME/.config/kilo/plugin/herdr-status.js" ] && say kilo.plugin 1;;
gh)
  p=$(command -v gh); say path "$p"
  for f in "$@"; do git -C "$f" config --get-regexp '^remote\..*\.url$' 2>/dev/null | grep -q 'github\.com' && { say used 1; break; }; done
  [ -n "$p" ] || exit 0
  say version "$(limit 6 gh --version 2>/dev/null)"
  # Without a connection "auth status" fails too: a sign-in that is there but can't be confirmed isn't "not signed in".
  if limit 8 gh auth status >/dev/null 2>&1; then say auth yes; elif limit 4 gh auth token >/dev/null 2>&1; then say auth unsure; else say auth no; fi;;
helper)
  [ -f "$mods/branch-pr/mod.json" ] || { say hide 1; exit 0; }
  h="$mods/branch-pr/bin/herdr-pr"; [ -n "$R" ] && h="$R/herdr-pr"
  [ -x "$h" ] || exit 0; say path "$h"
  # Without a request it prints how it is used; one for another kind of computer can't start (126, 127).
  limit 4 "$h" >/dev/null 2>&1; c=$?; [ $c -eq 126 ] || [ $c -eq 127 ] || say runs 1;;
docker)
  p=$(command -v docker); say path "$p"; [ -e "$HOME/.docker" ] && say used 1
  for a in Docker OrbStack; do [ -d "$R/Applications/$a.app" ] && say "app.$a" 1; done
  [ -n "$p" ] || exit 0
  say version "$(limit 4 docker --version 2>/dev/null)"; say context "$(limit 4 docker context show 2>/dev/null)"
  say server "$(limit 6 docker version --format '{{.Server.Version}}' 2>/dev/null)";;
psql)
  # The places and their order are those of workdeck-db-explorer/saved.js.
  p=$(first "$R/opt/homebrew/opt/libpq/bin/psql" "$(command -v psql)" "$R"/opt/homebrew/opt/postgresql@*/bin/psql "$R/usr/local/opt/libpq/bin/psql" "$R"/usr/local/opt/postgresql@*/bin/psql "$R/Applications/Postgres.app/Contents/Versions/latest/bin/psql")
  # Whether there are saved connections, by the file's size: it isn't read.
  c="$data/workdeck-db-explorer/connections.json"; [ -f "$c" ] && [ "$(wc -c < "$c")" -gt 8 ] && say used 1
  say path "$p"; [ -n "$p" ] && version "$p" --version;;
python)
  p=$(command -v python3); [ -f "$data/workdeck-db-explorer/sqlite-files.json" ] && say used 1
  standin "$p" python3 && { say standin 1; exit 0; }
  say path "$p"; [ -n "$p" ] && version python3 --version;;
kubectl)
  # The places are those of kube/kube.js.
  PATH="$HOME/google-cloud-sdk/bin:$R/opt/homebrew/share/google-cloud-sdk/bin:$R/usr/local/share/google-cloud-sdk/bin:$R/usr/lib/google-cloud-sdk/bin:$R/snap/bin:$HOME/.local/bin:$HOME/bin:$HOME/.krew/bin:$R/opt/homebrew/bin:$R/opt/homebrew/sbin:$R/usr/local/bin:$PATH"
  p=$(command -v kubectl); [ -e "$HOME/.kube/config" ] && say used 1
  say path "$p"; [ -n "$p" ] && version "$p" version --client;;
k6)
  # The folders of workdeck-tests/node.sh: an app started from the Dock doesn't have the terminal's PATH.
  p=$(PATH="$PATH:$R/opt/homebrew/bin:$R/usr/local/bin:$HOME/.local/bin:$HOME/go/bin"; command -v k6)
  # Used when a space has tests with an API case.
  for f in "$@"; do
    [ -f "$f/tests/config.yaml" ] && cat "$f"/tests/cases/*.yaml "$f"/tests/cases/*.yml 2>/dev/null | grep -Eq "(^|[{,[:space:]-])type:[[:space:]]*[\"']?api([\"'[:space:],}#]|\$)" && { say used 1; break; }
  done
  say path "$p"; [ -n "$p" ] && version "$p" version;;
figcraft)
  [ -f "$mods/workdeck-figcraft/paths.mjs" ] || { say hide 1; exit 0; }
  v=$(sed -n 's/^export const VERSION = "\([^"]*\)".*/\1/p' "$mods/workdeck-figcraft/paths.mjs"); d="$data/workdeck-figcraft"
  [ -d "$d" ] && say used 1; [ -d "$d/web" ] && say some 1
  if [ -n "$v" ] && [ -f "$d/web/figcraft-web-$v/index.html" ] && { [ -z "$mac" ] || [ -f "$d/cli/figcraft-cli-$v-macos-universal/figcraft-cli" ]; }; then
    say ready 1; say version "$v"; size "$d/web/figcraft-web-$v" "$d/cli/figcraft-cli-$v-macos-universal"
  fi;;
draw)
  [ -f "$mods/workdeck-draw/mod.json" ] || { say hide 1; exit 0; }
  d="$data/workdeck-draw"; [ -d "$d" ] && say used 1; [ -f "$mods/workdeck-draw/setup.mjs" ] && say setup 1
  for f in "$d"/versions/*/ready.json; do [ -f "$f" ] && { say ready 1; size "$(dirname "$f")"; }; done;;
drawio)
  [ -f "$mods/workdeck-diagram/mod.json" ] || { say hide 1; exit 0; }
  d="$data/workdeck-diagram"; [ -d "$d" ] && say used 1; [ -f "$mods/workdeck-diagram/setup.mjs" ] && say setup 1
  v=$(sed -n 's/^ "version": "\([^"]*\)".*/\1/p' "$mods/workdeck-diagram/lock.json" 2>/dev/null | head -1); [ -d "$d/versions" ] && say some 1
  [ -n "$v" ] && [ -f "$d/versions/$v/ready.json" ] && { say ready 1; say version "$v"; size "$d/versions/$v"; };;
chrome)
  [ -n "$mac" ] && [ -f "$mods/yt-music/mod.json" ] || { say hide 1; exit 0; }
  for a in "$R/Applications/Google Chrome.app" "$HOME/Applications/Google Chrome.app"; do
    [ -d "$a" ] || continue; say path "$a"; say version "$(defaults read "$a/Contents/Info" CFBundleShortVersionString 2>/dev/null)"; break
  done
  # What the player last saw in Chrome.
  grep -qs '"js-off"' "$data/yt-music/state.json" && say jsoff 1;;
esac
exit 0
