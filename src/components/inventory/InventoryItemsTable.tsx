import { useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
} from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Badge } from "@/components/ui/badge";
import { Pencil, AlertTriangle, ArrowUpDown, MoreHorizontal } from "@/components/ui/phosphor-icons";
import { formatNumber } from "@/lib/formats";
import {
  deleteInventoryItem,
  type InventoryItem,
  type InventoryCategory,
  type InventoryItemStatus,
} from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { formatUnitLabel } from "@/lib/unit-options";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { InventoryItemActionsDialog } from "@/components/inventory/InventoryItemActionsDialog";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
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
  onUpdate: () => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

// The common status is neutral: the accent is not spent on every row.
const getStatusBadge = (status: InventoryItemStatus) => {
  const variants: Record<InventoryItemStatus, "secondary" | "outline"> = {
    active: "outline",
    inactive: "secondary",
    discontinued: "secondary",
  };

  const labels: Record<InventoryItemStatus, string> = {
    active: t("Active"),
    inactive: t("Inactive"),
    discontinued: t("Discontinued"),
  };

  return <Badge variant={variants[status]}>{labels[status]}</Badge>;
};

// Colour is the stock's status: red when there is none, amber when it is low.
const getStockBadge = (item: InventoryItem) => {
  if (item.currentStock <= 0) {
    return (
      <Badge variant="destructive" icon={AlertTriangle}>
        {t("Out of Stock")}
      </Badge>
    );
  }
  if (item.lowStock) {
    return <Badge variant="warning">{t("Low Stock")}</Badge>;
  }
  return <Badge variant="outline">{t("In Stock")}</Badge>;
};

const InventoryItemsTable = ({
  items,
  categories,
  onEdit,
  onAdjustStock,
  onCountStock,
  onTransferStock,
  onViewTracking,
  onUpdate,
  filterRequest,
}: InventoryItemsTableProps) => {
  const { toast } = useToast();
  const { formatAmount: formatCurrency, currencyCode } = useOrganizationCurrency();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    itemId: string | null;
    itemName: string | null;
  }>({ open: false, itemId: null, itemName: null });
  // The rarer actions of a row (count, transfer, register, delete) open here.
  const [actionsItem, setActionsItem] = useState<InventoryItem | null>(null);
  // The row being deleted steps back at once and stays so until the list is
  // read again without it; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    const itemId = deleteDialog.itemId;
    if (!itemId) return;

    setPendingRowIds(new Set([itemId]));
    try {
      await deleteInventoryItem(itemId, cascade);
      toast({
        title: t("Changes saved"),
        description: t("Item deleted successfully"),
        actions: [toastLinks.history()],
      });
      onUpdate();
    } catch (error) {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete item"),
        variant: "destructive",
      });
    } finally {
      setDeleteDialog({ open: false, itemId: null, itemName: null });
    }
  };

  const columns = useMemo<ColumnDef<InventoryItem>[]>(() => {
    const defs: ColumnDef<InventoryItem>[] = [
      {
        id: "sku",
        accessorKey: "sku",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("SKU")} />
        ),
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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Item")} />
        ),
        // One line per row: whether it is sold is the Sales filter, and the
        // barcode is a column one click away in Columns.
        cell: ({ row }) => (
          <DataTablePrimaryText className="max-w-[18rem]" title={row.original.description || undefined}>
            {row.original.name}
          </DataTablePrimaryText>
        ),
        // The toolbar's text filter replicates the previous multi-field
        // search: name, SKU, barcode and description.
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "").toLowerCase();
          if (!query) return true;
          const item = row.original;
          return (
            item.name.toLowerCase().includes(query) ||
            item.sku.toLowerCase().includes(query) ||
            (item.barcode?.toLowerCase().includes(query) ?? false) ||
            (item.description?.toLowerCase().includes(query) ?? false)
          );
        },
        meta: {
          label: t("Item"),
          variant: "text",
          placeholder: t("Search items (name, SKU, barcode)..."),
        },
        enableHiding: false,
      },
      {
        id: "barcode",
        accessorKey: "barcode",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Barcode")} />
        ),
        cell: ({ row }) =>
          row.original.barcode ? (
            <DataTableCodeText>{row.original.barcode}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        meta: { label: t("Barcode") },
      },
      {
        id: "categoryName",
        accessorKey: "categoryName",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Category")} />
        ),
        cell: ({ row }) =>
          row.original.categoryName || (
            <DataTablePlaceholder>-</DataTablePlaceholder>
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
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Stock")} />
          </div>
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="whitespace-nowrap text-right">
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
          label: t("Stock"),
          variant: "multiSelect",
          options: [
            { value: "in", label: t("In Stock") },
            { value: "low", label: t("Low Stock") },
            { value: "out", label: t("Out of Stock") },
          ],
        },
      },
      {
        id: "stockStatus",
        accessorFn: (item) =>
          item.currentStock <= 0 ? "out" : item.lowStock ? "low" : "in",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Stock Status")} />
        ),
        cell: ({ row }) => getStockBadge(row.original),
        enableSorting: false,
        meta: { label: t("Stock Status") },
      },
      {
        id: "costPrice",
        accessorKey: "costPrice",
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Cost Price")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>{formatCurrency(row.original.costPrice)}</DataTableAmountText>
          </div>
        ),
        meta: { label: t("Cost Price") },
      },
      {
        id: "sellingPrice",
        accessorFn: (item) => item.sellingPrice ?? 0,
        header: ({ column }) => (
          <div className="text-right">
            <DataTableColumnHeader column={column} label={t("Selling Price")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            {(row.original.sellingPrice ?? 0) > 0 ? (
              <DataTableAmountText>{formatCurrency(row.original.sellingPrice)}</DataTableAmountText>
            ) : (
              <DataTablePlaceholder>-</DataTablePlaceholder>
            )}
          </div>
        ),
        meta: { label: t("Selling Price") },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => getStatusBadge(row.original.status),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: [
            { value: "active", label: t("Active") },
            { value: "inactive", label: t("Inactive") },
            { value: "discontinued", label: t("Discontinued") },
          ],
        },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => {
        const item = row.original;
        return (
          // The two frequent actions, then the rest behind More actions.
          <DataTableRowActions>
            <DataTableIconActionButton
              onClick={() => onAdjustStock(item)}
              aria-label={t("Adjust Stock")}
            >
              <ArrowUpDown className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              onClick={() => onEdit(item)}
              aria-label={t("Edit item")}
            >
              <Pencil className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              onClick={() => setActionsItem(item)}
              aria-label={t("More actions")}
            >
              <MoreHorizontal className="h-4 w-4" />
            </DataTableIconActionButton>
          </DataTableRowActions>
        );
      },
      size: 112,
      enableSorting: false,
      enableHiding: false,
    });

    return defs;
  }, [
    categories,
    onEdit,
    onAdjustStock,
    currencyCode,
  ]);

  const table = useReactTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      // "All" preselected — pagination kicks in only when the user picks a size.
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // The "Sales" column exists only to host its filter; the barcode is in Columns.
      columnVisibility: { sellable: false, barcode: false },
      // Row actions stay visible during horizontal scroll.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  // The page owns the empty dataset (its zero state invites the first item);
  // this table owns search, filters and "no match".
  return (
    <>
      <DataTable table={table} wide filterRequest={filterRequest} summaryLabel={t("items")} pendingRowIds={pendingRowIds}>
        <DataTableToolbar table={table} />
      </DataTable>

      <InventoryItemActionsDialog
        item={actionsItem}
        onClose={() => setActionsItem(null)}
        onCountStock={onCountStock}
        onTransferStock={onTransferStock}
        onViewTracking={onViewTracking}
        onDelete={(item) => setDeleteDialog({ open: true, itemId: item.id, itemName: item.name })}
      />

      <DeleteConfirmDialog
        open={deleteDialog.open}
        entityType="inventory_item"
        entityId={deleteDialog.itemId ?? undefined}
        title={t("Delete Item")}
        description={t(
          "This item will be permanently deleted along with its stock history. This action cannot be undone."
        )}
        itemName={deleteDialog.itemName || ""}
        onConfirm={confirmDelete}
        onCancel={() =>
          setDeleteDialog({ open: false, itemId: null, itemName: null })
        }
      />
    </>
  );
};

export default InventoryItemsTable;
