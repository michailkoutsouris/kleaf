import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { Button } from "@/components/ui/button";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { ClipboardTextIcon } from "@/components/ui/phosphor-icons";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { formatDate, formatNumber, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { COUNT_DUE_DAYS } from "@/shared/vocabularies";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { ZeroState } from "@/components/ui/state";

/** One row of inventory.listCountDueItems. */
export interface CountDueItem {
  id: string;
  name: string;
  sku: string;
  currentStock: number;
  lastCountedAt: number | null;
  daysSinceCount: number | null;
}

/** Items due for a cycle count (never counted, or not in COUNT_DUE_DAYS), longest-waiting first. */
export function CountDueTable({ onCount }: { onCount: (itemId: string) => void }) {
  const { data, isPending, error, refetch } = useRpcQuery(api.inventory.listCountDueItems, {});
  const items = useMemo(() => data ?? [], [data]);

  const columns = useDisplayMemo<ColumnDef<CountDueItem>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        cell: ({ row }) => <DataTablePrimaryText>{row.original.name}</DataTablePrimaryText>,
        meta: { label: t("Item") },
      },
      {
        id: "sku",
        accessorKey: "sku",
        cell: ({ row }) => <DataTableCodeText>{row.original.sku}</DataTableCodeText>,
        meta: { label: t("SKU") },
      },
      {
        id: "currentStock",
        accessorKey: "currentStock",
        cell: ({ row }) => <DataTableNumericText>{formatNumber(row.original.currentStock)}</DataTableNumericText>,
        meta: { label: t("Current stock") },
      },
      {
        id: "lastCountedAt",
        accessorFn: (row) => row.lastCountedAt ?? 0,
        cell: ({ row }) =>
          row.original.lastCountedAt ? (
            <DataTableDateText>{formatDate(new Date(row.original.lastCountedAt))}</DataTableDateText>
          ) : (
            <DataTablePlaceholder>{t("Never counted")}</DataTablePlaceholder>
          ),
        meta: {
          label: t("Last counted"),
          exportValue: (row) => (row.lastCountedAt ? formatDate(new Date(row.lastCountedAt)) : t("Never counted")),
        },
      },
      {
        // Counting is what this list is for: the action is a named button, not an icon.
        ...rowActionsColumn<CountDueItem>((item) => (
          <Button size="sm" variant="outline" onClick={() => onCount(item.id)}>
            <ClipboardTextIcon />
            {t("Count stock")}
          </Button>
        )),
        size: 148,
      },
    ],
    [onCount],
  );

  const table = useDataTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
  });

  if (data !== undefined && items.length === 0) {
    return (
      <ZeroState
        icon={<StaticModuleIcon module="inventory" />}
        title={t("No counts due")}
        description={t("Every stocked item was counted in the last {{days}} days.", { days: COUNT_DUE_DAYS })}
      />
    );
  }

  return (
    <DataTable
      table={table}
      onRowClick={(item) => onCount(item.id)}
      loading={isPending}
      error={error && data === undefined ? t("Unable to load data. Please try again.") : undefined}
      onRetry={() => void refetch()}
    >
      <DataTableToolbar table={table} exportName="count-due" />
    </DataTable>
  );
}
