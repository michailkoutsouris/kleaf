import { Badge } from "@/components/ui/badge";
import type { PurchaseOrderStatus } from "@/lib/storage";
import { defineVocabulary } from "@/lib/vocabulary";

// Colour is the status: the accent marks the one an order waits in for its
// delivery, the semantic tones what their names say, the rest stay neutral.
export const PO_STATUS = defineVocabulary<PurchaseOrderStatus>({
  draft: { label: "Draft", tone: "neutral" },
  pending: { label: "Pending", tone: "neutral" },
  approved: { label: "Approved", tone: "neutral" },
  ordered: { label: "Ordered", tone: "info" },
  partial: { label: "Partial", tone: "warning" },
  received: { label: "Received", tone: "success" },
  cancelled: { label: "Cancelled", tone: "danger" },
  closed: { label: "Closed", tone: "neutral" },
});

export const PurchaseOrderStatusBadge = ({ status }: { status: PurchaseOrderStatus | string }) => (
  <Badge tone={PO_STATUS.tone(status) ?? "neutral"}>{PO_STATUS.label(status)}</Badge>
);
