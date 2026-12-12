#!/bin/sh
# Follows the quickstart in CONTRIBUTING.md as written, in a fresh clone of
# this checkout's HEAD in a temporary folder. CI runs it on a clean runner with
# no secrets. Two adaptations: the clone comes from this checkout instead of
# GitHub, and `bun run desktop`, which runs until you quit the app, is stopped
# once the app has stayed up for $APP_SECONDS seconds (it fails if the app
# exits earlier).
# Usage: tools/quickstart.sh   (on Linux CI, under xvfb-run)
#        tools/quickstart.sh --steps   prints the commands it would run
set -eu

repo=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)

# The commands between the quickstart markers, one a line, comments dropped.
quickstart_steps() {
  awk '/<!-- quickstart -->/ { inside = 1; next } /<!-- \/quickstart -->/ { inside = 0 } inside && !/^```/' \
    "$repo/CONTRIBUTING.md" | sed 's/[[:space:]]*#.*$//' | grep -v '^[[:space:]]*$' || true
}

if [ "${1:-}" = "--steps" ]; then
  quickstart_steps
  exit 0
fi

work=$(mktemp -d)
APP_SECONDS=${APP_SECONDS:-20}
steps="$work/steps"
quickstart_steps > "$steps"
[ -s "$steps" ] || { echo "No quickstart block in CONTRIBUTING.md" >&2; exit 1; }

kill_tree() {
  for child in $(pgrep -P "$1" || true); do kill_tree "$child"; done
  kill "$1" 2>/dev/null || true
}

run_app() {
  user_data="$work/user-data"
  KLEAF_USER_DATA_DIR="$user_data" sh -c "$1" </dev/null >"$work/app.log" 2>&1 &
  pid=$!
  # The app has started once Electron writes to its user-data folder.
  until [ -n "$(ls -A "$user_data" 2>/dev/null)" ]; do
    kill -0 "$pid" 2>/dev/null || { cat "$work/app.log"; echo "The app exited before it started" >&2; exit 1; }
    sleep 1
  done
  sleep "$APP_SECONDS"
  kill -0 "$pid" 2>/dev/null || { cat "$work/app.log"; echo "The app exited within ${APP_SECONDS}s of starting" >&2; exit 1; }
  kill_tree "$pid"
  wait "$pid" 2>/dev/null || true
  echo "The app started and ran for ${APP_SECONDS}s."
}

cd "$work"
while IFS= read -r step; do
  echo "+ $step"
  case "$step" in
    "git clone "*) git clone -q "$repo" "$(basename "${step##* }" .git)" </dev/null ;;
    "cd "*) cd "${step#cd }" ;;
    "bun run desktop") run_app "$step" ;;
    *) sh -c "$step" </dev/null ;;
  esac
done < "$steps"

echo "Quickstart passed in $work"
