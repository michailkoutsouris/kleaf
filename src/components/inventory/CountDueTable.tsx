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
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableStateRow, DataTableZeroState } from "@/components/ui/data-table-state";
import { ClipboardList } from "@/components/ui/phosphor-icons";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Table, TableBody } from "@/components/ui/table";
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
  const { data, isPending } = useRpcQuery<CountDueItem[]>(api.inventory.listCountDueItems, {});
  const items = useMemo(() => data ?? [], [data]);

  const columns = useMemo<ColumnDef<CountDueItem>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Item")} />,
        cell: ({ row }) => (
          <DataTableTextStack>
            <DataTablePrimaryText>{row.original.name}</DataTablePrimaryText>
            <DataTableCodeText>{row.original.sku}</DataTableCodeText>
          </DataTableTextStack>
        ),
        meta: { label: t("Item") },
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
        size: 56,
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => (
          <div className="flex items-center justify-end">
            <DataTableIconActionButton
              onClick={() => onCount(row.original.id)}
              title={t("Count Stock")}
              aria-label={t("Count Stock")}
            >
              <ClipboardList className="h-4 w-4" />
            </DataTableIconActionButton>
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

  if (isPending) {
    return (
      <Table>
        <TableBody>
          <DataTableStateRow state="loading" colSpan={4} message={t("Loading...")} />
        </TableBody>
      </Table>
    );
  }

  if (items.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="inventory" className="h-10 w-10" />}
        title={t("No counts due")}
        description={t("Every stocked item was counted in the last 90 days.")}
      />
    );
  }

  return <DataTable table={table} summaryLabel={t("items")} />;
}
