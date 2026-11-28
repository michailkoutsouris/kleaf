import { useMemo, useRef } from "react";

import {
  ExpenseActionsDialog,
  billFromOrder,
} from "@/components/bills/ExpenseActionsDialog";
import { PurchaseOrderActionsDialog } from "@/components/purchase-orders/PurchaseOrderActionsDialog";
import { PurchaseOrderStatusBadge } from "@/components/purchase-orders/purchase-order-ui";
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
import { FactList } from "@/components/ui/page-header";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FlowArrow, PackageCheck, Wallet, X } from "@/components/ui/phosphor-icons";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type {
  PurchaseOrder,
  PurchaseOrderStatus,
} from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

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
  busy: boolean;
  availableStatuses: PurchaseOrderStatus[];
  canApprove: boolean;
  canReceive: boolean;
  canDelete: boolean;
  onStatusChange: (order: PurchaseOrder, status: PurchaseOrderStatus) => void;
  onApprove: (order: PurchaseOrder) => void;
  onReceive: (order: PurchaseOrder) => void;
  onDelete: (order: PurchaseOrder) => void;
}

// A record view of a purchase order: facts, lines, totals and its status
// history. Receiving, the frequent next step, is its one primary action; every
// other step is in the Actions sidecar.
export function PurchaseOrderDetailDialog({
  open,
  onClose,
  order,
  busy,
  availableStatuses,
  canApprove,
  canReceive,
  canDelete,
  onStatusChange,
  onApprove,
  onReceive,
  onDelete,
}: PurchaseOrderDetailDialogProps) {
  // The order last shown stays while the dialog closes, so it leaves with its content.
  const shown = useRef(order);
  if (order) shown.current = order;
  const view = order ?? shown.current;

  // getPurchaseOrder returns line items (the list omits them). It's not
  // invalidated by status/payment mutations, so it drives only items — the live
  // list row drives status/payment/totals.
  const { data: full } = useRpcQuery<PurchaseOrder | null>(
    api.purchaseOrders.getPurchaseOrder,
    { id: view?.id },
    { enabled: open && Boolean(view?.id) },
  );

  // Full activity for this order — drives the order status timeline.
  const { data: activity } = useRpcQuery<{ entries: ActivityEntry[] }>(
    api.activity.list,
    { entityPublicId: view ? String(view.id) : "", limit: 300 },
    { enabled: open && Boolean(view?.id) },
  );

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
    formatDate(ms, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  const money = (value: number) =>
    formatMoney(value, view?.currency);

  if (!view) return null;

  const actions: SidecarAction[] = [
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
          canDelete={canDelete}
          onStatusChange={onStatusChange}
          onApprove={onApprove}
          onReceive={onReceive}
          onDelete={onDelete}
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
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(o) => (!o ? onClose() : undefined)}
      actions={actions}
    >
      <FormDialogShell
        contentClassName="sm:max-w-2xl"
        allowDismiss
        title={
          <span className="inline-flex items-center gap-2">
            <span className="font-mono tabular-nums">{view.id}</span>
            <PurchaseOrderStatusBadge status={view.status} />
          </span>
        }
        description={view.supplierName ?? t("Unknown supplier")}
      >
        <FactList
          items={[
            ...(view.supplierEmail ? [{ label: t("Email"), value: view.supplierEmail }] : []),
            ...(view.supplierPhone ? [{ label: t("Phone"), value: view.supplierPhone }] : []),
            { label: t("Order date"), value: view.orderDate ? formatDate(view.orderDate) : "—" },
            ...(view.expectedDate ? [{ label: t("Expected date"), value: formatDate(view.expectedDate) }] : []),
          ]}
        />

        {/* One column: the lines need the dialog's whole width. */}
        <FieldSection title={t("Items")} className="mt-5 border-t md:grid-cols-1">
          {full === undefined ? (
            <div aria-busy="true" className="space-y-2">
              <Skeleton className="h-3 w-64" />
              <Skeleton className="h-3 w-48" />
            </div>
          ) : items.length === 0 ? (
            <p className="text-[0.8125rem] text-muted-foreground">{t("No items on this order.")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Item")}</TableHead>
                  <TableHead className="text-right">{t("Ordered")}</TableHead>
                  <TableHead className="text-right">{t("Received")}</TableHead>
                  <TableHead className="text-right">{t("Unit cost")}</TableHead>
                  <TableHead className="text-right">{t("Line total")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item, index) => (
                  <TableRow key={item.id ?? index}>
                    <TableCell className="font-medium">
                      {item.itemName || item.description || t("Item")}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{item.quantityOrdered}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{item.quantityReceived ?? 0}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{money(item.unitPrice)}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {money(item.lineTotal ?? item.quantityOrdered * item.unitPrice)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <LineItemTotals>
            <LineItemTotalRow label={t("Subtotal")} value={money(view.subtotal)} />
            <LineItemTotalRow label={t("Tax")} value={money(view.taxAmount)} />
            {view.shippingCost ? <LineItemTotalRow label={t("Shipping")} value={money(view.shippingCost)} /> : null}
            {view.discountAmount ? (
              <LineItemTotalRow label={t("Discount")} value={`-${money(view.discountAmount)}`} />
            ) : null}
            <LineItemTotalRow total label={t("Total")} value={money(view.total)} />
          </LineItemTotals>
        </FieldSection>

        {view.notes ? (
          <FieldSection title={t("Notes")} className="md:grid-cols-1">
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{view.notes}</p>
          </FieldSection>
        ) : null}

        {/* From creation onward. */}
        {statusEvents.length > 0 ? (
          <FieldSection title={t("Status history")} className="md:grid-cols-1">
            <FactList
              items={statusEvents.map((ev) => ({
                label: (
                  <span className="inline-flex items-center gap-2">
                    <PurchaseOrderStatusBadge status={ev.status} />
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
          {canReceive ? (
            <Button type="button" onClick={() => onReceive(view)}>
              <PackageCheck />
              {t("Receive items")}
            </Button>
          ) : null}
        </FormDialogFooter>
      </FormDialogShell>
    </DialogSidecarHost>
  );
}
