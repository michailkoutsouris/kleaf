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
} from "@tanstack/react-table";

import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { Badge } from "@/components/ui/badge";
import {
  Pencil,
  Trash2,
  AlertTriangle,
  Plus,
  Warehouse,
  ClipboardList,
  ArrowsLeftRight,
  Barcode,
} from "@/components/ui/phosphor-icons";
import {
  deleteInventoryItem,
  type InventoryItem,
  type InventoryCategory,
  type InventoryItemStatus,
} from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { t, getLanguage } from "@/lib/i18n";
import { formatUnitLabel } from "@/lib/unit-options";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";

interface InventoryItemsTableProps {
  items: InventoryItem[];
  categories: InventoryCategory[];
  onEdit: (item: InventoryItem) => void;
  onAdjustStock: (item: InventoryItem) => void;
  onCountStock: (item: InventoryItem) => void;
  onTransferStock: (item: InventoryItem) => void;
  onViewTracking: (item: InventoryItem) => void;
  onUpdate: () => void;
  canManage?: boolean;
}

const getStatusBadge = (status: InventoryItemStatus) => {
  const variants: Record<
    InventoryItemStatus,
    { variant: "default" | "secondary" | "outline"; className?: string }
  > = {
    active: { variant: "default" },
    inactive: { variant: "secondary" },
    discontinued: { variant: "outline", className: "text-muted-foreground" },
  };

  const labels: Record<InventoryItemStatus, string> = {
    active: t("Active"),
    inactive: t("Inactive"),
    discontinued: t("Discontinued"),
  };

  return (
    <Badge variant={variants[status].variant} className={variants[status].className}>
      {labels[status]}
    </Badge>
  );
};

const getStockBadge = (item: InventoryItem) => {
  if (item.currentStock <= 0) {
    return (
      <Badge variant="destructive" icon={AlertTriangle}>
        {t("Out of Stock")}
      </Badge>
    );
  }
  if (item.lowStock) {
    return (
      <Badge variant="secondary" icon={AlertTriangle}>
        {t("Low Stock")}
      </Badge>
    );
  }
  return (
    <Badge variant="outline">
      {t("In Stock")}
    </Badge>
  );
};

const formatCurrency = (amount: number) => {
  return new Intl.NumberFormat(getLanguage() === "el" ? "el-GR" : "en-US", {
    style: "currency",
    currency: "EUR",
  }).format(amount);
};

const formatNumber = (num: number) => {
  return new Intl.NumberFormat(
    getLanguage() === "el" ? "el-GR" : "en-US"
  ).format(num);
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
  canManage = true,
}: InventoryItemsTableProps) => {
  const { toast } = useToast();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    itemId: string | null;
    itemName: string | null;
  }>({ open: false, itemId: null, itemName: null });
  const [isDeleting, setIsDeleting] = useState(false);

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    if (!deleteDialog.itemId) return;

    setIsDeleting(true);
    try {
      await deleteInventoryItem(deleteDialog.itemId, cascade);
      toast({
        title: t("Changes saved"),
        description: t("Item deleted successfully"),
      });
      onUpdate();
    } catch (error) {
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete item"),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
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
          <>
            <DataTableCodeText className="text-foreground">
              {row.original.sku}
            </DataTableCodeText>
            {row.original.barcode ? (
              <DataTableSecondaryText>
                {row.original.barcode}
              </DataTableSecondaryText>
            ) : null}
          </>
        ),
        meta: { label: t("SKU") },
      },
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Item")} />
        ),
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="max-w-[240px]">
              <DataTableTextStack>
                <DataTablePrimaryText>{item.name}</DataTablePrimaryText>
                {item.isSellable ? (
                  <DataTableSecondaryText>
                    {t("Sellable")} · {item.linkedCatalogItemId || item.linkedCatalogItemName}
                  </DataTableSecondaryText>
                ) : null}
                {item.description && (
                  <DataTableSecondaryText>
                    {item.description}
                  </DataTableSecondaryText>
                )}
              </DataTableTextStack>
            </div>
          );
        },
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
            <div className="text-right">
              <DataTableNumericText>
                {formatNumber(item.currentStock)} {formatUnitLabel(item.unit)}
              </DataTableNumericText>
              {(item.reservedStock ?? 0) > 0 ? (
                <DataTableSecondaryText>
                  ({formatNumber(item.reservedStock)} {t("reserved")})
                </DataTableSecondaryText>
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
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="text-right">
              <DataTableAmountText>
                {formatCurrency(item.costPrice)}
              </DataTableAmountText>
              {(item.sellingPrice ?? 0) > 0 ? (
                <DataTableSecondaryText>
                  {t("Sell")}: {formatCurrency(item.sellingPrice)}
                </DataTableSecondaryText>
              ) : null}
            </div>
          );
        },
        meta: { label: t("Cost Price") },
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

    if (canManage) {
      defs.push({
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const item = row.original;
          return (
            // Always-visible action buttons — never a dots menu.
            <div className="flex items-center justify-end gap-1">
              <DataTableIconActionButton
                tone="accent"
                onClick={() => onAdjustStock(item)}
                title={t("Adjust Stock")}
                aria-label={t("Adjust Stock")}
              >
                <Plus className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                onClick={() => onCountStock(item)}
                title={t("Count Stock")}
                aria-label={t("Count Stock")}
              >
                <ClipboardList className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                onClick={() => onTransferStock(item)}
                title={t("Transfer stock")}
                aria-label={t("Transfer stock")}
              >
                <ArrowsLeftRight className="h-4 w-4" />
              </DataTableIconActionButton>
              {item.trackingMode ? (
                <DataTableIconActionButton
                  onClick={() => onViewTracking(item)}
                  title={item.trackingMode === "lot" ? t("Lot register") : t("Serial register")}
                  aria-label={item.trackingMode === "lot" ? t("Lot register") : t("Serial register")}
                >
                  <Barcode className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton
                onClick={() => onEdit(item)}
                title={t("Edit item")}
                aria-label={t("Edit item")}
              >
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                tone="danger"
                onClick={() =>
                  setDeleteDialog({
                    open: true,
                    itemId: item.id,
                    itemName: item.name,
                  })
                }
                title={t("Delete item")}
                aria-label={t("Delete item")}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
      });
    }

    return defs;
  }, [
    categories,
    canManage,
    onEdit,
    onAdjustStock,
    onCountStock,
    onTransferStock,
    onViewTracking,
  ]);

  const table = useReactTable({
    data: items,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "name", desc: false }],
      // "All" preselected — pagination kicks in only when the user picks a size.
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // The "Sales" column exists only to host its filter.
      columnVisibility: { sellable: false },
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

  if (items.length === 0) {
    return (
      <DataTableZeroState
        icon={<Warehouse className="h-5 w-5" />}
        title={t("No inventory items yet")}
        description={t("Add your first inventory item to start tracking stock levels.")}
      />
    );
  }

  return (
    <>
      <DataTable table={table} summaryLabel={t("items")}>
        <DataTableToolbar table={table} />
      </DataTable>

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
        isLoading={isDeleting}
      />
    </>
  );
};

export default InventoryItemsTable;
