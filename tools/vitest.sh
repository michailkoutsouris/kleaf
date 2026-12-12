#!/bin/sh
# The one way the window, tools and desktop tests run: vitest on Bun. Node 25+
# has its own global localStorage, which shadows jsdom's and breaks the tests.
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname "$0")" && pwd)
REPO_ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
BUN_BIN=${npm_execpath:-$(command -v bun)}

exec "$BUN_BIN" "$REPO_ROOT/node_modules/vitest/vitest.mjs" "$@"
