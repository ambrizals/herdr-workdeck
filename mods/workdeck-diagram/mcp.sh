#!/bin/sh
# The diagram tools for an agent (MCP over stdin and stdout). See diagram.mjs.
here=$(cd "$(dirname "$0")" && pwd -P)
exec /bin/sh "$here/../workdeck-topbar/node.sh" "$here/diagram.mjs" mcp
