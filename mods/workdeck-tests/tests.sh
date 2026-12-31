#!/bin/sh
# The Tests command as one path, for people and agents: sh tests.sh state --brief
# It runs tests.mjs beside it through node.sh; arguments, standard input and the exit code pass through.
here=$(dirname -- "$0")
exec /bin/sh "$here/node.sh" "$here/tests.mjs" "$@"
