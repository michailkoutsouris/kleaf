import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { PaymentReminderDialog } from "@/components/sales/PaymentReminderDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { LabelValue } from "@/components/ui/label-value";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableAmountText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { CheckCircleIcon, EnvelopeIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { t, useLanguage } from "@/lib/i18n";
import { formatMoney } from "@/lib/formats";
import { ZeroState } from "@/components/ui/state";
import { Figure } from "@/components/ui/figure";
import { AGING_BUCKETS } from "@/shared/vocabularies";
import type { RpcResult } from "@/lib/rpc-api";

/** receivables.getAging's answer: open sales bucketed by age, per customer. */
export type Aging = RpcResult<"receivables.getAging">;
export type AgingRow = Aging["rows"][number];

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
  const language = useLanguage();
  const [reminding, setReminding] = useState<{ id: string; name: string } | null>(null);

  /** Each row and total is in one currency; one with none is in the business currency. */
  const money = (v: number, code: string | null) => formatMoney(v, code ?? currency);
  const rows = useMemo(
    () =>
      (aging?.rows ?? []).map((row) => ({
        ...row,
        customerName: row.customerPublicId ? row.customerName || "—" : t("Walk-in"),
      })),
    [aging, language],
  );
  const totals = aging?.totals ?? [];
  const overdue = totals.filter((total) => total.d90 > 0);

  /** An age bucket: its amount, or a dash when nothing is owed in it. */
  const bucket = (id: string, label: string, amount: (row: AgingRow) => number, overdue = false): ColumnDef<AgingRow> => ({
    id,
    accessorFn: amount,
    cell: ({ row }) =>
      amount(row.original) > 0 ? (
        <DataTableAmountText className={overdue ? "text-destructive" : undefined}>{money(amount(row.original), row.original.currency)}</DataTableAmountText>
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
    ...AGING_BUCKETS.map(({ id, label }) => bucket(id, t(label), (row) => row[id], id === "d90")),
    {
      id: "outstanding",
      accessorKey: "outstanding",
      cell: ({ row }) => (
        <DataTableAmountText className="font-semibold">{money(row.original.outstanding, row.original.currency)}</DataTableAmountText>
      ),
      enableSorting: false,
      enableHiding: false,
      meta: { label: t("Outstanding"), align: "right" },
    },
    rowActionsColumn<AgingRow>(
      (row) => (
        <>
          <IconActionButton
            aria-label={t("Payment reminder")}
            disabled={!row.customerPublicId}
            onClick={() =>
              row.customerPublicId &&
              setReminding({ id: row.customerPublicId, name: row.customerName })
            }
          >
            <EnvelopeIcon />
          </IconActionButton>
        </>
      ),
      { buttons: 1 },
    ),
  ];

  const table = useDataTable({
    data: rows,
    columns,
    getRowId: (row) => `${row.customerPublicId ?? row.customerName}:${row.currency}`,
    initialState: {
      // Server order preserved (the table was never client-sorted).
      sorting: [],
    },
  });

  const nothingOwed = aging !== undefined && rows.length === 0;
  // Split around the slot so the amount keeps its figure style wherever the language puts it.
  const overNinety = t("{{amount}} over 90 days").split("{{amount}}");

  return (
    <>
      <SectionHeader
        className="pt-1"
        actions={
          totals.length > 0 && rows.length > 0 ? (
            <p className="text-control text-muted-foreground">
              <LabelValue label={t("Outstanding")}>
                <Figure className="font-semibold text-foreground">
                  {totals.map((total) => money(total.outstanding, total.currency)).join(" · ")}
                </Figure>
              </LabelValue>
              {overdue.length > 0 ? (
                <>
                  {" · "}
                  <span className="text-destructive">
                    {overNinety[0]}
                    <Figure>{overdue.map((total) => money(total.d90, total.currency)).join(" + ")}</Figure>
                    {overNinety[1]}
                  </span>
                </>
              ) : null}
            </p>
          ) : null
        }
      />
      {nothingOwed ? (
        <ZeroState
          icon={<CheckCircleIcon />}
          title={t("Nothing outstanding")}
          description={t("Sales recorded as unpaid or partially paid are listed here until they are settled.")}
        />
      ) : (
        <DataTable
          table={table}
          onRowClick={(row) => row.customerPublicId && setReminding({ id: row.customerPublicId, name: row.customerName })}
          loading={loading}
          error={error}
          onRetry={onRetry}
        />
      )}
      {reminding ? <PaymentReminderDialog customer={reminding} onClose={() => setReminding(null)} /> : null}
    </>
  );
}
