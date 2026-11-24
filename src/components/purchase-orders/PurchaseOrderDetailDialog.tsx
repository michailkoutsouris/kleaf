import { useMemo } from "react";

import {
  ExpenseActionsDialog,
  billFromOrder,
} from "@/components/bills/ExpenseActionsDialog";
import { PurchaseOrderActionsDialog } from "@/components/purchase-orders/PurchaseOrderActionsDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { PricingSummary } from "@/components/ui/pricing-summary";
import { SummaryStack, SummaryStackRow } from "@/components/ui/summary-stack";
import { FlowArrow, Wallet, X } from "@/components/ui/phosphor-icons";
import { getLanguage, t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type {
  PurchaseOrder,
  PurchaseOrderStatus,
} from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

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

type ActivityEntry = {
  id: string;
  createdAt: number;
  actorName?: string | null;
  action: string;
  entityType?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

interface PurchaseOrderDetailDialogProps {
  open: boolean;
  onClose: () => void;
  /** The list-row summary — paints instantly while the full order loads. */
  order: PurchaseOrder | null;
  canManage: boolean;
  busy: boolean;
  availableStatuses: PurchaseOrderStatus[];
  canApprove: boolean;
  canReceive: boolean;
  onStatusChange: (order: PurchaseOrder, status: PurchaseOrderStatus) => void;
  onApprove: (order: PurchaseOrder) => void;
  onReceive: (order: PurchaseOrder) => void;
}

// Read-only overview of a purchase order. Actions live on the row / in the
// Actions sidecar — the body only showcases information.
export function PurchaseOrderDetailDialog({
  open,
  onClose,
  order,
  canManage,
  busy,
  availableStatuses,
  canApprove,
  canReceive,
  onStatusChange,
  onApprove,
  onReceive,
}: PurchaseOrderDetailDialogProps) {
  const locale = getLanguage() === "el" ? "el-GR" : "en-US";

  // getPurchaseOrder returns line items (the list omits them). It's not
  // invalidated by status/payment mutations, so it drives only items — the live
  // list row drives status/payment/totals.
  const { data: full } = useRpcQuery<PurchaseOrder | null>(
    api.purchaseOrders.getPurchaseOrder,
    { id: order?.id },
    { enabled: open && Boolean(order?.id) },
  );

  // Full activity for this order — drives the order status timeline.
  const { data: activity } = useRpcQuery<{ entries: ActivityEntry[] }>(
    api.activity.list,
    { entityPublicId: order ? String(order.id) : "", limit: 300 },
    { enabled: open && Boolean(order?.id) },
  );

  const view = order;
  const items = useMemo(() => full?.items ?? [], [full]);

  // Oldest-first list of order-status changes, from creation onward.
  const statusEvents = useMemo(() => {
    const events: Array<{
      id: string;
      status: string;
      at: number;
      actor?: string;
      isCreate: boolean;
    }> = [];
    for (const e of activity?.entries ?? []) {
      if (e.entityType !== "purchase_order") continue;
      const afterStatus = e.after?.status as string | undefined;
      if (!afterStatus) continue;
      const beforeStatus = e.before?.status as string | undefined;
      const isCreate = !e.before || e.action === "create";
      if (isCreate || beforeStatus !== afterStatus) {
        events.push({
          id: e.id,
          status: afterStatus,
          at: e.createdAt,
          actor: e.actorName ?? undefined,
          isCreate,
        });
      }
    }
    // activity.list is newest-first — reverse to read from creation onward.
    return events.reverse();
  }, [activity]);

  const formatDateTime = (ms: number) =>
    new Date(ms).toLocaleString(locale, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const money = (value: number) =>
    formatMoney(value, view?.currency, { locale });

  if (!order || !view) {
    return (
      <DialogSidecarHost
        open={open}
        onOpenChange={(o) => (!o ? onClose() : undefined)}
        actions={[]}
      >
        <FormDialogShell
          module="suppliers-orders"
          contentClassName="sm:max-w-2xl"
          allowDismiss
        >
          <div className="korvin-dialog-empty p-6 text-sm">{t("Loading…")}</div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <X />
              {t("Close")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </DialogSidecarHost>
    );
  }

  const actions: SidecarAction[] = canManage
    ? [
        {
          id: "actions",
          label: t("Actions"),
          icon: FlowArrow,
          render: ({ close }) => (
            <PurchaseOrderActionsDialog
              open
              onClose={close}
              order={view}
              busy={busy}
              availableStatuses={availableStatuses}
              canApprove={canApprove}
              canReceive={canReceive}
              onStatusChange={onStatusChange}
              onApprove={onApprove}
              onReceive={onReceive}
            />
          ),
        },
        {
          id: "payment",
          label: t("Manage payment"),
          icon: Wallet,
          render: ({ close }) => (
            <ExpenseActionsDialog open onClose={close} bill={billFromOrder(view)} />
          ),
        },
      ]
    : [];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      actions={actions}
    >
      <FormDialogShell
        module="suppliers-orders"
        contentClassName="sm:max-w-2xl"
        allowDismiss
        title={
          <span className="inline-flex items-center gap-2">
            {view.id}
            <Badge variant={STATUS_BADGE[view.status]}>
              {t(STATUS_LABELS[view.status])}
            </Badge>
          </span>
        }
        description={view.supplierName ?? t("Unknown supplier")}
      >
        <div className="space-y-6">
          {/* Pricing — pinned at the top (universal pricing block). */}
          <PricingSummary
            currency={view.currency}
            rows={[
              { label: t("Subtotal"), value: view.subtotal },
              { label: t("Tax"), value: view.taxAmount },
              { label: t("Shipping"), value: view.shippingCost ?? 0 },
              {
                label: t("Discount"),
                value: view.discountAmount ?? 0,
                negative: true,
              },
            ]}
            total={view.total}
          />

          {/* Meta */}
          <div className="korvin-dialog-surface p-4">
            <SummaryStack>
              <SummaryStackRow
                label={t("Supplier")}
                value={view.supplierName ?? t("Unknown supplier")}
                labelClassName="text-muted-foreground"
                valueClassName="font-medium"
              />
              {view.supplierEmail ? (
                <SummaryStackRow
                  label={t("Email")}
                  value={view.supplierEmail}
                  labelClassName="text-muted-foreground"
                />
              ) : null}
              {view.supplierPhone ? (
                <SummaryStackRow
                  label={t("Phone")}
                  value={view.supplierPhone}
                  labelClassName="text-muted-foreground"
                />
              ) : null}
              <SummaryStackRow
                label={t("Order date")}
                value={view.orderDate ?? "—"}
                labelClassName="text-muted-foreground"
              />
              {view.expectedDate ? (
                <SummaryStackRow
                  label={t("Expected date")}
                  value={view.expectedDate}
                  labelClassName="text-muted-foreground"
                />
              ) : null}
            </SummaryStack>
          </div>

          {/* Line items */}
          <div className="space-y-2">
            <div className="korvin-eyebrow">{t("Items")}</div>
            {items.length > 0 ? (
              <div className="space-y-2">
                {items.map((item, index) => {
                  const lineTotal =
                    item.lineTotal ??
                    item.quantityOrdered * item.unitPrice;
                  return (
                    <div
                      key={item.id ?? index}
                      className="korvin-panel flex items-start justify-between gap-4 p-4"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">
                          {item.itemName || item.description || t("Item")}
                        </div>
                        <div className="text-xs text-muted-foreground tabular-nums">
                          {item.quantityOrdered} × {money(item.unitPrice)}
                          {item.quantityReceived
                            ? ` · ${t("Received")}: ${item.quantityReceived}`
                            : ""}
                        </div>
                      </div>
                      <div className="whitespace-nowrap text-sm font-medium tabular-nums">
                        {money(lineTotal)}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="korvin-dialog-empty p-4 text-sm">
                {full === undefined
                  ? t("Loading…")
                  : t("No items on this order.")}
              </div>
            )}
          </div>

          {view.notes ? (
            <div className="space-y-2">
              <div className="korvin-eyebrow">{t("Notes")}</div>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                {view.notes}
              </p>
            </div>
          ) : null}

          {/* Order status timeline — from creation onward. */}
          {statusEvents.length > 0 ? (
            <div className="space-y-2">
              <div className="korvin-eyebrow">{t("Status history")}</div>
              <div className="space-y-2">
                {statusEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="korvin-panel flex items-center justify-between gap-3 p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge
                        variant={
                          STATUS_BADGE[ev.status as PurchaseOrderStatus] ??
                          "outline"
                        }
                      >
                        {t(
                          STATUS_LABELS[ev.status as PurchaseOrderStatus] ??
                            ev.status,
                        )}
                      </Badge>
                      {ev.isCreate ? (
                        <span className="text-xs text-muted-foreground">
                          {t("Created")}
                        </span>
                      ) : null}
                    </div>
                    <div className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTime(ev.at)}
                      {ev.actor ? ` · ${ev.actor}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            <X />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </DialogSidecarHost>
  );
}
