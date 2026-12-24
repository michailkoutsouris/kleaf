import type { ReactNode } from "react";

import { DataTableRowActions } from "@/components/ui/data-table-actions";
import { DataTableAmountText, DataTableDateText, DataTablePlaceholder, DataTableSecondaryText } from "@/components/ui/data-table-content";
import { EmptyLine } from "@/components/ui/state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { PAYMENT_METHOD } from "@/lib/payment-vocabularies";
import type { Payment } from "./payments-storage";

interface PaymentListProps {
  payments: readonly Payment[];
  currency?: string | null;
  /** Each payment's buttons; none where the list is only read. */
  actions?: (payment: Payment) => ReactNode;
  selectedId?: string;
}

/** The payments of one record, by date: when, how, how much. */
export function PaymentList({ payments, currency, actions, selectedId }: PaymentListProps) {
  if (payments.length === 0) return <EmptyLine>{t("No payments recorded yet.")}</EmptyLine>;
  return (
    <div className="kleaf-inset-list overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("Date")}</TableHead>
            <TableHead>{t("Payment method")}</TableHead>
            <TableHead>{t("Reference")}</TableHead>
            <TableHead align="right">{t("Amount")}</TableHead>
            {actions ? (
              <TableHead>
                <span className="sr-only">{t("Actions")}</span>
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {payments.map((payment) => (
            <TableRow key={payment.id} data-state={payment.id === selectedId ? "selected" : undefined}>
              <TableCell>
                <DataTableDateText>{formatDate(payment.date)}</DataTableDateText>
              </TableCell>
              <TableCell>{payment.paymentMethod ? PAYMENT_METHOD.label(payment.paymentMethod) : <DataTablePlaceholder />}</TableCell>
              <TableCell>{payment.reference ? <DataTableSecondaryText>{payment.reference}</DataTableSecondaryText> : <DataTablePlaceholder />}</TableCell>
              <TableCell align="right">
                <DataTableAmountText>{formatMoney(payment.amount, currency)}</DataTableAmountText>
              </TableCell>
              {actions ? (
                <TableCell align="right">
                  <DataTableRowActions>{actions(payment)}</DataTableRowActions>
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
