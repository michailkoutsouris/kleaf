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

import { Button } from "@/components/ui/button";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { SectionHeader } from "@/components/ui/section-header";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import "@/components/ui/data-table/types";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import {
  deleteInventoryCategory,
  type InventoryCategory,
} from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { PlusIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import CategoryDialog from "@/components/inventory/CategoryDialog";

interface CategoriesManagerProps {
  categories: InventoryCategory[];
  onUpdate: () => void;
}

const CategoriesManager = ({
  categories,
  onUpdate,
}: CategoriesManagerProps) => {
  const { toast } = useToast();
  const [categoryDialog, setCategoryDialog] = useState<{
    open: boolean;
    category?: InventoryCategory;
  }>({ open: false });
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    categoryId: string | null;
    categoryName: string | null;
  }>({ open: false, categoryId: null, categoryName: null });
  // The row being deleted steps back at once; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());

  const openCreate = () => setCategoryDialog({ open: true });
  const closeCategoryDialog = () => setCategoryDialog({ open: false });

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    const categoryId = deleteDialog.categoryId;
    if (!categoryId) return;

    setPendingRowIds(new Set([categoryId]));
    try {
      await deleteInventoryCategory(categoryId, cascade);
      toast({
        title: t("Changes saved"),
        description: t("Category deleted successfully"),
        actions: [toastLinks.history()],
      });
      onUpdate();
    } catch (error) {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to delete category"),
        variant: "destructive",
      });
    } finally {
      setDeleteDialog({ open: false, categoryId: null, categoryName: null });
    }
  };

  const columns = useMemo<ColumnDef<InventoryCategory>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Category name")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText>{row.original.name}</DataTablePrimaryText>
        ),
        enableSorting: false,
        enableHiding: false,
        meta: { label: t("Category name") },
      },
      {
        id: "description",
        accessorKey: "description",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Description")} />
        ),
        cell: ({ row }) => (
          <div className="max-w-[28rem]">
            {row.original.description ? (
              <DataTableSecondaryText title={row.original.description}>
                {row.original.description}
              </DataTableSecondaryText>
            ) : (
              <DataTablePlaceholder>-</DataTablePlaceholder>
            )}
          </div>
        ),
        enableSorting: false,
        meta: { label: t("Description") },
      },
      {
        id: "itemCount",
        accessorKey: "itemCount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Items")} />
        ),
        cell: ({ row }) => (
          <DataTableNumericText>{formatNumber(row.original.itemCount ?? 0)}</DataTableNumericText>
        ),
        enableSorting: false,
        meta: { label: t("Items") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const category = row.original;
          const hasItems =
            category.itemCount !== undefined && category.itemCount > 0;
          return (
            <DataTableRowActions>
              <DataTableIconActionButton
                onClick={() => setCategoryDialog({ open: true, category })}
                aria-label={t("Edit category")}
              >
                <PencilIcon className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                tone="danger"
                onClick={() =>
                  setDeleteDialog({
                    open: true,
                    categoryId: category.id,
                    categoryName: category.name,
                  })
                }
                disabled={hasItems}
                // Its name is also its tooltip: a category in use says why it stays.
                aria-label={
                  hasItems
                    ? t("Cannot delete category with items")
                    : t("Delete category")
                }
              >
                <TrashIcon className="h-4 w-4" />
              </DataTableIconActionButton>
            </DataTableRowActions>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 88,
      },
    ],
    [],
  );

  const table = useReactTable({
    data: categories,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [],
      // "All" preselected — pagination kicks in only when the user picks a size.
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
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

  // The tab's one header: its label, and the action that adds to this list.
  return (
    <>
      <SectionHeader
        className="pt-1"
        actions={
          categories.length > 0 ? (
            <Button variant="outline" onClick={openCreate}>
              <PlusIcon />
              {t("Add Category")}
            </Button>
          ) : null
        }
      />
      {categories.length === 0 ? (
        <DataTableZeroState
          icon={<StaticModuleIcon module="inventory" />}
          title={t("No categories yet")}
          description={t(
            "Add categories to organize your inventory items and keep product lists easy to scan.",
          )}
          action={
            <Button onClick={openCreate}>
              <PlusIcon />
              {t("Add Category")}
            </Button>
          }
        />
      ) : (
        <DataTable
          table={table}
          onRowClick={(category) => setCategoryDialog({ open: true, category })}
          summaryLabel={t("Categories")}
          pendingRowIds={pendingRowIds}
        />
      )}

      <CategoryDialog
        open={categoryDialog.open}
        category={categoryDialog.category}
        sortOrder={categories.length}
        onClose={closeCategoryDialog}
        onUpdate={() => onUpdate()}
      />

      <DeleteConfirmDialog
        open={deleteDialog.open}
        entityType="inventory_category"
        entityId={deleteDialog.categoryId ?? undefined}
        title={t("Delete Category")}
        description={t(
          "This category will be permanently deleted. Items in this category won't be affected.",
        )}
        itemName={deleteDialog.categoryName || ""}
        onConfirm={confirmDelete}
        onCancel={() =>
          setDeleteDialog({ open: false, categoryId: null, categoryName: null })
        }
      />
    </>
  );
};

export default CategoriesManager;
