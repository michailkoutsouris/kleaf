import { useMemo, useRef } from "react";

import { BillStatusBadge, ExpenseActionsDialog } from "@/components/bills/ExpenseActionsDialog";
import { Button } from "@/components/ui/button";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { FieldSection } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { FactList } from "@/components/ui/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Wallet, X } from "@/components/ui/phosphor-icons";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Bill, PurchaseOrder } from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

// The activity log stores the local service's payment status ("unpaid" | "partial" | "paid").
const BILL_STATUS_OF: Record<string, Bill["status"]> = {
  unpaid: "unpaid",
  partial: "partially_paid",
  paid: "paid",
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
  /** Called after a successful payment change from the sidecar. */
  onSaved?: () => void;
}

// Read-only overview of an expense (a header-only bill or an item-based order).
export function BillDetailDialog({
  open,
  onClose,
  bill,
  supplierName,
  onSaved,
}: BillDetailDialogProps) {
  // The bill last shown stays while the dialog closes, so it leaves with its content.
  const shown = useRef(bill);
  if (bill) shown.current = bill;
  const view = bill ?? shown.current;

  // Payment management is offered as a sidecar pane beside the read-only view.
  const sidecarActions: SidecarAction[] =
    bill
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
    formatMoney(value, full?.currency);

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
    formatDate(ms, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  if (!view) return null;

  const remaining = Math.max(0, view.amount - view.paidAmount);
  const code = String(view.id);

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      actions={sidecarActions}
    >
      <FormDialogShell sensitive
        contentClassName="sm:max-w-2xl"
        allowDismiss
        title={
          <span className="inline-flex items-center gap-2">
            {view.name || code}
            <BillStatusBadge status={view.status} />
          </span>
        }
        description={supplierName}
      >
        <FactList
          items={[
            { label: t("Reference"), value: <span className="font-mono tabular-nums">{code}</span> },
            { label: t("Date"), value: view.date ? formatDate(view.date) : "—" },
            ...(full?.supplierEmail ? [{ label: t("Email"), value: full.supplierEmail }] : []),
            ...(full?.supplierPhone ? [{ label: t("Phone"), value: full.supplierPhone }] : []),
          ]}
        />

        {/* One column: the figures need the dialog's whole width. */}
        <FieldSection title={t("Amount")} className="mt-5 border-t md:grid-cols-1">
          {/* Lines only on an expense that came from an order with items. */}
          {items.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Item")}</TableHead>
                  <TableHead className="text-right">{t("Ordered")}</TableHead>
                  <TableHead className="text-right">{t("Unit cost")}</TableHead>
                  <TableHead className="text-right">{t("Line total")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item, index) => (
                  <TableRow key={item.id ?? index}>
                    <TableCell className="font-medium">{item.itemName || item.description || t("Item")}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{item.quantityOrdered}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{money(item.unitPrice)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {money(item.lineTotal ?? item.quantityOrdered * item.unitPrice)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : null}
          <LineItemTotals>
            <LineItemTotalRow label={t("Paid")} value={money(view.paidAmount)} />
            <LineItemTotalRow label={t("Remaining")} value={money(remaining)} />
            <LineItemTotalRow total label={t("Total")} value={money(view.amount)} />
          </LineItemTotals>
        </FieldSection>

        {full?.notes && full.notes !== view.name ? (
          <FieldSection title={t("Notes")} className="md:grid-cols-1">
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{full.notes}</p>
          </FieldSection>
        ) : null}

        {/* From creation onward; each entry carries what had been paid by then. */}
        {paymentEvents.length > 0 ? (
          <FieldSection title={t("Payment history")} className="md:grid-cols-1">
            <FactList
              items={paymentEvents.map((ev) => ({
                label: (
                  <span className="inline-flex items-center gap-2">
                    <BillStatusBadge status={BILL_STATUS_OF[ev.status] ?? "unpaid"} />
                    {ev.status !== "unpaid" ? (
                      <span className="font-mono tabular-nums">{money(ev.paidAmount)}</span>
                    ) : null}
                    {ev.isCreate ? t("Created") : null}
                  </span>
                ),
                value: (
                  <span className="whitespace-nowrap font-normal text-muted-foreground">
                    {formatDateTime(ev.at)}
                    {ev.actor ? ` · ${ev.actor}` : ""}
                  </span>
                ),
              }))}
            />
          </FieldSection>
        ) : null}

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
