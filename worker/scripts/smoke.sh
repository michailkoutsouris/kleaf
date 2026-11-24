#!/usr/bin/env bash
# Phase 0 end-to-end smoke test against a running `wrangler dev` (localhost:8787).
# Proves: standalone Better Auth signup + org, Customers CRUD through the new
# RPC transport, server idempotency (duplicate clientMutationId), and soft delete.
set -euo pipefail

BASE="${BASE:-http://localhost:8787}"
JAR="$(mktemp)"
EMAIL="lfst-cus-$(date +%s)@example.com"
PASS="correct-horse-battery-staple"

# Better Auth enforces an Origin check on POST; use a trusted origin.
ORIGIN="${ORIGIN:-http://localhost:8080}"
say() { printf "\n\033[1;36m== %s\033[0m\n" "$1"; }
post() { curl -s -b "$JAR" -c "$JAR" -H "Content-Type: application/json" -H "Origin: $ORIGIN" -X POST "$BASE$1" -d "$2"; }
get()  { curl -s -b "$JAR" -c "$JAR" -H "Origin: $ORIGIN" "$BASE$1"; }

say "health + version"
get /health; echo; get /version.json; echo

say "sign up (email/password)"
post /api/auth/sign-up/email "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"name\":\"LFST Tester\"}"; echo

say "create organization"
post /api/auth/organization/create "{\"name\":\"LFST Org\",\"slug\":\"lfst-$(date +%s)\"}"; echo

say "user context"
get /api/user/context; echo

CMID="cmid-$(date +%s)"
say "create customer (clientMutationId=$CMID)"
CREATE=$(post /api/rpc/customers.upsertCustomer "{\"customerType\":\"individual\",\"fullName\":\"LFST Alice\",\"country\":\"GRC\",\"customerSegment\":\"new\",\"preferredContactMethod\":\"email\",\"marketingConsent\":false,\"clientMutationId\":\"$CMID\",\"syncId\":\"sync-$CMID\"}")
echo "$CREATE"
PUBID=$(echo "$CREATE" | sed -n 's/.*"publicId":"\([^"]*\)".*/\1/p')
echo "-> publicId=$PUBID"

say "DUPLICATE create with same clientMutationId (must return same row, no dupe)"
post /api/rpc/customers.upsertCustomer "{\"customerType\":\"individual\",\"fullName\":\"LFST Alice DUP\",\"country\":\"GRC\",\"customerSegment\":\"new\",\"preferredContactMethod\":\"email\",\"marketingConsent\":false,\"clientMutationId\":\"$CMID\",\"syncId\":\"sync-$CMID\"}"; echo

say "list customers (expect exactly 1)"
LIST=$(post /api/rpc/customers.listCustomers "{}"); echo "$LIST"
COUNT=$(echo "$LIST" | { grep -o '"publicId"' || true; } | wc -l | tr -d ' ')
echo "-> count=$COUNT"

say "edit customer (update path)"
post /api/rpc/customers.upsertCustomer "{\"id\":\"$PUBID\",\"customerType\":\"individual\",\"fullName\":\"LFST Alice Edited\",\"country\":\"GRC\",\"customerSegment\":\"vip\",\"preferredContactMethod\":\"phone\",\"marketingConsent\":true,\"clientMutationId\":\"cmid-edit-$(date +%s)\",\"syncId\":\"sync-$CMID\"}"; echo

say "stats"
post /api/rpc/customers.getCustomerStats "{}"; echo

say "delete customer"
post /api/rpc/customers.deleteCustomer "{\"id\":\"$PUBID\",\"clientMutationId\":\"cmid-del-$(date +%s)\",\"syncId\":\"sync-$CMID\"}"; echo

say "list after delete (expect 0)"
LIST2=$(post /api/rpc/customers.listCustomers "{}")
COUNT2=$(echo "$LIST2" | { grep -o '"publicId"' || true; } | wc -l | tr -d ' ')
echo "$LIST2"; echo "-> count=$COUNT2"

say "RESULT"
if [ "$COUNT" = "1" ] && [ "$COUNT2" = "0" ]; then
  echo "PASS: create=1, after-delete=0, idempotent duplicate handled"
else
  echo "FAIL: count=$COUNT count2=$COUNT2"; exit 1
fi
rm -f "$JAR"
