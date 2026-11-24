#!/bin/sh
# ─────────────────────────────────────────────────────────────────
# Run E2E tests against the local Vite + Cloudflare Worker dev servers.
#
# Usage:
#   ./e2e/run-e2e.sh
#   BASE_URL=http://localhost:8080 ./e2e/run-e2e.sh tests/signup.spec.ts
#
# Prerequisites:
#   - `bun run --cwd worker dev` is listening on WORKER_URL
#   - `bun run dev` is listening on BASE_URL
#   - `bun install --cwd e2e` and `bunx playwright install chromium` ran once
# ─────────────────────────────────────────────────────────────────
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

BASE_URL="${BASE_URL:-http://localhost:8080}"
WORKER_URL="${WORKER_URL:-http://localhost:8787}"

if ! curl -fsS --max-time 5 "$WORKER_URL/health" >/dev/null; then
  echo "Worker health check failed. Start: bun run --cwd worker dev" >&2
  exit 1
fi
if ! curl -fsS --max-time 5 "$BASE_URL/login" >/dev/null; then
  echo "Vite frontend check failed. Start: bun run dev" >&2
  exit 1
fi

cd "$SCRIPT_DIR"
BASE_URL="$BASE_URL" exec bunx playwright test --reporter=list "$@"
