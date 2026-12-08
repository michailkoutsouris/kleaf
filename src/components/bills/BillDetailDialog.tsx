import { BillStatusBadge, paymentSidecarAction, usePaymentActions } from "@/components/purchase-orders/OrderPayment";
import { Button } from "@/components/ui/button";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { FieldSection } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { FactList } from "@/components/ui/page-header";
import { XIcon } from "@/components/ui/phosphor-icons";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { Bill } from "@/lib/storage";
import { OrderHistory, OrderLines, useOrderDetail } from "@/components/purchase-orders/order-detail";
import { formatMoney } from "@/shared/currency";
import { Figure } from "@/components/ui/figure";

// The activity log stores the local service's payment status ("unpaid" | "partial" | "paid").
const BILL_STATUS_OF: Record<string, Bill["status"]> = {
  unpaid: "unpaid",
  partial: "partially_paid",
  paid: "paid",
};

// The fields whose changes make the payment history.
const PAYMENT_FIELDS = ["paymentStatus", "paidAmount"];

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
  const { view, full, changes } = useOrderDetail(bill, open, PAYMENT_FIELDS);

  // Payment is a menu on the sidecar button beside the read-only view.
  const payment = usePaymentActions(bill, onSaved);
  const sidecarActions: SidecarAction[] = bill ? [paymentSidecarAction(bill, payment)] : [];
  const items = full?.items ?? [];
  const money = (value: number) => formatMoney(value, full?.currency);

  if (!view) return null;

  const remaining = Math.max(0, view.amount - view.paidAmount);
  const code = String(view.id);

  return (
    <FormDialogShell open={open} onClose={onClose} quickAdd={sidecarActions} showsMoney
      size="2xl"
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
          { label: t("Reference"), value: <Figure>{code}</Figure> },
          { label: t("Date"), value: view.date ? formatDate(view.date) : "—" },
          ...(full?.supplierEmail ? [{ label: t("Email"), value: full.supplierEmail }] : []),
          ...(full?.supplierPhone ? [{ label: t("Phone"), value: full.supplierPhone }] : []),
        ]}
      />

      {/* One column: the figures need the dialog's whole width. */}
      <FieldSection title={t("Amount")} stacked className="mt-5 border-t">
        {/* Lines only on an expense that came from an order with items. */}
        {items.length > 0 ? (
          <OrderLines items={items} money={money} />
        ) : null}
        <LineItemTotals>
          <LineItemTotalRow label={t("Paid")} value={money(view.paidAmount)} />
          <LineItemTotalRow label={t("Remaining")} value={money(remaining)} />
          <LineItemTotalRow total label={t("Total")} value={money(view.amount)} />
        </LineItemTotals>
      </FieldSection>

      {full?.notes && full.notes !== view.name ? (
        <FieldSection title={t("Notes")} stacked>
          <p className="whitespace-pre-wrap text-sm text-muted-foreground">{full.notes}</p>
        </FieldSection>
      ) : null}

      {/* From creation onward; each entry carries what had been paid by then. */}
      <OrderHistory
        title={t("Payment history")}
        changes={changes}
        label={(change) => {
          const status = String(change.after.paymentStatus);
          return (
            <>
              <BillStatusBadge status={BILL_STATUS_OF[status] ?? "unpaid"} />
              {status !== "unpaid" ? <Figure>{money(Number(change.after.paidAmount ?? 0))}</Figure> : null}
            </>
          );
        }}
      />

      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
