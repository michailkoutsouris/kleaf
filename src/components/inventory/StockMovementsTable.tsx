import { useMemo } from "react";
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

import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Table, TableBody } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  DataTableZeroState,
  DataTableStateRow,
} from "@/components/ui/data-table-state";
import {
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { type InventoryStockMovement } from "@/lib/storage";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t, getLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { api } from "@/lib/rpc-api";
import { format } from "date-fns";
import { el, enUS } from "date-fns/locale";
import {
  PackagePlus,
  PackageMinus,
  RefreshCw,
  Undo2,
  AlertTriangle,
  Clock,
} from "@/components/ui/phosphor-icons";

interface StockMovementsTableProps {
  itemId?: string;
  /** Increment to force a refetch (e.g. after a realtime inventory event). */
  refreshNonce?: number;
}

const sortStockMovementsDescending = (
  left: InventoryStockMovement,
  right: InventoryStockMovement,
) => {
  const leftTime = Date.parse(left.createdAt ?? "");
  const rightTime = Date.parse(right.createdAt ?? "");
  return (
    (Number.isFinite(rightTime) ? rightTime : 0) -
      (Number.isFinite(leftTime) ? leftTime : 0) ||
    right.id.localeCompare(left.id)
  );
};

const getMovementIcon = (type: string) => {
  switch (type) {
    case "in":
    case "initial":
      return <PackagePlus className="h-4 w-4 text-primary" />;
    case "out":
    case "sale":
      return <PackageMinus className="h-4 w-4 text-destructive" />;
    case "return":
      return <Undo2 className="h-4 w-4 text-primary" />;
    case "adjustment":
    case "transfer":
      return <RefreshCw className="h-4 w-4 text-muted-foreground" />;
    case "damaged":
    case "expired":
      return <AlertTriangle className="h-4 w-4 text-destructive" />;
    default:
      return <Clock className="h-4 w-4 text-muted-foreground" />;
  }
};

const getMovementBadge = (type: string) => {
  const styles: Record<
    string,
    { variant: "default" | "secondary" | "outline" | "destructive"; className?: string }
  > = {
    in: { variant: "default" },
    out: { variant: "destructive" },
    adjustment: { variant: "secondary" },
    transfer: { variant: "secondary" },
    sale: { variant: "secondary" },
    return: { variant: "default" },
    damaged: { variant: "destructive" },
    expired: { variant: "destructive" },
    initial: { variant: "outline", className: "text-muted-foreground" },
  };

  const labels: Record<string, string> = {
    in: t("Stock In"),
    out: t("Stock Out"),
    adjustment: t("Adjustment"),
    transfer: t("Transfer"),
    sale: t("Sale"),
    return: t("Return"),
    damaged: t("Damaged"),
    expired: t("Expired"),
    initial: t("Initial"),
  };

  const style = styles[type] || { variant: "secondary" as const };

  return <Badge variant={style.variant} className={style.className}>{labels[type] || type}</Badge>;
};

const formatDate = (dateString: string | undefined) => {
  if (!dateString) return "-";
  const locale = getLanguage() === "el" ? el : enUS;
  try {
    return format(new Date(dateString), "dd/MM/yyyy HH:mm", { locale });
  } catch {
    return "-";
  }
};

const formatNumber = (num: number) => {
  return new Intl.NumberFormat(
    getLanguage() === "el" ? "el-GR" : "en-US"
  ).format(num);
};

const getMovementDirection = (movement: InventoryStockMovement) => {
  const quantity = Number(movement.quantity ?? 0);
  if (quantity !== 0) {
    return quantity > 0 ? "in" : "out";
  }
  return ["in", "return", "initial"].includes(movement.movementType)
    ? "in"
    : "out";
};

const StockMovementsTable = ({ itemId, refreshNonce }: StockMovementsTableProps) => {
  // refreshNonce participates in the query key so external inventory events
  // (item edits, PO receives) force a refetch.
  const {
    data: movementsData,
    isPending: isLoading,
    error: serverError,
  } = useRpcQuery<InventoryStockMovement[]>(api.inventory.listStockMovements, {
    itemId,
    limit: 100,
    refreshNonce: refreshNonce ?? 0,
  });
  const movements = useMemo(
    () =>
      (movementsData ?? [])
        .filter((movement) => !itemId || movement.itemId === itemId)
        .sort(sortStockMovementsDescending),
    [movementsData, itemId],
  );

  const columns = useMemo<ColumnDef<InventoryStockMovement>[]>(
    () => [
      {
        id: "date",
        accessorKey: "createdAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Date")} />
        ),
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <DataTableDateText>
              {formatDate(row.original.createdAt)}
            </DataTableDateText>
          </div>
        ),
        // The toolbar's text filter replicates the previous multi-field
        // search: movement id, notes and batch number.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "").toLowerCase();
          if (!query) return true;
          const movement = row.original;
          return (
            movement.id.toLowerCase().includes(query) ||
            (movement.notes?.toLowerCase().includes(query) ?? false) ||
            (movement.batchNumber?.toLowerCase().includes(query) ?? false)
          );
        },
        meta: {
          label: t("Date"),
          variant: "text",
          placeholder: t("Search by notes or batch number..."),
        },
        enableSorting: false,
        enableHiding: false,
      },
      {
        id: "type",
        accessorKey: "movementType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            {getMovementIcon(row.original.movementType)}
            {getMovementBadge(row.original.movementType)}
          </div>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: [
            { value: "in", label: t("Stock In") },
            { value: "out", label: t("Stock Out") },
            { value: "adjustment", label: t("Adjustment") },
            { value: "sale", label: t("Sale") },
            { value: "return", label: t("Return") },
            { value: "damaged", label: t("Damaged") },
            { value: "expired", label: t("Expired") },
            { value: "initial", label: t("Initial") },
          ],
        },
        enableSorting: false,
      },
      {
        id: "quantity",
        accessorKey: "quantity",
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Quantity")} />
          </div>
        ),
        cell: ({ row }) => {
          const movement = row.original;
          const direction = getMovementDirection(movement);
          const absoluteQuantity = Math.abs(Number(movement.quantity ?? 0));
          return (
            <div className="text-right">
              <DataTableNumericText
                className={cn(
                  "font-medium",
                  direction === "in"
                    ? "text-primary"
                    : "text-destructive"
                )}
              >
                {direction === "in" ? "+" : "-"}
                {formatNumber(absoluteQuantity)}
              </DataTableNumericText>
            </div>
          );
        },
        enableSorting: false,
        meta: { label: t("Quantity") },
      },
      {
        id: "stockBefore",
        accessorKey: "stockBefore",
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Stock Before")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right text-muted-foreground">
            {row.original.stockBefore !== undefined ? (
              <DataTableNumericText className="text-muted-foreground">
                {formatNumber(row.original.stockBefore)}
              </DataTableNumericText>
            ) : (
              <DataTablePlaceholder>-</DataTablePlaceholder>
            )}
          </div>
        ),
        enableSorting: false,
        meta: { label: t("Stock Before") },
      },
      {
        id: "stockAfter",
        accessorKey: "stockAfter",
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Stock After")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right font-medium">
            {row.original.stockAfter !== undefined ? (
              <DataTableNumericText>
                {formatNumber(row.original.stockAfter)}
              </DataTableNumericText>
            ) : (
              <DataTablePlaceholder>-</DataTablePlaceholder>
            )}
          </div>
        ),
        enableSorting: false,
        meta: { label: t("Stock After") },
      },
      {
        id: "batch",
        accessorKey: "batchNumber",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Batch/Lot")} />
        ),
        cell: ({ row }) => {
          const movement = row.original;
          const movementNotes = movement.notes?.trim();
          return (
            <div className="max-w-[280px]">
              <DataTableTextStack>
                {movement.batchNumber ? (
                  <DataTablePrimaryText className="text-[0.8rem] font-medium text-foreground">
                    {movement.batchNumber}
                  </DataTablePrimaryText>
                ) : (
                  <DataTablePlaceholder>-</DataTablePlaceholder>
                )}
                {movementNotes ? (
                  <DataTableSecondaryText className="overflow-visible whitespace-pre-wrap break-words text-foreground/72">
                    {movementNotes}
                  </DataTableSecondaryText>
                ) : null}
              </DataTableTextStack>
            </div>
          );
        },
        enableSorting: false,
        meta: { label: t("Batch/Lot") },
      },
    ],
    [],
  );

  const table = useReactTable({
    data: movements,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      // Data is pre-sorted newest-first (createdAt desc, id tiebreak).
      sorting: [],
      // "All" preselected — pagination kicks in only when the user picks a size.
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (isLoading) {
    return (
      <Table>
        <TableBody>
          <DataTableStateRow
            state="loading"
            colSpan={6}
            message={t("Loading stock movements...")}
          />
        </TableBody>
      </Table>
    );
  }

  if (movements.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="inventory" className="h-10 w-10" />}
        title={t("No stock movements yet")}
        description={t("Inventory changes will appear here as items are received, sold or adjusted.")}
      />
    );
  }

  return (
    <DataTable
      table={table}
      summaryLabel={
        serverError
          ? `${t("movements")} · ${t("Showing local inventory data while sync retries.")}`
          : t("movements")
      }
    >
      <DataTableToolbar table={table} />
    </DataTable>
  );
};

export default StockMovementsTable;
