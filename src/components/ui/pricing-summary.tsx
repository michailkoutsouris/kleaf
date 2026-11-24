import type { ReactNode } from "react";

import { Separator } from "@/components/ui/separator";
import { SummaryStack, SummaryStackRow } from "@/components/ui/summary-stack";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/shared/currency";

export interface PricingRow {
  label: string;
  value: number;
  /** Render as a deduction with a leading minus (e.g. a discount). */
  negative?: boolean;
}

interface PricingSummaryProps {
  /** Lines shown above the bold total (subtotal, tax, shipping, discount, …). */
  rows: PricingRow[];
  total: number;
  currency?: string;
  /** Defaults to "Total". */
  totalLabel?: ReactNode;
  className?: string;
}

/**
 * The universal pricing block — a surface card of money rows, a divider, then a
 * bold total. Shared by the order dialog (pinned at the top), the expenses/bill
 * views and every order/bill detail dialog, so pricing reads identically
 * everywhere. Rows with a `value` of 0 are omitted to keep the block compact;
 * pass only what the record actually has.
 */
export function PricingSummary({
  rows,
  total,
  currency,
  totalLabel,
  className,
}: PricingSummaryProps) {
  const locale = getLanguage() === "el" ? "el-GR" : "en-US";
  const money = (value: number) => formatMoney(value, currency, { locale });
  const visible = rows.filter((row) => Number(row.value) !== 0);

  return (
    <div className={cn("korvin-dialog-surface p-4", className)}>
      <SummaryStack>
        {visible.map((row) => (
          <SummaryStackRow
            key={row.label}
            label={row.label}
            value={row.negative ? `−${money(row.value)}` : money(row.value)}
            labelClassName="text-muted-foreground"
            valueClassName="tabular-nums"
          />
        ))}
        <Separator />
        <div className="flex items-center justify-between text-lg font-semibold">
          <span>{totalLabel ?? t("Total")}</span>
          <span className="tabular-nums">{money(total)}</span>
        </div>
      </SummaryStack>
    </div>
  );
}
