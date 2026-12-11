import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Badge } from "@/components/ui/badge";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { NUMERIC_DATE, formatDate as formatLocaleDate, formatNumber } from "@/lib/formats";
import { type InventoryStockMovement } from "@/lib/storage";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t, useLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { api } from "@/lib/rpc-api";
import { ClockIcon } from "@/components/ui/phosphor-icons";
import { STOCK_IN_MOVEMENTS, STOCK_MOVEMENT_TYPE } from "@/components/inventory/inventory-ui";

interface StockMovementsTableProps {
  itemId?: string;
  /** The items by id, so a log of every item's movements can say which item each one moved. */
  itemNames?: ReadonlyMap<string, string>;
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

const getMovementBadge = (type: string) => (
  <Badge tone={STOCK_MOVEMENT_TYPE.tone(type) ?? "neutral"} icon={STOCK_MOVEMENT_TYPE.icon(type) ?? ClockIcon}>
    {STOCK_MOVEMENT_TYPE.label(type)}
  </Badge>
);

const formatDate = (dateString: string | undefined) => {
  if (!dateString) return "-";
  return formatLocaleDate(dateString, { ...NUMERIC_DATE, hour: "2-digit", minute: "2-digit" });
};


const getMovementDirection = (movement: InventoryStockMovement) => {
  // Quantities are stored signed (negative going out); the stock before and
  // after say the same and are read first.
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
  return STOCK_IN_MOVEMENTS.includes(movement.movementType) ? "in" : "out";
};

/** The movement's note, else, for a sale's own movement, which sale moved it (the service stores no text). */
const movementNote = (movement: InventoryStockMovement) =>
  movement.notes?.trim() ||
  (movement.referenceType === "customer_sale"
    ? getMovementDirection(movement) === "in"
      ? t("Customer sale reversal")
      : t("Customer sale")
    : undefined);

const StockMovementsTable = ({ itemId, itemNames }: StockMovementsTableProps) => {
  const language = useLanguage();
  const {
    data: movementsData,
    isPending: isLoading,
    error: serverError,
    refetch,
  } = useRpcQuery<InventoryStockMovement[]>(api.inventory.listStockMovements, {
    itemId,
    limit: 100,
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
        cell: ({ row }) => <DataTableDateText>{formatDate(row.original.createdAt)}</DataTableDateText>,
        meta: {
          label: t("Date"),
          variant: "text",
          search: (movement) => [
            movement.id,
            itemNames?.get(movement.itemId ?? ""),
            movementNote(movement),
            movement.batchNumber,
          ],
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
              cell: ({ getValue }) =>
                getValue() ? (
                  <DataTablePrimaryText>{String(getValue())}</DataTablePrimaryText>
                ) : (
                  <DataTablePlaceholder />
                ),
              enableSorting: false,
              meta: { label: t("Item"), truncate: true },
            } satisfies ColumnDef<InventoryStockMovement>,
          ]
        : []),
      {
        id: "type",
        accessorKey: "movementType",
        cell: ({ row }) => getMovementBadge(row.original.movementType),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: STOCK_MOVEMENT_TYPE.options(),
        },
        enableSorting: false,
      },
      {
        id: "quantity",
        accessorKey: "quantity",
        cell: ({ row }) => {
          const movement = row.original;
          const direction = getMovementDirection(movement);
          const absoluteQuantity = Math.abs(Number(movement.quantity ?? 0));
          return (
            <DataTableNumericText
              // Stock that came in reads as a gain; what left is plain ink.
              className={cn("font-medium", direction === "in" ? "text-success" : "text-foreground")}
            >
              {direction === "in" ? "+" : "-"}
              {formatNumber(absoluteQuantity)}
            </DataTableNumericText>
          );
        },
        enableSorting: false,
        meta: { label: t("Quantity"), align: "right" },
      },
      {
        id: "stockBefore",
        accessorKey: "stockBefore",
        cell: ({ row }) => (
          row.original.stockBefore !== undefined ? (
            <DataTableNumericText className="text-muted-foreground">
              {formatNumber(row.original.stockBefore)}
            </DataTableNumericText>
          ) : (
            <DataTablePlaceholder />
          )
        ),
        enableSorting: false,
        meta: { label: t("Stock Before"), align: "right" },
      },
      {
        id: "stockAfter",
        accessorKey: "stockAfter",
        cell: ({ row }) => (
          row.original.stockAfter !== undefined ? (
            <DataTableNumericText className="font-medium">{formatNumber(row.original.stockAfter)}</DataTableNumericText>
          ) : (
            <DataTablePlaceholder />
          )
        ),
        enableSorting: false,
        meta: { label: t("Stock After"), align: "right" },
      },
      {
        id: "batch",
        accessorKey: "batchNumber",
        cell: ({ row }) =>
          row.original.batchNumber ? (
            <DataTableCodeText>{row.original.batchNumber}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Batch/Lot") },
      },
      {
        id: "notes",
        accessorKey: "notes",
        cell: ({ row }) => {
          const movementNotes = movementNote(row.original);
          return movementNotes ? (
            <DataTableSecondaryText>{movementNotes}</DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          );
        },
        enableSorting: false,
        meta: { label: t("Notes"), truncate: true },
      },
    ],
    [itemNames, itemId, language],
  );

  const table = useDataTable({
    data: movements,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      // Data is pre-sorted newest-first (createdAt desc, id tiebreak).
      sorting: [],
    },
  });

  if (movementsData !== undefined && movements.length === 0) {
    return (
      <ZeroState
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
