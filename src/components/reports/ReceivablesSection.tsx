import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { PaymentReminderDialog } from "@/components/reports/PaymentReminderDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { CheckCircleIcon, EnvelopeIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { t } from "@/lib/i18n";
import { formatMoney } from "@/shared/currency";

export type AgingRow = {
  customerPublicId: string | null;
  customerName: string;
  customerEmail: string | null;
  outstanding: number;
  current: number;
  d30: number;
  d60: number;
  d90: number;
  d90plus: number;
  oldestDays: number;
  openCount: number;
};

export type Aging = {
  rows: AgingRow[];
  totals: {
    outstanding: number;
    current: number;
    d30: number;
    d60: number;
    d90: number;
    d90plus: number;
  };
};

/**
 * Receivables aging and payment reminders, the Sales page's Receivables tab:
 * unpaid and partly paid sales bucketed by age per customer. A customer's
 * reminder opens as an email draft in the owner's mail app or prints as a
 * letter. The page reads the aging once and hands it over.
 */
export function ReceivablesSection({
  aging,
  loading = false,
  error,
  onRetry,
  currency,
}: {
  aging: Aging | undefined;
  loading?: boolean;
  /** The aging could not be read and there is nothing to show. */
  error?: string;
  onRetry?: () => void;
  currency: string | null;
}) {
  const [reminding, setReminding] = useState<{ id: string; name: string } | null>(null);

  const money = (v: number) => formatMoney(v, currency);
  const rows = useMemo(() => aging?.rows ?? [], [aging]);
  const totals = aging?.totals;

  /** An age bucket: its amount, or a dash when nothing is owed in it. */
  const bucket = (id: string, label: string, amount: (row: AgingRow) => number, overdue = false): ColumnDef<AgingRow> => ({
    id,
    accessorFn: amount,
    cell: ({ row }) =>
      amount(row.original) > 0 ? (
        <DataTableAmountText className={overdue ? "text-destructive" : undefined}>{money(amount(row.original))}</DataTableAmountText>
      ) : (
        <DataTablePlaceholder />
      ),
    enableSorting: false,
    meta: { label, align: "right" },
  });

  // No search and no filters on this table, so no DataTableToolbar; the rows
  // come in the local service's order (most owed first).
  const columns: ColumnDef<AgingRow>[] = [
    {
      id: "customer",
      accessorKey: "customerName",
      cell: ({ row }) => <DataTablePrimaryText>{row.original.customerName}</DataTablePrimaryText>,
      enableSorting: false,
      enableHiding: false,
      meta: { label: t("Customer") },
    },
    {
      id: "openCount",
      accessorKey: "openCount",
      cell: ({ row }) => (
        <DataTableNumericText>{row.original.openCount}</DataTableNumericText>
      ),
      enableSorting: false,
      meta: { label: t("Open sales"), align: "right" },
    },
    {
      id: "oldestDays",
      accessorKey: "oldestDays",
      cell: ({ row }) => (
        <DataTableNumericText>{row.original.oldestDays}</DataTableNumericText>
      ),
      enableSorting: false,
      meta: { label: t("Oldest (days)"), align: "right" },
    },
    bucket("current", t("Current"), (row) => row.current),
    bucket("d30", t("31–60 days"), (row) => row.d30),
    bucket("d60", t("61–90 days"), (row) => row.d60),
    bucket("d90", t("90+ days"), (row) => row.d90 + row.d90plus, true),
    {
      id: "outstanding",
      accessorKey: "outstanding",
      cell: ({ row }) => (
        <DataTableAmountText className="font-semibold">{money(row.original.outstanding)}</DataTableAmountText>
      ),
      enableSorting: false,
      enableHiding: false,
      meta: { label: t("Outstanding"), align: "right" },
    },
    rowActionsColumn<AgingRow>(
      (row) => (
        <>
          <DataTableIconActionButton
            aria-label={t("Payment reminder")}
            disabled={!row.customerPublicId}
            onClick={() =>
              row.customerPublicId &&
              setReminding({ id: row.customerPublicId, name: row.customerName })
            }
          >
            <EnvelopeIcon />
          </DataTableIconActionButton>
        </>
      ),
      { buttons: 1 },
    ),
  ];

  const table = useDataTable({
    data: rows,
    columns,
    getRowId: (row) => row.customerPublicId ?? row.customerName,
    initialState: {
      // Server order preserved (the table was never client-sorted).
      sorting: [],
    },
  });

  const nothingOwed = aging !== undefined && rows.length === 0;

  return (
    <>
      <SectionHeader
        className="pt-1"
        actions={
          totals && rows.length > 0 ? (
            <p className="text-control text-muted-foreground">
              {t("Outstanding")}: <span className="font-mono font-semibold tabular-nums text-foreground">{money(totals.outstanding)}</span>
              {/* Over 90 days is the 91–120 bucket plus the older one, as the 90+ column sums them. */}
              {totals.d90 + totals.d90plus > 0 ? (
                <>
                  {" · "}
                  <span className="text-destructive">
                    <span className="font-mono tabular-nums">{money(totals.d90 + totals.d90plus)}</span> {t("over 90 days")}
                  </span>
                </>
              ) : null}
            </p>
          ) : null
        }
      />
      {nothingOwed ? (
        <DataTableZeroState
          icon={<CheckCircleIcon />}
          title={t("Nothing outstanding")}
          description={t("Sales recorded as unpaid or partially paid are listed here until they are settled.")}
        />
      ) : (
        <DataTable
          table={table}
          onRowClick={(row) => row.customerPublicId && setReminding({ id: row.customerPublicId, name: row.customerName })}
          summaryLabel={t("customers")}
          loading={loading}
          error={error}
          onRetry={onRetry}
        />
      )}
      {reminding ? <PaymentReminderDialog customer={reminding} onClose={() => setReminding(null)} /> : null}
    </>
  );
}
