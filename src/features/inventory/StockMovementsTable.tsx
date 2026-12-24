import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { VocabularyBadge } from "@/components/ui/badge";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTableAmountText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { TONE_TEXT } from "@/components/ui/tone";
import { RECORD_DATE_TIME, formatDate, formatMoney, formatNumber, formatSignedNumber, useDisplayMemo } from "@/lib/formats";
import type { InventoryStockMovement } from "./inventory-storage";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import { FIELD_LABELS } from "@/shared/field-labels";
import { cn } from "@/lib/utils";
import { api } from "@/lib/rpc-api";
import { recordNote, stockMovementSource } from "@/lib/record-source";
import { STOCK_MOVEMENT_TYPE } from "./inventory-ui";
import { STOCK_MOVEMENT_DIRECTION } from "@/shared/vocabularies";
import { RECORD_WORDING } from "@/lib/record-wording";

interface StockMovementsTableProps {
  itemId?: string;
  /** The items by id, so a log of every item's movements can say which item each one moved. */
  itemNames?: ReadonlyMap<string, string>;
}

const getMovementBadge = (type: string) => (
  <VocabularyBadge vocabulary={STOCK_MOVEMENT_TYPE} value={type} />
);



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
  const quantity = movement.quantity ?? 0;
  if (quantity !== 0) {
    return quantity > 0 ? "in" : "out";
  }
  return STOCK_MOVEMENT_DIRECTION[movement.movementType] === "in" ? "in" : "out";
};

/** The movement's note, else what moved it, worded (the service stores no text for that). */
const movementNote = (movement: InventoryStockMovement) =>
  recordNote({ notes: movement.notes, ...stockMovementSource({ ...movement, direction: getMovementDirection(movement) }) });

/** What a unit cost, where it is known: goods a supplier sent free cost 0, but a typed 0 is a cost nobody entered. */
const knownCost = ({ unitCost, costBasis }: InventoryStockMovement) => (costBasis === "net" ? unitCost : unitCost || undefined);

const StockMovementsTable = ({ itemId, itemNames }: StockMovementsTableProps) => {
  const { currencyCode } = useBusinessCurrency();
  const {
    data: movementsData,
    isPending: isLoading,
    error: serverError,
    refetch,
  } = useRpcQuery(api.inventory.listStockMovements, { itemId });
  // The server filters to the item and sends the latest first.
  const movements = useMemo(() => movementsData ?? [], [movementsData]);

  const columns = useDisplayMemo<ColumnDef<InventoryStockMovement>[]>(
    () => [
      {
        id: "date",
        accessorKey: "createdAt",
        cell: ({ row }) => <DataTableDateText>{formatDate(row.original.createdAt, RECORD_DATE_TIME)}</DataTableDateText>,
        meta: {
          label: t("Date"),
          exportValue: (movement) => formatDate(movement.createdAt, RECORD_DATE_TIME),
          variant: "text",
          search: (movement) => [
            movement.id,
            itemNames?.get(movement.itemId ?? ""),
            movementNote(movement),
            movement.batchNumber,
          ],
          placeholder: t(RECORD_WORDING.stock_movement.search),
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
          const signedQuantity = (direction === "in" ? 1 : -1) * Math.abs(movement.quantity ?? 0);
          return (
            <DataTableNumericText
              // Stock that came in reads as a gain; what left is plain ink.
              className={cn("font-medium", direction === "in" ? TONE_TEXT.success : "text-foreground")}
            >
              {formatSignedNumber(signedQuantity)}
            </DataTableNumericText>
          );
        },
        enableSorting: false,
        meta: {
          label: t("Quantity"),
          align: "right",
          exportValue: (movement) => (getMovementDirection(movement) === "in" ? 1 : -1) * Math.abs(movement.quantity ?? 0),
        },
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
        meta: { label: t("Stock before"), align: "right" },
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
        meta: { label: t("Stock after"), align: "right" },
      },
      {
        id: "unitCost",
        accessorKey: "unitCost",
        // A delivery's is its real price, to parts of a cent; any other movement carries what the item was said to cost by then.
        cell: ({ row }) => {
          const cost = knownCost(row.original);
          return cost == null ? <DataTablePlaceholder /> : <DataTableAmountText>{formatMoney(cost, currencyCode, { maximumFractionDigits: 4 })}</DataTableAmountText>;
        },
        enableSorting: false,
        meta: { label: t(FIELD_LABELS.unitCost), align: "right", money: true, exportValue: (movement) => knownCost(movement) ?? "" },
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
        meta: { label: t("Batch/lot") },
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
        meta: { label: t("Notes"), truncate: true, exportValue: (movement) => movementNote(movement) ?? "" },
      },
    ],
    [itemNames, itemId, currencyCode],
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
        loading={isLoading}
        error={serverError && movementsData === undefined ? t("Unable to load data. Please try again.") : undefined}
        onRetry={() => void refetch()}
      >
        <DataTableToolbar table={table} exportName="stock-movements" />
      </DataTable>
    </>
  );
};

export default StockMovementsTable;
