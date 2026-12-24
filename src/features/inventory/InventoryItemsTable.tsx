import type { TileFilters } from "@/components/ui/data-table/tile-filters";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { VocabularyBadge } from "@/components/ui/badge";
import { STOCK_LEVEL, stockLevel, type StockLevel } from "./inventory-ui";
import { ACTIVE_STATUS } from "@/lib/vocabulary";
import { PencilIcon, ArrowsDownUpIcon } from "@/components/ui/phosphor-icons";
import { formatNumber, useDisplayMemo } from "@/lib/formats";
import { deleteInventoryItem, type InventoryItem, type InventoryCategory } from "./inventory-storage";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t } from "@/lib/i18n";
import { formatQuantity } from "@/lib/unit-options";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { InventoryItemActionsMenu } from "./InventoryItemActionsMenu";
import { BulkChangeButton } from "@/components/BulkChangeDialog";
import { InventoryBulkDialog } from "./InventoryBulkDialog";
import { rowActionsColumn, selectColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { RECORD_WORDING } from "@/lib/record-wording";
import { SEARCH_FIELDS } from "@/shared/search";
import { FIELD_LABELS } from "@/shared/field-labels";

/** The filters a metric tile opens this table with (useTileFilters). */
export const INVENTORY_ITEM_FILTERS = {
  active: [{ id: "status", value: ["active"] }],
  lowStock: [{ id: "currentStock", value: ["low"] }],
  outOfStock: [{ id: "currentStock", value: ["out"] }],
} satisfies Record<string, TileFilters>;

interface InventoryItemsTableProps {
  items: InventoryItem[];
  categories: InventoryCategory[];
  onEdit: (item: InventoryItem) => void;
  onAdjustStock: (item: InventoryItem) => void;
  onCountStock: (item: InventoryItem) => void;
  onTransferStock: (item: InventoryItem) => void;
  onViewTracking: (item: InventoryItem) => void;
  onPrintLabels: (item: InventoryItem) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const InventoryItemsTable = ({
  items,
  categories,
  onEdit,
  onAdjustStock,
  onCountStock,
  onTransferStock,
  onViewTracking,
  onPrintLabels,
  filterRequest,
}: InventoryItemsTableProps) => {
  const { formatAmount: formatCurrency } = useBusinessCurrency();
  const remove = useRowDelete<InventoryItem>(
    items,
    (item, options) => deleteInventoryItem(item.id, options),
    { kind: "inventory_item", rowId: (item) => item.id, name: (item) => item.name },
  );
  const askDelete = remove.ask;

  const columns = useDisplayMemo<ColumnDef<InventoryItem>[]>(() => {
    const defs: ColumnDef<InventoryItem>[] = [
      selectColumn<InventoryItem>((item) => item.name),
      {
        id: "sku",
        accessorKey: "sku",
        cell: ({ row }) => (
          <DataTableCodeText className="text-foreground">
            {row.original.sku}
          </DataTableCodeText>
        ),
        meta: { label: t("SKU") },
      },
      {
        id: "name",
        accessorKey: "name",
        sortingFn: (a, b) => a.original.name.localeCompare(b.original.name),
        // One line per row: whether it is sold is the Sales filter, and the
        // barcode is a column one click away in Columns.
        cell: ({ row }) => (
          <DataTablePrimaryText title={row.original.description || undefined}>
            {row.original.name}
          </DataTablePrimaryText>
        ),
        meta: {
          label: t("Item"),
          truncate: true,
          variant: "text",
          search: SEARCH_FIELDS.inventoryItem,
          placeholder: t(RECORD_WORDING.inventory_item.search),
        },
        enableHiding: false,
      },
      {
        id: "barcode",
        accessorKey: "barcode",
        cell: ({ row }) =>
          row.original.barcode ? (
            <DataTableCodeText>{row.original.barcode}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Barcode") },
      },
      {
        id: "categoryName",
        accessorKey: "categoryName",
        cell: ({ row }) =>
          row.original.categoryName || (
            <DataTablePlaceholder />
          ),
        // The filter matches on the category id (the options' values), not
        // on the displayed name.
        filterFn: (row, _columnId, value) => {
          const selected = Array.isArray(value) ? (value as string[]) : [];
          if (selected.length === 0) return true;
          return selected.includes(row.original.categoryId?.toString() ?? "");
        },
        meta: {
          label: t("Category"),
          variant: "multiSelect",
          options: categories.map((cat) => ({
            value: cat.id.toString(),
            label: cat.name,
          })),
        },
      },
      {
        id: "currentStock",
        accessorKey: "currentStock",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="whitespace-nowrap">
              <DataTableNumericText>
                {formatQuantity(item.currentStock, item.unit)}
              </DataTableNumericText>
            </div>
          );
        },
        // The filter is on the stock level, the number column's natural grouping.
        filterFn: (row, _columnId, value) =>
          !Array.isArray(value) || value.length === 0 || value.includes(stockLevel(row.original)),
        meta: {
          label: t("Stock"), align: "right",
          variant: "multiSelect",
          options: STOCK_LEVEL.options(),
        },
      },
      {
        id: "minimumStock",
        accessorKey: "minimumStock",
        cell: ({ row }) => (
          <DataTableNumericText>{formatNumber(row.original.minimumStock)}</DataTableNumericText>
        ),
        meta: { label: t("Minimum stock"), align: "right" },
      },
      {
        id: "stockStatus",
        accessorFn: stockLevel,
        cell: ({ getValue }) => {
          const level = getValue<StockLevel>();
          return <VocabularyBadge vocabulary={STOCK_LEVEL} value={level} />;
        },
        enableSorting: false,
        meta: {
          label: t("Stock status"),
          exportValue: (item) => STOCK_LEVEL.label(stockLevel(item)),
        },
      },
      {
        id: "costPrice",
        accessorKey: "costPrice",
        cell: ({ row }) => (
          <DataTableAmountText>{formatCurrency(row.original.costPrice)}</DataTableAmountText>
        ),
        meta: { label: t(FIELD_LABELS.unitCost), align: "right", money: true },
      },
      {
        id: "sellingPrice",
        // No price is an empty CSV cell, not 0.
        accessorFn: (item) => item.sellingPrice || null,
        cell: ({ row }) => (
          (row.original.sellingPrice ?? 0) > 0 ? (
            <DataTableAmountText>{formatCurrency(row.original.sellingPrice)}</DataTableAmountText>
          ) : (
            <DataTablePlaceholder />
          )
        ),
        meta: { label: t(FIELD_LABELS.sellingPrice), align: "right", money: true },
      },
      {
        id: "status",
        accessorKey: "status",
        cell: ({ row }) => (
          <VocabularyBadge vocabulary={ACTIVE_STATUS} value={row.original.status} />
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: ACTIVE_STATUS.options(),
        },
      },
      rowActionsColumn<InventoryItem>(
        (item) => (
          // The two frequent actions, then the rest behind More actions.
          <>
            <IconActionButton onClick={() => onAdjustStock(item)} aria-label={t("Adjust stock")}>
              <ArrowsDownUpIcon />
            </IconActionButton>
            <IconActionButton onClick={() => onEdit(item)} aria-label={t(RECORD_WORDING.inventory_item.edit)}>
              <PencilIcon />
            </IconActionButton>
            <InventoryItemActionsMenu
              item={item}
              onCountStock={onCountStock}
              onTransferStock={onTransferStock}
              onViewTracking={onViewTracking}
              onPrintLabels={onPrintLabels}
              onDelete={askDelete}
            />
          </>
        ),
        { buttons: 3 },
      ),
    ];

    return defs;
  }, [
    categories,
    onEdit,
    onAdjustStock,
    onCountStock,
    onTransferStock,
    onViewTracking,
    onPrintLabels,
    askDelete,
    formatCurrency,
  ]);

  const table = useDataTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      // The "Sales" column exists only to host its filter; the barcode and the minimum are in Columns.
      columnVisibility: { barcode: false, minimumStock: false },
    },
  });

  // The page owns the empty dataset (its zero state invites the first item);
  // this table owns search, filters and "no match".
  return (
    <>
      <DataTable table={table} onRowClick={onEdit} filterRequest={filterRequest} pendingRowIds={remove.pendingRowIds}>
        <DataTableToolbar table={table} exportName="inventory">
          <BulkChangeButton table={table} dialog={InventoryBulkDialog} />
        </DataTableToolbar>
      </DataTable>

      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.inventory_item.delete)} />
    </>
  );
};

export default InventoryItemsTable;
