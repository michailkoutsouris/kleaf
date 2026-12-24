import { useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { PaymentReminderDialog } from "./PaymentReminderDialog";
import { StatementDialog } from "./StatementDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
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
import { CheckCircleIcon, ClipboardTextIcon, EnvelopeIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { TONE_TEXT } from "@/components/ui/tone";
import { t } from "@/lib/i18n";
import { formatMoney, formatNumber, formatTotalsByCurrency, useDisplayMemo } from "@/lib/formats";
import { ZeroState } from "@/components/ui/state";
import { Figure } from "@/components/ui/figure";
import { AGING_BUCKETS, OVERDUE_AGING_BUCKETS } from "@/shared/vocabularies";
import type { RpcResult } from "@/lib/rpc-api";
import { walkInLabel } from "@/lib/walk-in";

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
  const [reminding, setReminding] = useState<{ id: string; name: string } | null>(null);
  const [statementOf, setStatementOf] = useState<{ id: string; name: string; currency: string | null } | null>(null);

  const rows = useDisplayMemo(
    () =>
      (aging?.rows ?? []).map((row) => ({
        ...row,
        customerName: row.customerId ? row.customerName || "—" : walkInLabel(),
      })),
    [aging],
  );
  const totals = aging?.totals ?? [];
  // What is owed past the current bucket, per currency.
  const overdue = totals
    .map((total) => ({ currency: total.currency, amount: OVERDUE_AGING_BUCKETS.reduce((sum, id) => sum + total[id], 0) }))
    .filter((total) => total.amount > 0);

  // No search and no filters, but the toolbar stays for Columns and Export CSV;
  // the rows come in the local service's order (most owed first).
  const columns = useDisplayMemo<ColumnDef<AgingRow>[]>(() => {
    const formatCellMoney = (v: number, code: string | null) => formatMoney(v, code ?? currency);
    /** An age bucket: its amount, or a dash when nothing is owed in it. */
    const bucket = (id: string, label: string, amount: (row: AgingRow) => number, overdue = false): ColumnDef<AgingRow> => ({
      id,
      accessorFn: amount,
      cell: ({ row }) =>
        amount(row.original) > 0 ? (
          <DataTableAmountText className={overdue ? TONE_TEXT.danger : undefined}>
            {formatCellMoney(amount(row.original), row.original.currency)}
          </DataTableAmountText>
        ) : (
          <DataTablePlaceholder />
        ),
      enableSorting: false,
      meta: { label, align: "right", money: true },
    });

    return [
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
          <DataTableNumericText>{formatNumber(row.original.openCount)}</DataTableNumericText>
        ),
        enableSorting: false,
        meta: { label: t("Open sales"), align: "right" },
      },
      {
        id: "oldestDays",
        accessorKey: "oldestDays",
        cell: ({ row }) => (
          <DataTableNumericText>{formatNumber(row.original.oldestDays)}</DataTableNumericText>
        ),
        enableSorting: false,
        meta: { label: t("Oldest (days)"), align: "right" },
      },
      ...AGING_BUCKETS.map(({ id, label, overdue: late }) => bucket(id, t(label), (row) => row[id], late)),
      {
        id: "outstanding",
        accessorKey: "outstanding",
        cell: ({ row }) => (
          <DataTableAmountText className="font-semibold">
            {formatCellMoney(row.original.outstanding, row.original.currency)}
          </DataTableAmountText>
        ),
        enableSorting: false,
        enableHiding: false,
        meta: { label: t("Outstanding"), align: "right", money: true },
      },
      rowActionsColumn<AgingRow>(
        (row) => (
          <>
            <IconActionButton
              aria-label={t("Payment reminder")}
              disabled={!row.customerId}
              onClick={() =>
                row.customerId &&
                setReminding({ id: row.customerId, name: row.customerName })
              }
            >
              <EnvelopeIcon />
            </IconActionButton>
            <IconActionButton
              aria-label={t("Statement")}
              disabled={!row.customerId}
              onClick={() => row.customerId && setStatementOf({ id: row.customerId, name: row.customerName, currency: row.currency })}
            >
              <ClipboardTextIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    ];
  }, [currency]);

  const table = useDataTable({
    data: rows,
    columns,
    getRowId: (row) => `${row.customerId ?? row.customerName}:${row.currency}`,
    initialState: {
      sorting: [],
    },
  });

  const nothingOwed = aging !== undefined && rows.length === 0;

  return (
    <>
      <SectionHeader
        className="pt-1"
        actions={
          totals.length > 0 && rows.length > 0 ? (
            <p className="text-control text-muted-foreground">
              <LabelValue label={t("Outstanding")}>
                <Figure className="font-semibold text-foreground">
                  {formatTotalsByCurrency(
                    totals.map((total) => ({ amount: total.outstanding, currency: total.currency ?? currency })),
                    currency,
                  )}
                </Figure>
              </LabelValue>
              {overdue.length > 0 ? (
                <>
                  {" · "}
                  <span className={TONE_TEXT.danger}>
                    <LabelValue label={t("Overdue")}>
                      <Figure>
                        {formatTotalsByCurrency(
                          overdue.map((total) => ({ amount: total.amount, currency: total.currency ?? currency })),
                          currency,
                        )}
                      </Figure>
                    </LabelValue>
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
          onRowClick={(row) => row.customerId && setReminding({ id: row.customerId, name: row.customerName })}
          rowClickable={(row) => Boolean(row.customerId)}
          loading={loading}
          error={error}
          onRetry={onRetry}
        >
          <DataTableToolbar table={table} exportName="receivables" />
        </DataTable>
      )}
      {reminding ? <PaymentReminderDialog customer={reminding} onClose={() => setReminding(null)} /> : null}
      {statementOf ? <StatementDialog customer={statementOf} currency={statementOf.currency} onClose={() => setStatementOf(null)} /> : null}
    </>
  );
}
