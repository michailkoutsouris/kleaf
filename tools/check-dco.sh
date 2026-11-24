#!/bin/sh
# Fails when a non-merge commit in a revision range has no DCO sign-off
# ("Signed-off-by: Name <email>", as `git commit -s` writes it).
# Usage: tools/check-dco.sh <rev-range>   e.g. origin/main..HEAD, or HEAD for all
set -eu

range=${1:?usage: tools/check-dco.sh <rev-range>}
missing=0
for commit in $(git rev-list --no-merges "$range"); do
  if ! git log -1 --format=%B "$commit" | grep -Eq '^Signed-off-by: .+ <[^>]+@[^>]+>$'; then
    echo "::error::$(git log -1 --format='%h %s' "$commit") has no Signed-off-by line. Sign off with git commit -s (see the Developer Certificate of Origin)."
    missing=1
  fi
done
exit "$missing"
