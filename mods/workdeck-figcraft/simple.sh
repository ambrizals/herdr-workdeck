#!/bin/sh
# A few easy design tools for an agent on a small model (MCP over stdin and stdout). See simple.mjs.
here=$(cd "$(dirname "$0")" && pwd -P)
exec /bin/sh "$here/../workdeck-topbar/node.sh" "$here/simple.mjs" mcp
