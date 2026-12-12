import { type Ref } from "react";
import type { ColumnDef, ColumnFiltersState, Table } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Badge } from "@/components/ui/badge";
import { INVENTORY_ITEM_STATUS, STOCK_LEVEL, stockLevel, type StockLevel } from "./inventory-ui";
import { PencilIcon, ArrowsDownUpIcon } from "@/components/ui/phosphor-icons";
import { formatNumber, useDisplayMemo } from "@/lib/formats";
import { deleteInventoryItem, type InventoryItem, type InventoryCategory } from "./inventory-storage";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t } from "@/lib/i18n";
import { formatQuantity } from "@/lib/unit-options";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { InventoryItemActionsMenu } from "./InventoryItemActionsMenu";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

interface InventoryItemsTableProps {
  items: InventoryItem[];
  categories: InventoryCategory[];
  onEdit: (item: InventoryItem) => void;
  onAdjustStock: (item: InventoryItem) => void;
  onCountStock: (item: InventoryItem) => void;
  onTransferStock: (item: InventoryItem) => void;
  onViewTracking: (item: InventoryItem) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
  /** The table, for the page's CSV export (DataTable `instanceRef`). */
  instanceRef?: Ref<Table<InventoryItem>>;
}

const InventoryItemsTable = ({
  items,
  categories,
  onEdit,
  onAdjustStock,
  onCountStock,
  onTransferStock,
  onViewTracking,
  filterRequest,
  instanceRef,
}: InventoryItemsTableProps) => {
  const { formatAmount: formatCurrency } = useOrganizationCurrency();
  const remove = useRowDelete<InventoryItem>(
    items,
    (item, { cascade }) => deleteInventoryItem(item.id, cascade),
    { rowId: (item) => item.id, name: (item) => item.name, entityType: "inventory_item" },
  );
  const askDelete = remove.ask;

  const columns = useDisplayMemo<ColumnDef<InventoryItem>[]>(() => {
    const defs: ColumnDef<InventoryItem>[] = [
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
          search: (item) => [item.name, item.sku, item.barcode, item.description],
          placeholder: t("Search items (name, SKU, barcode, description)…"),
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
              {(item.reservedStock ?? 0) > 0 ? (
                <span className="text-xs text-muted-foreground">
                  {" "}
                  ({t("{{count}} reserved", { count: formatNumber(item.reservedStock) })})
                </span>
              ) : null}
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
        meta: { label: t("Minimum Stock"), align: "right" },
      },
      {
        id: "stockStatus",
        accessorFn: stockLevel,
        cell: ({ getValue }) => {
          const level = getValue<StockLevel>();
          return <Badge tone={STOCK_LEVEL.tone(level)} icon={STOCK_LEVEL.icon(level)}>{STOCK_LEVEL.label(level)}</Badge>;
        },
        enableSorting: false,
        meta: {
          label: t("Stock Status"),
          exportValue: (item) => STOCK_LEVEL.label(stockLevel(item)),
        },
      },
      {
        id: "costPrice",
        accessorKey: "costPrice",
        cell: ({ row }) => (
          <DataTableAmountText>{formatCurrency(row.original.costPrice)}</DataTableAmountText>
        ),
        meta: { label: t("Cost Price"), align: "right", money: true },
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
        meta: { label: t("Selling Price"), align: "right", money: true },
      },
      {
        id: "status",
        accessorKey: "status",
        cell: ({ row }) => (
          <Badge tone={INVENTORY_ITEM_STATUS.tone(row.original.status)}>
            {INVENTORY_ITEM_STATUS.label(row.original.status)}
          </Badge>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: INVENTORY_ITEM_STATUS.options(),
        },
      },
      rowActionsColumn<InventoryItem>(
        (item) => (
          // The two frequent actions, then the rest behind More actions.
          <>
            <IconActionButton onClick={() => onAdjustStock(item)} aria-label={t("Adjust Stock")}>
              <ArrowsDownUpIcon />
            </IconActionButton>
            <IconActionButton onClick={() => onEdit(item)} aria-label={t("Edit item")}>
              <PencilIcon />
            </IconActionButton>
            <InventoryItemActionsMenu
              item={item}
              onCountStock={onCountStock}
              onTransferStock={onTransferStock}
              onViewTracking={onViewTracking}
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
      <DataTable table={table} instanceRef={instanceRef} onRowClick={onEdit} filterRequest={filterRequest} pendingRowIds={remove.pendingRowIds}>
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete item")} />
    </>
  );
};

export default InventoryItemsTable;
