import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { Card, CardContent } from "@/components/ui/card";
import { PaymentReminderDialog } from "@/components/reports/PaymentReminderDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import "@/components/ui/data-table/types";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import { Dialog } from "@/components/ui/dialog";
import {
  DataTableAmountText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { CheckCircleIcon, EnvelopeIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState } from "@/components/ui/state";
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
    header: () => <div className="text-right">{label}</div>,
    cell: ({ row }) => (
      <div className="text-right">
        {amount(row.original) > 0 ? (
          <DataTableAmountText className={overdue ? "text-destructive" : undefined}>{money(amount(row.original))}</DataTableAmountText>
        ) : (
          <DataTablePlaceholder />
        )}
      </div>
    ),
    enableSorting: false,
    meta: { label },
  });

  // No search and no filters on this table, so no DataTableToolbar; the rows
  // come in the local service's order (most owed first).
  const columns: ColumnDef<AgingRow>[] = [
    {
      id: "customer",
      accessorKey: "customerName",
      header: () => t("Customer"),
      cell: ({ row }) => <DataTablePrimaryText>{row.original.customerName}</DataTablePrimaryText>,
      enableSorting: false,
      enableHiding: false,
      meta: { label: t("Customer") },
    },
    {
      id: "openCount",
      accessorKey: "openCount",
      header: () => <div className="text-right">{t("Open sales")}</div>,
      cell: ({ row }) => (
        <div className="text-right">
          <DataTableNumericText>{row.original.openCount}</DataTableNumericText>
        </div>
      ),
      enableSorting: false,
      meta: { label: t("Open sales") },
    },
    {
      id: "oldestDays",
      accessorKey: "oldestDays",
      header: () => <div className="text-right">{t("Oldest (days)")}</div>,
      cell: ({ row }) => (
        <div className="text-right">
          <DataTableNumericText>{row.original.oldestDays}</DataTableNumericText>
        </div>
      ),
      enableSorting: false,
      meta: { label: t("Oldest (days)") },
    },
    bucket("current", t("Current"), (row) => row.current),
    bucket("d30", "31–60", (row) => row.d30),
    bucket("d60", "61–90", (row) => row.d60),
    bucket("d90", "90+", (row) => row.d90 + row.d90plus, true),
    {
      id: "outstanding",
      accessorKey: "outstanding",
      header: () => <div className="text-right">{t("Outstanding")}</div>,
      cell: ({ row }) => (
        <div className="text-right">
          <DataTableAmountText className="font-semibold">{money(row.original.outstanding)}</DataTableAmountText>
        </div>
      ),
      enableSorting: false,
      enableHiding: false,
      meta: { label: t("Outstanding") },
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => (
        <DataTableRowActions>
          <DataTableIconActionButton
            aria-label={t("Payment reminder")}
            disabled={!row.original.customerPublicId}
            onClick={() =>
              row.original.customerPublicId &&
              setReminding({ id: row.original.customerPublicId, name: row.original.customerName })
            }
          >
            <EnvelopeIcon />
          </DataTableIconActionButton>
        </DataTableRowActions>
      ),
      enableSorting: false,
      enableHiding: false,
      size: 56,
    },
  ];

  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (row) => row.customerPublicId ?? row.customerName,
    initialState: {
      // Server order preserved (the table was never client-sorted).
      sorting: [],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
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
              {totals.d90plus > 0 ? (
                <>
                  {" · "}
                  <span className="text-destructive">
                    <span className="font-mono tabular-nums">{money(totals.d90plus)}</span> {t("over 90 days")}
                  </span>
                </>
              ) : null}
            </p>
          ) : null
        }
      />
      {nothingOwed ? (
        <Card>
          <CardContent className="py-10">
            <EmptyState
              icon={<CheckCircleIcon />}
              title={t("Nothing outstanding")}
              description={t("Sales recorded as unpaid or partially paid are listed here until they are settled.")}
            />
          </CardContent>
        </Card>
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
      <Dialog open={reminding !== null} onOpenChange={(open) => !open && setReminding(null)}>
        {reminding ? <PaymentReminderDialog customer={reminding} onClose={() => setReminding(null)} /> : null}
      </Dialog>
    </>
  );
}
