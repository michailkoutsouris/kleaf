import { useMemo } from "react";

import { ExpenseActionsDialog } from "@/components/bills/ExpenseActionsDialog";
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
import { Wallet, X } from "@/components/ui/phosphor-icons";
import { getLanguage, t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Bill, PurchaseOrder } from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

const STATUS_LABEL: Record<Bill["status"], string> = {
  unpaid: "UNPAID",
  partially_paid: "PARTIALLY PAID",
  paid: "PAID",
};
const STATUS_VARIANT: Record<
  Bill["status"],
  "success" | "warning" | "destructive"
> = {
  unpaid: "destructive",
  partially_paid: "warning",
  paid: "success",
};

// The activity log stores the server-side payment status ("unpaid" | "partial"
// | "paid").
const PS_LABEL: Record<string, string> = {
  unpaid: "UNPAID",
  partial: "PARTIALLY PAID",
  paid: "PAID",
};
const PS_VARIANT: Record<string, "success" | "warning" | "destructive"> = {
  unpaid: "destructive",
  partial: "warning",
  paid: "success",
};

type ActivityEntry = {
  id: string;
  createdAt: number;
  actorName?: string | null;
  action: string;
  entityType?: string;
  entityPublicId?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
};

interface BillDetailDialogProps {
  open: boolean;
  onClose: () => void;
  /** The list-row summary — paints instantly while the full record loads. */
  bill: Bill | null;
  supplierName: string;
  /** Whether the viewer may change payment (adds the "Manage payment" sidecar). */
  canManage?: boolean;
  /** Called after a successful payment change from the sidecar. */
  onSaved?: () => void;
}

// Read-only overview of an expense (a header-only bill or an item-based order).
export function BillDetailDialog({
  open,
  onClose,
  bill,
  supplierName,
  canManage = false,
  onSaved,
}: BillDetailDialogProps) {
  const locale = getLanguage() === "el" ? "el-GR" : "en-US";

  // Payment management is offered as a sidecar pane beside the read-only view.
  const sidecarActions: SidecarAction[] =
    canManage && bill
      ? [
          {
            id: "payment",
            label: t("Manage payment"),
            icon: Wallet,
            render: ({ close }) => (
              <ExpenseActionsDialog
                open
                onClose={close}
                bill={bill}
                onSaved={onSaved}
              />
            ),
          },
        ]
      : [];

  const { data: full } = useRpcQuery<PurchaseOrder | null>(
    api.purchaseOrders.getPurchaseOrder,
    { id: bill?.id },
    { enabled: open && Boolean(bill?.id) },
  );

  // Full activity for this order — used to build the payment-status timeline.
  const { data: activity } = useRpcQuery<{ entries: ActivityEntry[] }>(
    api.activity.list,
    { entityPublicId: bill ? String(bill.id) : "", limit: 300 },
    { enabled: open && Boolean(bill?.id) },
  );

  const items = useMemo(() => full?.items ?? [], [full]);
  const money = (value: number) =>
    formatMoney(value, full?.currency, { locale });

  // Oldest-first list of payment-status / paid-amount changes, from creation
  // onward. Each event carries the cumulative amount paid at that point.
  const paymentEvents = useMemo(() => {
    const events: Array<{
      id: string;
      status: string;
      paidAmount: number;
      at: number;
      actor?: string;
      isCreate: boolean;
    }> = [];
    for (const e of activity?.entries ?? []) {
      if (e.entityType !== "purchase_order") continue;
      const afterPs = e.after?.paymentStatus as string | undefined;
      if (!afterPs) continue;
      const beforePs = e.before?.paymentStatus as string | undefined;
      const beforePaid = Number(e.before?.paidAmount ?? 0);
      const afterPaid = Number(e.after?.paidAmount ?? 0);
      const isCreate = !e.before || e.action === "create";
      if (isCreate || beforePs !== afterPs || beforePaid !== afterPaid) {
        events.push({
          id: e.id,
          status: afterPs,
          paidAmount: afterPaid,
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

  if (!bill) {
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

  const remaining = Math.max(0, bill.amount - bill.paidAmount);

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      actions={sidecarActions}
    >
      <FormDialogShell
        module="suppliers-orders"
        contentClassName="sm:max-w-2xl"
        allowDismiss
        title={
          <span className="inline-flex items-center gap-2">
            {bill.name || String(bill.id)}
            <Badge variant={STATUS_VARIANT[bill.status]}>
              {t(STATUS_LABEL[bill.status])}
            </Badge>
          </span>
        }
        description={supplierName}
      >
        <div className="space-y-6">
          {/* Pricing — pinned at the top (universal pricing block). */}
          <PricingSummary
            currency={full?.currency}
            rows={[
              { label: t("Paid"), value: bill.paidAmount },
              { label: t("Remaining"), value: remaining },
            ]}
            total={bill.amount}
          />

          {/* Meta */}
          <div className="korvin-dialog-surface p-4">
            <SummaryStack>
              <SummaryStackRow
                label={t("Supplier")}
                value={supplierName}
                labelClassName="text-muted-foreground"
                valueClassName="font-medium"
              />
              {full?.supplierEmail ? (
                <SummaryStackRow
                  label={t("Email")}
                  value={full.supplierEmail}
                  labelClassName="text-muted-foreground"
                />
              ) : null}
              {full?.supplierPhone ? (
                <SummaryStackRow
                  label={t("Phone")}
                  value={full.supplierPhone}
                  labelClassName="text-muted-foreground"
                />
              ) : null}
              <SummaryStackRow
                label={t("Date")}
                value={bill.date || "—"}
                labelClassName="text-muted-foreground"
              />
              <SummaryStackRow
                label={t("Reference")}
                value={String(bill.id)}
                labelClassName="text-muted-foreground"
                valueClassName="font-mono text-xs"
              />
            </SummaryStack>
          </div>

          {/* Line items (item-based orders only) */}
          {items.length > 0 ? (
            <div className="space-y-2">
              <div className="korvin-eyebrow">{t("Items")}</div>
              <div className="space-y-2">
                {items.map((item, index) => {
                  const lineTotal =
                    item.lineTotal ?? item.quantityOrdered * item.unitPrice;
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
                        </div>
                      </div>
                      <div className="whitespace-nowrap text-sm font-medium tabular-nums">
                        {money(lineTotal)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}


          {full?.notes && full.notes !== bill.name ? (
            <div className="space-y-2">
              <div className="korvin-eyebrow">{t("Notes")}</div>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                {full.notes}
              </p>
            </div>
          ) : null}

          {/* Payment status timeline */}
          {paymentEvents.length > 0 ? (
            <div className="space-y-2">
              <div className="korvin-eyebrow">{t("Payment history")}</div>
              <div className="space-y-2">
                {paymentEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="korvin-panel flex items-center justify-between gap-3 p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge variant={PS_VARIANT[ev.status] ?? "outline"}>
                        {t(PS_LABEL[ev.status] ?? ev.status)}
                      </Badge>
                      {ev.status !== "unpaid" ? (
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {money(ev.paidAmount)}
                        </span>
                      ) : null}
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
