import { FieldWarning } from "@/components/ui/field";
import { formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { PaidRecord } from "./payments-storage";

type Paid = Pick<PaidRecord, "paidAmount"> | null;

/** Whether a record edited down to `total` comes to less than what is paid of it. */
const isBelowPaid = (record: Paid, total: number) => record != null && total < record.paidAmount;

/** What a save adds when the total went below what is paid: that the new total is all that was paid. */
export const paidAtTotal = (record: Paid, total: number) => (isBelowPaid(record, total) ? { paymentStatus: "paid" as const } : {});

/** Says so, before it is saved. */
export function LoweredPaymentsWarning({ record, total, currency }: { record: Paid; total: number; currency?: string | null }) {
  if (!isBelowPaid(record, total)) return null;
  return (
    <FieldWarning role="status">
      {t("{{paid}} is recorded as paid, which is more than the new total. Saving lowers or removes the latest payments to match.", { paid: formatMoney(record!.paidAmount, currency) })}
    </FieldWarning>
  );
}
