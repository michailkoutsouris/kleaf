import { Badge } from "@/components/ui/badge";
import type { PurchaseOrderStatus } from "@/lib/purchase-orders-storage";
import { defineVocabulary } from "@/lib/vocabulary";
import { PURCHASE_ORDER_STATUSES } from "@/shared/vocabularies";

// Colour is the status: the accent marks the one an order waits in for its
// delivery, the semantic tones what their names say, the rest stay neutral.
export const PO_STATUS = defineVocabulary(PURCHASE_ORDER_STATUSES.entries);

export const PurchaseOrderStatusBadge = ({ status }: { status: PurchaseOrderStatus | string }) => (
  <Badge tone={PO_STATUS.tone(status) ?? "neutral"}>{PO_STATUS.label(status)}</Badge>
);
