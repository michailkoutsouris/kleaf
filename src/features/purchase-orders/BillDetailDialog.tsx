import { PaymentList } from "@/features/payments/PaymentList";
import { filesSidecarAction } from "@/components/files/RecordFiles";
import { paymentsSidecarAction } from "@/features/payments/PaymentsDialog";
import { usePaidRecord } from "@/features/payments/payments-storage";
import { BillStatusBadge, paidBill } from "./OrderPayment";
import { FieldSection, NotesDisplay } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { FactList } from "@/components/ui/page-header";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { formatDate, formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { Bill } from "./purchase-orders-storage";
import { OrderLines, useOrderDetail } from "./order-detail";
import { Figure } from "@/components/ui/figure";
import { owed } from "@/shared/balances";

interface BillDetailDialogProps {
  open: boolean;
  onClose: () => void;
  /** The list-row summary — paints instantly while the full record loads. */
  bill: Bill | null;
  supplierName: string;
}

// Read-only overview of a bill (an expense, or an order of item lines).
export function BillDetailDialog({
  open,
  onClose,
  bill,
  supplierName,
}: BillDetailDialogProps) {
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const { view, full } = useOrderDetail(bill, open);

  // Payments are recorded in the sidecar beside the read-only view.
  const paid = usePaidRecord(view ? paidBill(view) : null);
  const items = full?.items ?? [];
  const currency = full?.currency ?? bill?.currency ?? businessCurrency;
  const money = (value: number) => formatMoney(value, currency);

  if (!view || !paid.record) return null;

  const { paidAmount, paymentStatus, payments } = paid.record;
  const remaining = owed(view.amount, paidAmount, paymentStatus, currency);
  const code = view.id;

  return (
    <FormDialogShell open={open} onClose={onClose} quickAdd={[...paymentsSidecarAction(paid), ...filesSidecarAction(view.id)]} showsMoney
      size="2xl"
      allowDismiss
      title={
        <span className="inline-flex items-center gap-2">
          {view.name || code}
          <BillStatusBadge status={paymentStatus} />
        </span>
      }
      description={supplierName}
    >
      <FactList
        items={[
          { label: t("Reference"), value: <Figure>{code}</Figure> },
          { label: t("Date"), value: formatDate(view.date) },
          ...(view.dueDate ? [{ label: t("Due date"), value: formatDate(view.dueDate) }] : []),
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
          <LineItemTotalRow label={t("Paid")} value={money(paidAmount)} />
          <LineItemTotalRow label={t("Remaining")} value={money(remaining)} />
          <LineItemTotalRow total label={t("Total")} value={money(view.amount)} />
        </LineItemTotals>
      </FieldSection>

      {/* An expense's notes are its title: shown there, not twice. */}
      <NotesDisplay notes={full?.notes !== view.name ? full?.notes : null} />

      <FieldSection title={t("Payments")} stacked>
        <PaymentList payments={payments} currency={currency} />
      </FieldSection>

      <FormDialogFooter cancel="Close" />
    </FormDialogShell>
  );
}
