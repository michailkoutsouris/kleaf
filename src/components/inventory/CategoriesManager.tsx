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
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/state";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import "@/components/ui/data-table/types";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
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
import { t } from "@/lib/i18n";
import { Plus, Pencil, Trash2 } from "@/components/ui/phosphor-icons";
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
  const [isDeleting, setIsDeleting] = useState(false);

  const openCreate = () => setCategoryDialog({ open: true });
  const closeCategoryDialog = () => setCategoryDialog({ open: false });

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    if (!deleteDialog.categoryId) return;

    setIsDeleting(true);
    try {
      await deleteInventoryCategory(deleteDialog.categoryId, cascade);
      toast({
        title: t("Changes saved"),
        description: t("Category deleted successfully"),
      });
      onUpdate();
    } catch (error) {
      toast({
        title: t("Couldn't delete"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to delete category"),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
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
          <div className="max-w-[320px]">
            {row.original.description ? (
              <DataTableSecondaryText>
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
        cell: ({ row }) => row.original.itemCount ?? 0,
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
            // Always-visible action buttons — never a dots menu.
            <div className="flex items-center justify-end gap-1">
              <DataTableIconActionButton
                onClick={() => setCategoryDialog({ open: true, category })}
                title={t("Edit category")}
                aria-label={t("Edit category")}
              >
                <Pencil className="h-4 w-4" />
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
                title={
                  hasItems
                    ? t("Cannot delete category with items")
                    : t("Delete category")
                }
                aria-label={t("Delete category")}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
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

  if (categories.length === 0) {
    return (
      <>
        <Card>
          <CardContent className="py-10">
            <EmptyState
              icon={<StaticModuleIcon module="inventory" className="h-10 w-10" />}
              title={t("No categories yet")}
              description={t(
                "Add categories to organize your inventory items and keep product lists easy to scan.",
              )}
              action={
                <Button onClick={openCreate}>
                  <Plus className="h-4 w-4" />
                  {t("Add Category")}
                </Button>
              }
            />
          </CardContent>
        </Card>

        <CategoryDialog
          open={categoryDialog.open}
          category={categoryDialog.category}
          sortOrder={categories.length}
          onClose={closeCategoryDialog}
          onUpdate={() => onUpdate()}
        />
      </>
    );
  }

  return (
    <>
      {/* No search/filters here — DataTable without a toolbar; the add
          button keeps its spot above the table. */}
      <DataTable table={table} summaryLabel={t("Categories")}>
        <div className="flex items-center justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={openCreate}
          >
            <Plus className="h-4 w-4" />
            {t("Add Category")}
          </Button>
        </div>
      </DataTable>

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
        isLoading={isDeleting}
      />
    </>
  );
};

export default CategoriesManager;
