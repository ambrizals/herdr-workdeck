#!/bin/sh
# Runs the command of a check in a terminal tab, after the person's click: it is shown first, and its exit code goes
# to a file for the setup check. Herdr's shell around it stays, so the tab can be used on.
#   run.sh <file> <command> [what to say when it worked]      (Tests adds Playwright this way too)
root="$(dirname "$0")/../../data/workdeck-setup-check/test-root" # only in tests, see check.sh
if [ -f "$root" ]; then root=$(cat "$root"); PATH="$root/bin:/usr/bin:/bin" HOME="$root/home" SHELL=/bin/sh; export PATH HOME SHELL; else
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"; export PATH; fi
trap : INT
# The result is shown over the first lines of the tab: nothing to read may be there.
printf '\n\n\n\n'
printf '\033[2m$\033[0m %s\n\n' "$2"
"${SHELL:-/bin/sh}" -ic "$2"; code=$?
mkdir -p "$(dirname "$1")" && printf %s "$code" > "$1"
if [ "$code" = 0 ]; then printf '\n\033[2m%s\033[0m\n' "${3:-Finished. The setup check looks again now.}"
else printf '\n\033[2mIt stopped with code %s. The lines above say why.\033[0m\n' "$code"; fi
exit 0
