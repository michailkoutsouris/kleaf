import { useEffect, useState, type ComponentType } from "react";

import { ActionsMenu } from "@/components/ui/actions-menu";

import {
  ACTION_TONES,
  ActionsDialog,
  type ActionsDialogOption,
} from "@/components/ui/actions-dialog";
import {
  ArrowLeft,
  CheckCircle2,
  PackageCheck,
  PaperPlaneRight,
  ShieldCheck,
  Trash2,
} from "@/components/ui/phosphor-icons";
import {
  PO_STATUS_BADGE,
  purchaseOrderStatusLabel,
} from "@/components/purchase-orders/purchase-order-ui";
import { t } from "@/lib/i18n";
import type {
  PurchaseOrder,
  PurchaseOrderStatus,
} from "@/lib/storage";

interface PurchaseOrderActionOptions {
  /** Valid status transitions from the current status (cancel excluded — that
   *  is the last, confirmed option). Computed by the table. */
  availableStatuses: PurchaseOrderStatus[];
  canApprove: boolean;
  canReceive: boolean;
  /** A draft is deleted, a placed order cancelled; the table confirms either. */
  canDelete: boolean;
  onStatusChange: (order: PurchaseOrder, status: PurchaseOrderStatus) => void;
  onApprove: (order: PurchaseOrder) => void;
  onReceive: (order: PurchaseOrder) => void;
  onDelete: (order: PurchaseOrder) => void;
}

interface PurchaseOrderActionsDialogProps extends PurchaseOrderActionOptions {
  open: boolean;
  onClose: () => void;
  /** Freshest list row — its status drives which actions are enabled. */
  order: PurchaseOrder | null;
  busy: boolean;
}

// Status transitions surfaced as actions (cancel has its own section).
const STATUS_ACTIONS: Array<{
  target: PurchaseOrderStatus;
  icon: ComponentType<{ className?: string }>;
  color: keyof typeof ACTION_TONES;
  title: string;
  description: string;
}> = [
  {
    target: "pending",
    icon: PaperPlaneRight,
    color: "warning",
    title: "Mark as pending",
    description: "Move the order into the pending queue.",
  },
  {
    target: "approved",
    icon: CheckCircle2,
    color: "success",
    title: "Mark as approved",
    description: "Approve the order so it can be placed and received.",
  },
  {
    target: "ordered",
    icon: PaperPlaneRight,
    color: "info",
    title: "Mark as ordered",
    description: "Record that the order was placed with the supplier.",
  },
  {
    target: "closed",
    icon: CheckCircle2,
    color: "info",
    title: "Close order",
    description: "Close a fully received order.",
  },
  {
    target: "draft",
    icon: ArrowLeft,
    color: "neutral",
    title: "Return to draft",
    description: "Send the order back to draft for edits.",
  },
];

/** An order's actions, in their groups: for its row's menu and its detail dialog's Actions. */
function purchaseOrderActions(
  order: PurchaseOrder | null,
  {
    availableStatuses,
    canApprove,
    canReceive,
    canDelete,
    onStatusChange,
    onApprove,
    onReceive,
    onDelete,
  }: PurchaseOrderActionOptions,
) {
  const statusLabel = order ? purchaseOrderStatusLabel(order.status) : "";
  const unavailable = t("Not available for a {{status}} order.").replace("{{status}}", statusLabel);

  const orderActions: Array<ActionsDialogOption & { run: () => void }> = order
    ? [
        {
          key: "approve",
          icon: ShieldCheck,
          accent: ACTION_TONES.success,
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
          accent: ACTION_TONES.neutral,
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
        accent: ACTION_TONES[action.color],
        title: t(action.title),
        description: t(action.description),
        enabled: availableStatuses.includes(action.target),
        reason: unavailable,
        run: () => onStatusChange(order, action.target),
      }))
    : [];

  // Separated from the rest and confirmed by the table before anything changes.
  const removal: Array<ActionsDialogOption & { run: () => void }> = order
    ? [
        {
          key: "remove",
          icon: Trash2,
          accent: ACTION_TONES.danger,
          title: order.status === "draft" ? t("Delete") : t("Cancel Order"),
          description:
            order.status === "draft"
              ? t("This will permanently delete the draft order. This action cannot be undone.")
              : t("This will cancel the purchase order. The order will be marked as cancelled but not deleted."),
          enabled: canDelete,
          reason: unavailable,
          run: () => onDelete(order),
        },
      ]
    : [];

  const sections = [
    { key: "order", title: t("Order"), options: orderActions },
    { key: "status", title: t("Status"), options: statusItems },
    { key: "remove", options: removal },
  ];
  return { statusLabel, sections, all: [...orderActions, ...statusItems, ...removal] };
}

export function PurchaseOrderActionsDialog({
  open,
  onClose,
  order,
  busy,
  ...options
}: PurchaseOrderActionsDialogProps) {
  // Pick one action, commit via the footer (no immediate-fire on click).
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    if (open) setSelectedKey(null);
  }, [open, order?.id]);

  const { statusLabel, sections, all } = purchaseOrderActions(order, options);

  const submit = () => {
    const selected = all.find((action) => action.key === selectedKey);
    if (selected?.enabled) selected.run();
  };

  return (
    <ActionsDialog
      open={open}
      onClose={onClose}
      loading={!order}
      busy={busy}
      title={t("Order actions")}
      badge={
        order
          ? { label: statusLabel, variant: PO_STATUS_BADGE[order.status] }
          : undefined
      }
      description={order?.id}
      aria-label={t("Order actions")}
      sections={sections}
      selectedKey={selectedKey}
      onSelect={setSelectedKey}
      onSubmit={submit}
    />
  );
}

/** An order's every other step, in its row's menu; one that does not apply now says why. */
export function PurchaseOrderActionsMenu({ order, busy, ...options }: PurchaseOrderActionOptions & { order: PurchaseOrder; busy: boolean }) {
  const { sections, all } = purchaseOrderActions(order, options);
  return <ActionsMenu disabled={busy} sections={sections} onAction={(key) => all.find((action) => action.key === key)?.run()} />;
}
