import { type ComponentType } from "react";

import { ActionsMenu, type ActionsMenuOption } from "@/components/ui/actions-menu";
import type { Tone } from "@/components/ui/tone";
import { ArrowLeftIcon, CheckCircleIcon, PackageIcon, PaperPlaneRightIcon, ShieldCheckIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { PO_STATUS } from "@/components/purchase-orders/purchase-order-ui";
import { t } from "@/lib/i18n";
import { APPROVAL_GATED_PURCHASE_ORDER_STATUSES } from "@/shared/vocabularies";
import type { PurchaseOrder, PurchaseOrderStatus } from "@/lib/purchase-orders-storage";

export interface PurchaseOrderActionOptions {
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

// Status transitions surfaced as actions (cancel has its own section).
const STATUS_ACTIONS: Array<{
  target: PurchaseOrderStatus;
  icon: ComponentType<{ className?: string }>;
  color: Tone;
  title: string;
  description: string;
}> = [
  {
    target: "pending",
    icon: PaperPlaneRightIcon,
    color: "warning",
    title: "Mark as pending",
    description: "Move the order into the pending queue.",
  },
  {
    target: "approved",
    icon: CheckCircleIcon,
    color: "success",
    title: "Mark as approved",
    description: "Approve the order so it can be placed and received.",
  },
  {
    target: "ordered",
    icon: PaperPlaneRightIcon,
    color: "info",
    title: "Mark as ordered",
    description: "Record that the order was placed with the supplier.",
  },
  {
    target: "closed",
    icon: CheckCircleIcon,
    color: "info",
    title: "Close order",
    description: "Close a fully received order.",
  },
  {
    target: "draft",
    icon: ArrowLeftIcon,
    color: "neutral",
    title: "Return to draft",
    description: "Send the order back to draft for edits.",
  },
];

/** An order's actions, in their groups: for its row's menu and its detail dialog's Actions. */
export function purchaseOrderActions(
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
  const statusLabel = order ? PO_STATUS.label(order.status) : "";
  const unavailable = t("Not available for a {{status}} order.", { status: statusLabel });

  const orderActions: Array<ActionsMenuOption & { run: () => void }> = order
    ? [
        {
          key: "approve",
          icon: ShieldCheckIcon,
          tone: "success",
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
          icon: PackageIcon,
          tone: "neutral",
          title: t("Receive items"),
          description: t("Record received quantities and add the stock."),
          enabled: canReceive,
          reason: t("Available once the order is approved or placed."),
          run: () => onReceive(order),
        },
      ]
    : [];

  const statusItems: Array<ActionsMenuOption & { run: () => void }> = order
    ? STATUS_ACTIONS.map((action) => ({
        key: `status-${action.target}`,
        icon: action.icon,
        tone: action.color,
        title: t(action.title),
        description: t(action.description),
        enabled: availableStatuses.includes(action.target),
        // An order over the approval threshold is placed only once it is approved.
        reason: canApprove && APPROVAL_GATED_PURCHASE_ORDER_STATUSES.includes(action.target) ? t("Approve this order first.") : unavailable,
        run: () => onStatusChange(order, action.target),
      }))
    : [];

  // Separated from the rest and confirmed by the table before anything changes.
  const removal: Array<ActionsMenuOption & { run: () => void }> = order
    ? [
        {
          key: "remove",
          icon: TrashIcon,
          tone: "danger",
          title: order.status === "draft" ? t("Delete") : t("Cancel Order"),
          description:
            order.status === "draft"
              ? t("You can undo this from History.")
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
  const all = [...orderActions, ...statusItems, ...removal];
  const run = (key: string) => {
    const action = all.find((option) => option.key === key);
    if (action?.enabled) action.run();
  };
  return { sections, run };
}

/** An order's every other step, in its row's menu; one that does not apply now says why. */
export function PurchaseOrderActionsMenu({ order, busy, ...options }: PurchaseOrderActionOptions & { order: PurchaseOrder; busy: boolean }) {
  const { sections, run } = purchaseOrderActions(order, options);
  return <ActionsMenu disabled={busy} sections={sections} onAction={run} />;
}
