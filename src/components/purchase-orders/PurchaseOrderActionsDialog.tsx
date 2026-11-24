import { useEffect, useState, type ComponentType } from "react";

import {
  ACTION_ACCENTS,
  ActionsDialog,
  type ActionsDialogOption,
} from "@/components/ui/actions-dialog";
import {
  ArrowLeft,
  CheckCircle2,
  PackageCheck,
  PaperPlaneRight,
  ShieldCheck,
} from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import type {
  PurchaseOrder,
  PurchaseOrderStatus,
} from "@/lib/storage";

const STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  draft: "Draft",
  pending: "Pending",
  approved: "Approved",
  ordered: "Ordered",
  partial: "Partial",
  received: "Received",
  cancelled: "Cancelled",
  closed: "Closed",
};
const STATUS_BADGE: Record<
  PurchaseOrderStatus,
  "default" | "secondary" | "outline" | "destructive"
> = {
  draft: "outline",
  pending: "secondary",
  approved: "default",
  ordered: "default",
  partial: "secondary",
  received: "default",
  cancelled: "destructive",
  closed: "outline",
};

interface PurchaseOrderActionsDialogProps {
  open: boolean;
  onClose: () => void;
  /** Freshest list row — its status drives which actions are enabled. */
  order: PurchaseOrder | null;
  busy: boolean;
  /** Valid status transitions from the current status (cancel excluded — that
   *  lives on the row's delete/cancel control). Computed by the table. */
  availableStatuses: PurchaseOrderStatus[];
  canApprove: boolean;
  canReceive: boolean;
  onStatusChange: (order: PurchaseOrder, status: PurchaseOrderStatus) => void;
  onApprove: (order: PurchaseOrder) => void;
  onReceive: (order: PurchaseOrder) => void;
}

// Status transitions surfaced as actions (cancel is handled on the row).
const STATUS_ACTIONS: Array<{
  target: PurchaseOrderStatus;
  icon: ComponentType<{ className?: string }>;
  color: keyof typeof ACTION_ACCENTS;
  title: string;
  description: string;
}> = [
  {
    target: "pending",
    icon: PaperPlaneRight,
    color: "amber",
    title: "Mark as pending",
    description: "Move the order into the pending queue.",
  },
  {
    target: "approved",
    icon: CheckCircle2,
    color: "emerald",
    title: "Mark as approved",
    description: "Approve the order so it can be placed and received.",
  },
  {
    target: "ordered",
    icon: PaperPlaneRight,
    color: "sky",
    title: "Mark as ordered",
    description: "Record that the order was placed with the supplier.",
  },
  {
    target: "closed",
    icon: CheckCircle2,
    color: "indigo",
    title: "Close order",
    description: "Close a fully received order.",
  },
  {
    target: "draft",
    icon: ArrowLeft,
    color: "slate",
    title: "Return to draft",
    description: "Send the order back to draft for edits.",
  },
];

export function PurchaseOrderActionsDialog({
  open,
  onClose,
  order,
  busy,
  availableStatuses,
  canApprove,
  canReceive,
  onStatusChange,
  onApprove,
  onReceive,
}: PurchaseOrderActionsDialogProps) {
  // Pick one action, commit via the footer (no immediate-fire on click).
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    if (open) setSelectedKey(null);
  }, [open, order?.id]);

  const statusLabel = order ? t(STATUS_LABELS[order.status]) : "";

  const orderActions: Array<ActionsDialogOption & { run: () => void }> = order
    ? [
        {
          key: "approve",
          icon: ShieldCheck,
          accent: ACTION_ACCENTS.emerald,
          title: t("Approve order"),
          description: t(
            "Approve this order so it can advance and receive stock.",
          ),
          enabled: canApprove,
          reason: order.approvedAt
            ? t("This order is already approved.")
            : t("This order doesn't require approval."),
          run: () => onApprove(order),
        },
        {
          key: "receive",
          icon: PackageCheck,
          accent: ACTION_ACCENTS.violet,
          title: t("Receive items"),
          description: t("Record received quantities and add the stock."),
          enabled: canReceive,
          reason: t("Available once the order is approved or placed."),
          run: () => onReceive(order),
        },
      ]
    : [];

  const statusItems: Array<ActionsDialogOption & { run: () => void }> = order
    ? STATUS_ACTIONS.map((action) => ({
        key: `status-${action.target}`,
        icon: action.icon,
        accent: ACTION_ACCENTS[action.color],
        title: t(action.title),
        description: t(action.description),
        enabled: availableStatuses.includes(action.target),
        reason: t("Not available for a {{status}} order.").replace(
          "{{status}}",
          statusLabel,
        ),
        run: () => onStatusChange(order, action.target),
      }))
    : [];

  const submit = () => {
    const selected = [...orderActions, ...statusItems].find(
      (action) => action.key === selectedKey,
    );
    if (selected?.enabled) selected.run();
  };

  return (
    <ActionsDialog
      open={open}
      onClose={onClose}
      module="suppliers-orders"
      loading={!order}
      busy={busy}
      title={t("Order actions")}
      badge={
        order
          ? { label: statusLabel, variant: STATUS_BADGE[order.status] }
          : undefined
      }
      description={order?.id}
      aria-label={t("Order actions")}
      sections={[
        { key: "order", title: t("Order"), options: orderActions },
        { key: "status", title: t("Status"), options: statusItems },
      ]}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      onSubmit={submit}
    />
  );
}
