import { EmptyLine } from "@/components/ui/state";
import { billFromOrder, paymentSidecarAction, usePaymentActions } from "@/components/purchase-orders/OrderPayment";
import { purchaseOrderActions, type PurchaseOrderActionOptions } from "@/components/purchase-orders/PurchaseOrderActionsMenu";
import { PurchaseOrderStatusBadge } from "@/components/purchase-orders/purchase-order-ui";
import { Button } from "@/components/ui/button";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { FieldSection } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { FactList } from "@/components/ui/page-header";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { FlowArrowIcon, PackageIcon, XIcon } from "@/components/ui/phosphor-icons";
import { formatDate, formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { recordNote } from "@/lib/record-source";
import { OrderHistory, OrderLines, useOrderDetail } from "@/components/purchase-orders/order-detail";
import type { PurchaseOrder } from "@/lib/purchase-orders-storage";
import { Figure } from "@/components/ui/figure";

// The field whose changes make the status history.
const STATUS_FIELDS = ["status"];

interface PurchaseOrderDetailDialogProps {
  open: boolean;
  onClose: () => void;
  /** The list-row summary — paints instantly while the full order loads. */
  order: PurchaseOrder | null;
  busy: boolean;
  /** The order's actions, as its row's menu has them. */
  actions: PurchaseOrderActionOptions | null;
}

// A record view of a purchase order: facts, lines, totals and its status
// history. Receiving, the frequent next step, is its one primary action; every
// other step is in the Actions sidecar.
export function PurchaseOrderDetailDialog({
  open,
  onClose,
  order,
  busy,
  actions: actionOptions,
}: PurchaseOrderDetailDialogProps) {
  // The live list row drives status, payment and totals; the full order (not
  // refreshed by status or payment changes) only its lines.
  const { view, full, changes } = useOrderDetail(order, open, STATUS_FIELDS);
  const payment = usePaymentActions(view ? billFromOrder(view) : null);
  const items = full?.items ?? [];

  const money = (value: number) =>
    formatMoney(value, view?.currency);

  if (!view) return null;
  const note = recordNote(view);

  // Both sidecar buttons open menus: the order's actions (its row's More actions) and its payment.
  const orderActions = actionOptions ? purchaseOrderActions(view, actionOptions) : null;
  const actions: SidecarAction[] = [
    ...(orderActions
      ? [
          {
            id: "actions",
            label: t("Actions"),
            icon: FlowArrowIcon,
            menu: { sections: orderActions.sections, onAction: orderActions.run, disabled: busy },
          },
        ]
      : []),
    paymentSidecarAction(billFromOrder(view), payment),
  ];

  return (
    <FormDialogShell showsMoney
      open={open}
      onClose={onClose}
      quickAdd={actions}
      size="2xl"
      allowDismiss
      title={
        <span className="inline-flex items-center gap-2">
          <Figure>{view.id}</Figure>
          <PurchaseOrderStatusBadge status={view.status} />
        </span>
      }
      description={view.supplierName ?? t("Unknown supplier")}
    >
      <FactList
        items={[
          ...(view.supplierEmail ? [{ label: t("Email"), value: view.supplierEmail }] : []),
          ...(view.supplierPhone ? [{ label: t("Phone"), value: view.supplierPhone }] : []),
          { label: t("Order date"), value: formatDate(view.orderDate) },
          ...(view.expectedDate ? [{ label: t("Expected date"), value: formatDate(view.expectedDate) }] : []),
        ]}
      />

      {/* One column: the lines need the dialog's whole width. */}
      <FieldSection title={t("Items")} stacked className="mt-5 border-t">
        {full === undefined ? (
          <LinesSkeleton count={2} />
        ) : items.length === 0 ? (
          <EmptyLine>{t("No items on this order.")}</EmptyLine>
        ) : (
          <OrderLines items={items} money={money} received />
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

      {note ? (
        <FieldSection title={t("Notes")} stacked>
          <p className="whitespace-pre-wrap text-sm text-muted-foreground">{note}</p>
        </FieldSection>
      ) : null}

      {/* From creation onward. */}
      <OrderHistory
        title={t("Status history")}
        changes={changes}
        label={(change) => <PurchaseOrderStatusBadge status={String(change.after.status)} />}
      />

      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
        {actionOptions?.canReceive ? (
          <Button type="button" onClick={() => actionOptions.onReceive(view)}>
            <PackageIcon />
            {t("Receive items")}
          </Button>
        ) : null}
      </FormDialogFooter>
    </FormDialogShell>
  );
}
