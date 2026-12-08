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
import { Badge } from "@/components/ui/badge";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { NUMERIC_DATE, formatDate as formatLocaleDate, formatNumber } from "@/lib/formats";
import { type InventoryStockMovement } from "@/lib/storage";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { api } from "@/lib/rpc-api";
import { StackPlusIcon, StackMinusIcon, ArrowClockwiseIcon, ArrowCounterClockwiseIcon, WarningIcon, ClockIcon } from "@/components/ui/phosphor-icons";

interface StockMovementsTableProps {
  itemId?: string;
  /** The items by id, so a log of every item's movements can say which item each one moved. */
  itemNames?: ReadonlyMap<string, string>;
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

// One chip per movement: its own glyph says the kind. Colour is kept for
// what is a loss (damaged, expired); the rest are neutral.
const MOVEMENT_ICONS: Record<string, typeof ClockIcon> = {
  in: StackPlusIcon,
  initial: StackPlusIcon,
  out: StackMinusIcon,
  sale: StackMinusIcon,
  return: ArrowCounterClockwiseIcon,
  adjustment: ArrowClockwiseIcon,
  transfer: ArrowClockwiseIcon,
  damaged: WarningIcon,
  expired: WarningIcon,
};

const getMovementBadge = (type: string) => {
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
  const loss = type === "damaged" || type === "expired";

  return (
    <Badge variant={loss ? "destructive" : "secondary"} icon={MOVEMENT_ICONS[type] ?? ClockIcon}>
      {labels[type] || type}
    </Badge>
  );
};

const formatDate = (dateString: string | undefined) => {
  if (!dateString) return "-";
  return formatLocaleDate(dateString, { ...NUMERIC_DATE, hour: "2-digit", minute: "2-digit" });
};


const getMovementDirection = (movement: InventoryStockMovement) => {
  // The stock before and after say which way it went, whatever sign the
  // quantity was stored with (a "stock out" is stored as a positive number).
  if (
    movement.stockBefore !== undefined &&
    movement.stockAfter !== undefined &&
    movement.stockAfter !== movement.stockBefore
  ) {
    return movement.stockAfter > movement.stockBefore ? "in" : "out";
  }
  const quantity = Number(movement.quantity ?? 0);
  if (quantity !== 0) {
    return quantity > 0 ? "in" : "out";
  }
  return ["in", "return", "initial"].includes(movement.movementType)
    ? "in"
    : "out";
};

const StockMovementsTable = ({ itemId, itemNames, refreshNonce }: StockMovementsTableProps) => {
  // refreshNonce participates in the query key so external inventory events
  // (item edits, PO receives) force a refetch.
  const {
    data: movementsData,
    isPending: isLoading,
    error: serverError,
    refetch,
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
        // The toolbar's text filter searches the movement id, the item's
        // name, the notes and the batch number.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "").toLowerCase();
          if (!query) return true;
          const movement = row.original;
          return (
            movement.id.toLowerCase().includes(query) ||
            (itemNames?.get(movement.itemId ?? "")?.toLowerCase().includes(query) ?? false) ||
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
      // A log of every item's movements says which item each one moved.
      ...(itemNames && !itemId
        ? [
            {
              id: "item",
              accessorFn: (movement) => itemNames.get(movement.itemId ?? "") ?? "",
              header: ({ column }) => <DataTableColumnHeader column={column} label={t("Item")} />,
              cell: ({ getValue }) =>
                getValue() ? (
                  <DataTablePrimaryText className="max-w-[16rem]">{String(getValue())}</DataTablePrimaryText>
                ) : (
                  <DataTablePlaceholder>-</DataTablePlaceholder>
                ),
              enableSorting: false,
              meta: { label: t("Item") },
            } satisfies ColumnDef<InventoryStockMovement>,
          ]
        : []),
      {
        id: "type",
        accessorKey: "movementType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => getMovementBadge(row.original.movementType),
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
                // Stock that came in reads as a gain; what left is plain ink.
                className={cn("font-medium", direction === "in" ? "text-success" : "text-foreground")}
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
        cell: ({ row }) =>
          row.original.batchNumber ? (
            <DataTableCodeText>{row.original.batchNumber}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        enableSorting: false,
        meta: { label: t("Batch/Lot") },
      },
      {
        id: "notes",
        accessorKey: "notes",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Notes")} />
        ),
        // One line per row: a long note is cut short and whole in its tooltip.
        cell: ({ row }) => {
          const movementNotes = row.original.notes?.trim();
          return movementNotes ? (
            <DataTableSecondaryText className="max-w-[20rem]" title={movementNotes}>
              {movementNotes}
            </DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          );
        },
        enableSorting: false,
        meta: { label: t("Notes") },
      },
    ],
    [itemNames, itemId],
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

  if (movementsData !== undefined && movements.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="inventory" />}
        title={t("No stock movements yet")}
        description={t("Inventory changes will appear here as items are received, sold or adjusted.")}
      />
    );
  }

  return (
    <>
      {serverError && movements.length > 0 ? <StaleDataNotice /> : null}
      <DataTable
        table={table}
        summaryLabel={t("movements")}
        loading={isLoading}
        error={serverError && movementsData === undefined ? t("Unable to load data. Please try again.") : undefined}
        onRetry={() => void refetch()}
      >
        <DataTableToolbar table={table} />
      </DataTable>
    </>
  );
};

export default StockMovementsTable;
