#!/bin/sh
# The drawing tools for an agent (MCP over stdin and stdout). See draw.mjs.
here=$(cd "$(dirname "$0")" && pwd -P)
exec /bin/sh "$here/../workdeck-topbar/node.sh" "$here/draw.mjs" mcp
