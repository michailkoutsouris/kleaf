import { useMemo, type Ref } from "react";
import type { ColumnDef, ColumnFiltersState, Table } from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Badge } from "@/components/ui/badge";
import { INVENTORY_ITEM_STATUS } from "@/components/inventory/inventory-ui";
import { PencilIcon, WarningIcon, ArrowsDownUpIcon } from "@/components/ui/phosphor-icons";
import { formatNumber } from "@/lib/formats";
import {
  deleteInventoryItem,
  type InventoryItem,
  type InventoryCategory,
  type InventoryItemStatus,
} from "@/lib/storage";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t } from "@/lib/i18n";
import { formatUnitLabel } from "@/lib/unit-options";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { InventoryItemActionsMenu } from "@/components/inventory/InventoryItemActionsMenu";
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

// Colour is the stock's status: red when there is none, amber when it is low.
const getStockBadge = (item: InventoryItem) => {
  if (item.currentStock <= 0) {
    return (
      <Badge tone="danger" icon={WarningIcon}>
        {t("Out of Stock")}
      </Badge>
    );
  }
  if (item.lowStock) {
    return <Badge tone="warning">{t("Low Stock")}</Badge>;
  }
  return <Badge tone="neutral">{t("In Stock")}</Badge>;
};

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
  const { formatAmount: formatCurrency, currencyCode } = useOrganizationCurrency();
  const remove = useRowDelete<InventoryItem>(
    items,
    (item, { cascade }) => deleteInventoryItem(item.id, cascade),
    { rowId: (item) => item.id, name: (item) => item.name, entityType: "inventory_item" },
  );

  const columns = useMemo<ColumnDef<InventoryItem>[]>(() => {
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
          placeholder: t("Search items (name, SKU, barcode)..."),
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
        // Filter-only column (always hidden): hosts the previous "Sales"
        // sellable / inventory-only filter, which has no display column.
        id: "sellable",
        accessorFn: (item) => (item.isSellable ? "sellable" : "inventory-only"),
        filterFn: arrIncludesExact,
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Sales"),
          variant: "multiSelect",
          options: [
            { value: "sellable", label: t("Sellable") },
            { value: "inventory-only", label: t("Inventory only") },
          ],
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
                {formatNumber(item.currentStock)} {formatUnitLabel(item.unit)}
              </DataTableNumericText>
              {(item.reservedStock ?? 0) > 0 ? (
                <span className="text-xs text-muted-foreground">
                  {" "}
                  ({formatNumber(item.reservedStock)} {t("reserved")})
                </span>
              ) : null}
            </div>
          );
        },
        // The previous "Stock" filter buckets: low uses the server's
        // lowStock flag, in/out derive from the current stock level.
        filterFn: (row, _columnId, value) => {
          const selected = Array.isArray(value) ? (value as string[]) : [];
          if (selected.length === 0) return true;
          const item = row.original;
          return selected.some((s) => {
            if (s === "low") return !!item.lowStock;
            if (s === "out") return item.currentStock <= 0;
            if (s === "in") return item.currentStock > 0;
            return false;
          });
        },
        meta: {
          label: t("Stock"), align: "right",
          variant: "multiSelect",
          options: [
            { value: "in", label: t("In Stock") },
            { value: "low", label: t("Low Stock") },
            { value: "out", label: t("Out of Stock") },
          ],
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
        accessorFn: (item) =>
          item.currentStock <= 0 ? "out" : item.lowStock ? "low" : "in",
        cell: ({ row }) => getStockBadge(row.original),
        enableSorting: false,
        meta: {
          label: t("Stock Status"),
          exportValue: (item) =>
            item.currentStock <= 0 ? t("Out of Stock") : item.lowStock ? t("Low Stock") : t("In Stock"),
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
        accessorFn: (item) => item.sellingPrice ?? 0,
        cell: ({ row }) => (
          (row.original.sellingPrice ?? 0) > 0 ? (
            <DataTableAmountText>{formatCurrency(row.original.sellingPrice)}</DataTableAmountText>
          ) : (
            <DataTablePlaceholder />
          )
        ),
        meta: {
          label: t("Selling Price"),
          align: "right",
          exportValue: (item) => ((item.sellingPrice ?? 0) > 0 ? Number(item.sellingPrice).toFixed(2) : ""),
        },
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
    ];

    defs.push(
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
              onDelete={remove.ask}
            />
          </>
        ),
        { buttons: 3 },
      ),
    );

    return defs;
  }, [
    categories,
    onEdit,
    onAdjustStock,
    onCountStock,
    onTransferStock,
    onViewTracking,
    currencyCode,
    remove.ask,
  ]);

  const table = useDataTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      // The "Sales" column exists only to host its filter; the barcode and the minimum are in Columns.
      columnVisibility: { sellable: false, barcode: false, minimumStock: false },
    },
  });

  // The page owns the empty dataset (its zero state invites the first item);
  // this table owns search, filters and "no match".
  return (
    <>
      <DataTable table={table} instanceRef={instanceRef} onRowClick={onEdit} filterRequest={filterRequest} summaryLabel={t("items")} pendingRowIds={remove.pendingRowIds}>
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete Item")} />
    </>
  );
};

export default InventoryItemsTable;
