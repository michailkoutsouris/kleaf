import { Badge, type BadgeProps } from "@/components/ui/badge";
import { t } from "@/lib/i18n";
import type { PurchaseOrderStatus } from "@/lib/storage";

export const PO_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  draft: "Draft",
  pending: "Pending",
  approved: "Approved",
  ordered: "Ordered",
  partial: "Partial",
  received: "Received",
  cancelled: "Cancelled",
  closed: "Closed",
};

// Colour is the status: the accent marks the one an order waits in for its
// delivery, the semantic tones what their names say, the rest stay neutral.
export const PO_STATUS_BADGE: Record<PurchaseOrderStatus, BadgeProps["variant"]> = {
  draft: "outline",
  pending: "secondary",
  approved: "secondary",
  ordered: "default",
  partial: "warning",
  received: "success",
  cancelled: "destructive",
  closed: "outline",
};

export const purchaseOrderStatusLabel = (status: PurchaseOrderStatus | string) =>
  t(PO_STATUS_LABELS[status as PurchaseOrderStatus] ?? status);

export const PurchaseOrderStatusBadge = ({ status }: { status: PurchaseOrderStatus | string }) => (
  <Badge variant={PO_STATUS_BADGE[status as PurchaseOrderStatus] ?? "outline"}>
    {purchaseOrderStatusLabel(status)}
  </Badge>
);
