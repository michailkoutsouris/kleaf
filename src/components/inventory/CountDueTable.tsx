import { useMemo } from "react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { Button } from "@/components/ui/button";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { ClipboardTextIcon } from "@/components/ui/phosphor-icons";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { formatDate, formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/** One row of inventory.listCountDueItems. */
export interface CountDueItem {
  id: string;
  name: string;
  sku: string;
  currentStock: number;
  lastCountedAt: number | null;
  daysSinceCount: number | null;
}

/** Items due for a cycle count (never counted, or not in 90 days), longest-waiting first. */
export function CountDueTable({ onCount }: { onCount: (itemId: string) => void }) {
  const { data, isPending, error, refetch } = useRpcQuery<CountDueItem[]>(api.inventory.listCountDueItems, {});
  const items = useMemo(() => data ?? [], [data]);

  const columns = useMemo<ColumnDef<CountDueItem>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Item")} />,
        cell: ({ row }) => <DataTablePrimaryText>{row.original.name}</DataTablePrimaryText>,
        meta: { label: t("Item") },
      },
      {
        id: "sku",
        accessorKey: "sku",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("SKU")} />,
        cell: ({ row }) => <DataTableCodeText>{row.original.sku}</DataTableCodeText>,
        meta: { label: t("SKU") },
      },
      {
        id: "currentStock",
        accessorKey: "currentStock",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Current Stock")} />,
        cell: ({ row }) => <DataTableNumericText>{formatNumber(row.original.currentStock)}</DataTableNumericText>,
        meta: { label: t("Current Stock") },
      },
      {
        id: "lastCountedAt",
        accessorFn: (row) => row.lastCountedAt ?? 0,
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Last counted")} />,
        cell: ({ row }) =>
          row.original.lastCountedAt ? (
            <DataTableDateText>{formatDate(new Date(row.original.lastCountedAt))}</DataTableDateText>
          ) : (
            <DataTablePlaceholder>{t("Never counted")}</DataTablePlaceholder>
          ),
        meta: { label: t("Last counted") },
      },
      {
        id: "actions",
        size: 148,
        header: () => <span className="sr-only">{t("Actions")}</span>,
        // Counting is what this list is for: the action is a named button, not an icon.
        cell: ({ row }) => (
          <div className="flex items-center justify-end">
            <Button size="sm" variant="outline" onClick={() => onCount(row.original.id)}>
              <ClipboardTextIcon />
              {t("Count Stock")}
            </Button>
          </div>
        ),
        enableSorting: false,
        enableHiding: false,
      },
    ],
    [onCount],
  );

  const table = useReactTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      // The server sends the longest-waiting first.
      sorting: [],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (data !== undefined && items.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="inventory" />}
        title={t("No counts due")}
        description={t("Every stocked item was counted in the last 90 days.")}
      />
    );
  }

  return (
    <DataTable
      table={table}
      onRowClick={(item) => onCount(item.id)}
      summaryLabel={t("items")}
      loading={isPending}
      error={error && data === undefined ? t("Unable to load data. Please try again.") : undefined}
      onRetry={() => void refetch()}
    />
  );
}
