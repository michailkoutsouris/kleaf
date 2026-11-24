#!/usr/bin/env bash
# Extended smoke test: personnel + settings RPC + Phase 3 user/org endpoints,
# against a running `wrangler dev` (localhost:8787) backed by Neon.
set -euo pipefail

BASE="${BASE:-http://localhost:8787}"
ORIGIN="${ORIGIN:-http://localhost:8080}"
JAR="$(mktemp)"
EMAIL="lfst-dom-$(date +%s)@example.com"
PASS="correct-horse-battery-staple"

say() { printf "\n\033[1;36m== %s\033[0m\n" "$1"; }
post() { curl -s -b "$JAR" -c "$JAR" -H "Content-Type: application/json" -H "Origin: $ORIGIN" -X POST "$BASE$1" -d "$2"; }
put() { curl -s -b "$JAR" -c "$JAR" -H "Content-Type: application/json" -H "Origin: $ORIGIN" -X PUT "$BASE$1" -d "$2"; }
get() { curl -s -b "$JAR" -c "$JAR" -H "Origin: $ORIGIN" "$BASE$1"; }
count() { echo "$1" | { grep -o "$2" || true; } | wc -l | tr -d ' '; }

FAILED=0
expect() { # label, actual, needle
  if echo "$2" | grep -q "$3"; then printf "  \033[32mok\033[0m %s\n" "$1";
  else printf "  \033[31mFAIL\033[0m %s — got: %s\n" "$1" "$2"; FAILED=1; fi
}

say "signup + org"
post /api/auth/sign-up/email "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"name\":\"Dom Tester\"}" >/dev/null
post /api/auth/organization/create "{\"name\":\"Dom Org\",\"slug\":\"dom-$(date +%s)\"}" >/dev/null
CTX=$(get /api/user/context)
expect "context authenticated" "$CTX" '"hasOrganization":true'
expect "context has org id" "$CTX" '"activeOrganizationId":"'

say "settings: defaults -> update -> reflect"
expect "default base 100" "$(post /api/rpc/settings.getSettings '{}')" '"baseRegisterAmount":100'
post /api/rpc/settings.updateSettings "{\"baseRegisterAmount\":250.5,\"currency\":\"eur\",\"clientMutationId\":\"set-$(date +%s)\"}" >/dev/null
SET=$(post /api/rpc/settings.getSettings '{}')
expect "updated base 250.5 (real, not truncated)" "$SET" '"baseRegisterAmount":250.5'
expect "currency normalized EUR" "$SET" '"currency":"EUR"'

say "personnel: create"
PCMID="per-$(date +%s)"
CREATE=$(post /api/rpc/personnel.upsertPersonnel "{\"firstName\":\"John\",\"lastName\":\"Doe\",\"officialTitleUri\":\"uri:mechanic\",\"officialTitleCode\":\"7231\",\"officialTitleLabelEn\":\"Mechanic\",\"officialTitleLabelEl\":\"Μηχανικός\",\"iscoCode\":\"7231\",\"employmentType\":\"full_time\",\"employmentStatus\":\"active\",\"salaryAmount\":1850.75,\"clientMutationId\":\"$PCMID\",\"syncId\":\"sync-$PCMID\"}")
expect "created fullName" "$CREATE" '"fullName":"John Doe"'
expect "salary real preserved" "$CREATE" '"salaryAmount":1850.75'
PUB=$(echo "$CREATE" | sed -n 's/.*"publicId":"\(PER-[^"]*\)".*/\1/p')
echo "  publicId=$PUB"

say "personnel: idempotent duplicate (same clientMutationId)"
DUP=$(post /api/rpc/personnel.upsertPersonnel "{\"firstName\":\"SHOULD\",\"lastName\":\"NOTCHANGE\",\"officialTitleUri\":\"uri:mechanic\",\"officialTitleCode\":\"7231\",\"officialTitleLabelEn\":\"Mechanic\",\"officialTitleLabelEl\":\"Μηχανικός\",\"iscoCode\":\"7231\",\"employmentType\":\"full_time\",\"employmentStatus\":\"active\",\"clientMutationId\":\"$PCMID\",\"syncId\":\"sync-$PCMID\"}")
expect "duplicate returned original (no overwrite)" "$DUP" '"fullName":"John Doe"'

say "personnel: list (expect 1)"
LIST=$(post /api/rpc/personnel.listPersonnel '{}')
[ "$(count "$LIST" '"publicId"')" = "1" ] && echo "  ok list=1" || { echo "  FAIL list=$(count "$LIST" '"publicId"')"; FAILED=1; }

say "personnel: edit -> v2"
EDIT=$(post /api/rpc/personnel.upsertPersonnel "{\"id\":\"$PUB\",\"firstName\":\"Jane\",\"lastName\":\"Roe\",\"officialTitleUri\":\"uri:mechanic\",\"officialTitleCode\":\"7231\",\"officialTitleLabelEn\":\"Mechanic\",\"officialTitleLabelEl\":\"Μηχανικός\",\"iscoCode\":\"7231\",\"employmentType\":\"part_time\",\"employmentStatus\":\"on_leave\",\"clientMutationId\":\"edit-$(date +%s)\",\"syncId\":\"sync-$PCMID\"}")
expect "edited name" "$EDIT" '"fullName":"Jane Roe"'
expect "version bumped" "$EDIT" '"version":2'

say "personnel: delete -> list 0"
post /api/rpc/personnel.deletePersonnel "{\"id\":\"$PUB\",\"clientMutationId\":\"del-$(date +%s)\",\"syncId\":\"sync-$PCMID\"}" >/dev/null
LIST2=$(post /api/rpc/personnel.listPersonnel '{}')
[ "$(count "$LIST2" '"publicId"')" = "0" ] && echo "  ok list=0" || { echo "  FAIL list=$(count "$LIST2" '"publicId"')"; FAILED=1; }

say "user: preferences PUT -> context reflects"
put /api/user/preferences '{"theme":"dark","language":"en"}' >/dev/null
CTX2=$(get /api/user/context)
expect "theme dark" "$CTX2" '"theme":"dark"'
expect "language en" "$CTX2" '"language":"en"'

say "user: linked-accounts (credential excluded -> empty)"
expect "no linked social accounts" "$(get /api/user/linked-accounts)" '"accounts":\[\]'

say "org: current + update-metadata (owner)"
expect "org current ok" "$(get /api/organization/current)" '"role":"owner"'
put /api/organization/update-metadata '{"companyName":"Dom Co","taxId":"EL123456789","city":"Athens"}' >/dev/null
expect "metadata persisted (companyName)" "$(get /api/organization/current)" '"companyName":"Dom Co"'

say "reset-limit: 3 allowed then 429"
RE="reset-$(date +%s)@example.com"
post /api/signup/check-reset-limit "{\"email\":\"$RE\"}" >/dev/null
post /api/signup/check-reset-limit "{\"email\":\"$RE\"}" >/dev/null
post /api/signup/check-reset-limit "{\"email\":\"$RE\"}" >/dev/null
expect "4th attempt rate-limited" "$(post /api/signup/check-reset-limit "{\"email\":\"$RE\"}")" 'too_many_reset_attempts'

rm -f "$JAR"
say "RESULT"
[ "$FAILED" = "0" ] && echo "ALL PASS" || { echo "SOME FAILED"; exit 1; }
