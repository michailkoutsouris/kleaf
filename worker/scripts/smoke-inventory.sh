#!/usr/bin/env bash
# Inventory suppliers + categories smoke test against `wrangler dev` on Neon.
set -euo pipefail
BASE="${BASE:-http://localhost:8787}"; ORIGIN="${ORIGIN:-http://localhost:8080}"
JAR="$(mktemp)"; EMAIL="lfst-inv-$(date +%s)@example.com"; PASS="correct-horse-battery-staple"
say() { printf "\n\033[1;36m== %s\033[0m\n" "$1"; }
post() { curl -s -b "$JAR" -c "$JAR" -H "Content-Type: application/json" -H "Origin: $ORIGIN" -X POST "$BASE$1" -d "$2"; }
count() { echo "$1" | { grep -o "$2" || true; } | wc -l | tr -d ' '; }
FAILED=0
expect() { if echo "$2" | grep -q "$3"; then printf "  \033[32mok\033[0m %s\n" "$1"; else printf "  \033[31mFAIL\033[0m %s — %s\n" "$1" "$2"; FAILED=1; fi; }

say "signup + org"
post /api/auth/sign-up/email "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"name\":\"Inv\"}" >/dev/null
post /api/auth/organization/create "{\"name\":\"Inv Org\",\"slug\":\"inv-$(date +%s)\"}" >/dev/null

say "supplier: create with contact"
SCMID="sup-$(date +%s)"
S=$(post /api/rpc/inventory.upsertInventorySupplier "{\"name\":\"Acme Parts\",\"taxId\":\"EL999\",\"creditLimit\":5000.50,\"currency\":\"usd\",\"contacts\":[{\"name\":\"Bob\",\"email\":\"bob@acme.test\",\"isPrimary\":true}],\"clientMutationId\":\"$SCMID\",\"syncId\":\"sync-$SCMID\"}")
expect "supplier name" "$S" '"name":"Acme Parts"'
expect "currency normalized USD" "$S" '"currency":"USD"'
expect "creditLimit preserved" "$S" '"creditLimit":5000.5'
expect "contact present" "$S" '"name":"Bob"'
expect "counts zero" "$S" '"itemCount":0'
SUP=$(echo "$S" | sed -n 's/.*"id":"\(SUP-[^"]*\)".*/\1/p' | head -1)
echo "  SUP=$SUP"

say "supplier: idempotent duplicate"
expect "dup returns Acme" "$(post /api/rpc/inventory.upsertInventorySupplier "{\"name\":\"SHOULD NOT CHANGE\",\"clientMutationId\":\"$SCMID\",\"syncId\":\"sync-$SCMID\"}")" '"name":"Acme Parts"'

say "supplier: get (contacts included)"
expect "get has contact Bob" "$(post /api/rpc/inventory.getInventorySupplier "{\"id\":\"$SUP\"}")" '"name":"Bob"'

say "supplier: list (1) + core list"
L=$(post /api/rpc/inventory.listInventorySuppliers '{}')
[ "$(count "$L" '"id":"SUP-')" = "1" ] && echo "  ok list=1" || { echo "  FAIL list=$(count "$L" '"id":"SUP-')"; FAILED=1; }
expect "core list has Acme" "$(post /api/rpc/inventory.listCoreSuppliers '{}')" '"name":"Acme Parts"'

say "supplier: edit -> replaces contacts"
E=$(post /api/rpc/inventory.upsertInventorySupplier "{\"id\":\"$SUP\",\"name\":\"Acme Parts Ltd\",\"contacts\":[{\"name\":\"Carol\"}],\"clientMutationId\":\"edit-$(date +%s)\",\"syncId\":\"sync-$SCMID\"}")
expect "renamed" "$E" '"name":"Acme Parts Ltd"'
expect "new contact Carol" "$E" '"name":"Carol"'
GET=$(post /api/rpc/inventory.getInventorySupplier "{\"id\":\"$SUP\"}")
[ "$(count "$GET" '"name":"Bob"')" = "0" ] && echo "  ok old contact removed" || { echo "  FAIL old contact remains"; FAILED=1; }

say "category: create parent + child"
PCMID="cat-$(date +%s)"
P=$(post /api/rpc/inventory.upsertInventoryCategory "{\"name\":\"Engine\",\"sortOrder\":1,\"clientMutationId\":\"$PCMID\",\"syncId\":\"sync-$PCMID\"}")
PAR=$(echo "$P" | sed -n 's/.*"id":"\(CTG-[^"]*\)".*/\1/p' | head -1)
expect "parent created" "$P" '"name":"Engine"'
CH=$(post /api/rpc/inventory.upsertInventoryCategory "{\"name\":\"Pistons\",\"parentId\":\"$PAR\",\"clientMutationId\":\"child-$(date +%s)\"}")
expect "child has parentId" "$CH" "\"parentId\":\"$PAR\""
LC=$(post /api/rpc/inventory.listInventoryCategories '{}')
[ "$(count "$LC" '"id":"CTG-')" = "2" ] && echo "  ok categories=2" || { echo "  FAIL categories=$(count "$LC" '"id":"CTG-')"; FAILED=1; }

say "category: bad parent -> 404"
expect "missing parent rejected" "$(post /api/rpc/inventory.upsertInventoryCategory '{"name":"X","parentId":"CTG-ZZZZZZZZ","clientMutationId":"bad-'"$(date +%s)"'"}')" 'Parent category not found'

say "item: create with stock (category linked, no supplier)"
ICMID="itm-$(date +%s)"
I=$(post /api/rpc/inventory.upsertInventoryItem "{\"sku\":\"SKU-1\",\"name\":\"Bolt\",\"categoryId\":\"$PAR\",\"costPrice\":1.25,\"sellingPrice\":3.5,\"currentStock\":10,\"minimumStock\":2,\"clientMutationId\":\"$ICMID\",\"syncId\":\"sync-$ICMID\"}")
expect "item name" "$I" '"name":"Bolt"'
expect "costPrice real" "$I" '"costPrice":1.25'
expect "currentStock 10" "$I" '"currentStock":10'
expect "category linked" "$I" "\"categoryId\":\"$PAR\""
expect "not low stock" "$I" '"lowStock":false'
ITM=$(echo "$I" | sed -n 's/.*"id":"\(ITM-[^"]*\)".*/\1/p' | head -1)
echo "  ITM=$ITM"

say "item: initial stock movement recorded"
expect "initial movement present" "$(post /api/rpc/inventory.listStockMovements "{\"itemId\":\"$ITM\"}")" '"movementType":"initial"'

say "stock movement: in 5 -> 15"
expect "in -> 15" "$(post /api/rpc/inventory.createStockMovement "{\"itemId\":\"$ITM\",\"movementType\":\"in\",\"quantity\":5,\"clientMutationId\":\"in-$(date +%s)\",\"syncId\":\"MOV-AAAA1111\"}")" '"stockAfter":15'

say "stock movement: out 3 -> 12"
expect "out -> 12" "$(post /api/rpc/inventory.createStockMovement "{\"itemId\":\"$ITM\",\"movementType\":\"out\",\"quantity\":3,\"clientMutationId\":\"out-$(date +%s)\",\"syncId\":\"MOV-BBBB2222\"}")" '"stockAfter":12'

say "stock movement: insufficient -> 409"
expect "insufficient rejected" "$(post /api/rpc/inventory.createStockMovement "{\"itemId\":\"$ITM\",\"movementType\":\"out\",\"quantity\":100,\"clientMutationId\":\"bad-$(date +%s)\",\"syncId\":\"MOV-CCCC3333\"}")" 'Insufficient stock'

say "stock movement: idempotent (same syncId MOV-AAAA1111 -> no re-apply)"
expect "dup movement still 15" "$(post /api/rpc/inventory.createStockMovement "{\"itemId\":\"$ITM\",\"movementType\":\"in\",\"quantity\":999,\"clientMutationId\":\"in2-$(date +%s)\",\"syncId\":\"MOV-AAAA1111\"}")" '"stockAfter":15'

say "stock count reconcile: counted 20 -> adjustment, item=20"
RC=$(post /api/rpc/inventory.reconcileStockCount "{\"syncId\":\"STK-AAAA1111\",\"items\":[{\"itemId\":\"$ITM\",\"countItemId\":\"SCI-AAAA1111\",\"movementId\":\"MOV-DDDD4444\",\"countedQuantity\":20}],\"clientMutationId\":\"rc-$(date +%s)\"}")
expect "adjustment movement" "$RC" '"movementType":"adjustment"'
expect "item now 20" "$(post /api/rpc/inventory.getInventoryItem "{\"id\":\"$ITM\"}")" '"currentStock":20'

say "stock count: idempotent (same STK id -> no double adjust)"
post /api/rpc/inventory.reconcileStockCount "{\"syncId\":\"STK-AAAA1111\",\"items\":[{\"itemId\":\"$ITM\",\"countItemId\":\"SCI-AAAA1111\",\"countedQuantity\":999}],\"clientMutationId\":\"rc2-$(date +%s)\"}" >/dev/null
expect "still 20 after dup reconcile" "$(post /api/rpc/inventory.getInventoryItem "{\"id\":\"$ITM\"}")" '"currentStock":20'

say "low stock: zero-stock item appears"
post /api/rpc/inventory.upsertInventoryItem "{\"sku\":\"SKU-2\",\"name\":\"Washer\",\"currentStock\":0,\"minimumStock\":5,\"clientMutationId\":\"itm2-$(date +%s)\"}" >/dev/null
expect "washer is low stock" "$(post /api/rpc/inventory.listLowStockItems '{}')" '"name":"Washer"'

say "item: delete"
expect "item delete ok" "$(post /api/rpc/inventory.deleteInventoryItem "{\"id\":\"$ITM\",\"clientMutationId\":\"idel-$(date +%s)\"}")" '"success":true'

say "supplier: delete"
expect "delete ok" "$(post /api/rpc/inventory.deleteInventorySupplier "{\"id\":\"$SUP\",\"clientMutationId\":\"del-$(date +%s)\"}")" '"success":true'
# Assert the deleted supplier is no longer retrievable (getInventorySupplier
# filters tombstones). NOTE: listInventorySuppliers can briefly still show it —
# Neon HTTP list reads are eventually consistent — which the local-first client
# tolerates (it updates local projections, not server re-reads).
expect "deleted supplier not retrievable" "$(post /api/rpc/inventory.getInventorySupplier "{\"id\":\"$SUP\"}")" '^null$'

rm -f "$JAR"
say "RESULT"; [ "$FAILED" = "0" ] && echo "ALL PASS" || { echo "SOME FAILED"; exit 1; }
