#!/bin/sh
# The Tests command as one path, for people and agents: sh tests.sh state --brief
# It runs tests.mjs beside it through node.sh; arguments, standard input and the exit code pass through.
here=$(dirname -- "$0")
# TESTS_COMMAND: how the hints of `why` name this command, so that an agent can run them as they are.
TESTS_COMMAND="sh \"$here/tests.sh\"" exec /bin/sh "$here/node.sh" "$here/tests.mjs" "$@"
