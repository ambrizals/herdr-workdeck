#!/bin/sh
# A space in a window of its own: a second Herdr with a home of its own and the same herdr-core, so its terminals and
# tabs are the same ones. That home links to this one's mods, layouts and themes.
#   own.sh open <home> <space> | show <home> <space> | back <home> <space> | list <home> | main <home> | go <home> <space> <pane>
set -u
umask 077
what=$1 main=$2 space=${3:-}
all="$main-windows"
case "$space" in *[!A-Za-z0-9]*) echo "Not a space of this computer" >&2; exit 2;; esac
[ -n "$space" ] || [ "$what" = list ] || [ "$what" = main ] || exit 2
own="$all/$(printf %s "$space" | tail -c 10)"
app=$(command -v herdr-app || echo "$HOME/.local/bin/herdr-app")
# The process of a window, when it still runs.
alive() { p=$(cat "$1/pid" 2>/dev/null) && [ -n "$p" ] && ps -p "$p" -o comm= 2>/dev/null | grep -qi herdr && echo "$p"; }
front() {
  [ "$(uname)" = Darwin ] || return 0
  osascript -l JavaScript -e 'function run(a) { ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(a[0])).activateWithOptions(3) }' "$1" >/dev/null
}
case "$what" in
list)
  for d in "$all"/*/; do d=${d%/}; [ -f "$d/only.json" ] && alive "$d" >/dev/null && cat "$d/only.json" && echo; done; exit 0;;
go)
  p=$(alive "$own") || exit 3
  case "${4:-}" in ""|*[!A-Za-z0-9]*) exit 2;; esac
  HERDR_APP_HOME="$own" "$app" do pane.focus "{\"pane\":\"$4\"}" >/dev/null || exit 1
  front "$p";;
main) p=$(lsof -t "$main/herdr-app.sock" 2>/dev/null | head -1); [ -n "$p" ] || exit 3; front "$p";;
show) p=$(alive "$own") || exit 3; front "$p";;
back)
  p=$(alive "$own") || exit 0
  HERDR_APP_HOME="$own" "$app" do app.quit >/dev/null 2>&1
  for i in 1 2 3 4 5 6 7 8 9 10; do alive "$own" >/dev/null || exit 0; sleep 0.3; done
  echo "Its window didn't close" >&2; exit 1;;
open)
  if p=$(alive "$own"); then front "$p"; exit 0; fi
  mkdir -p "$own/mods" "$own/data" "$own/layouts"
  # Links only: what was linked before may be gone, or new.
  find "$own/mods" "$own/data" "$own/layouts" -maxdepth 1 -type l -exec rm {} +
  for m in "$main"/mods/*/; do m=${m%/}; n=${m##*/}; [ "$n" = cockpit-browser ] || ln -s "$m" "$own/mods/$n"; done
  [ -d "$main/mods/cockpit-browser" ] && ln -s "$main/mods/workdeck-spaces/own/browser" "$own/mods/cockpit-browser"
  # What a mod keeps is shared, except what belongs to one window.
  for m in "$main"/data/*/; do m=${m%/}; n=${m##*/}
    case "$n" in workdeck-spaces|cockpit|cockpit-browser|yt-music|workdeck-yt-queue|frame-*) ;; *) [ -e "$own/data/$n" ] || ln -s "$m" "$own/data/$n";; esac
  done
  # Its layout, panels and keys are its own (own.mjs).
  rm -f "$own"/layouts/*.json
  for f in "$main"/layouts/*.json; do ln -s "$f" "$own/layouts/${f##*/}"; done
  for f in themes icons frame; do [ -e "$main/$f" ] && ln -sfn "$main/$f" "$own/$f"; done
  for f in installed.json settings.json programs.json seen.json update-notes.json; do [ -f "$main/$f" ] && cp "$main/$f" "$own/$f"; done
  /bin/sh "$main/mods/workdeck-topbar/node.sh" "$main/mods/workdeck-spaces/own.mjs" "$main" "$own" "$space" || exit 1
  rm -f "$own/pid"
  if [ "$(uname)" = Darwin ]; then
    bundle=$(readlink "$app" || echo "$app"); bundle=${bundle%/Contents/*}
    open -n -a "$bundle" --env "HERDR_APP_HOME=$own" --env HERDR_APP_NO_UPDATE=1 --env "HOME=$HOME" --env "PATH=$PATH"
  else
    HERDR_APP_HOME="$own" HERDR_APP_NO_UPDATE=1 nohup setsid "$app" >/dev/null 2>&1 &
  fi
  # The one that answers there is the one holding its socket.
  for i in $(seq 1 50); do
    if HERDR_APP_HOME="$own" "$app" status >/dev/null 2>&1; then
      p=$(lsof -t "$own/herdr-app.sock" 2>/dev/null | head -1)
      [ -n "$p" ] && { echo "$p" > "$own/pid"; exit 0; }
    fi
    sleep 0.2
  done
  echo "The new window didn't start" >&2; exit 1;;
*) exit 2;;
esac
