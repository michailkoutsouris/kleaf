import { useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { deleteInventoryCategory, type InventoryCategory } from "./inventory-storage";
import { useRowDelete } from "@/hooks/use-row-delete";
import { formatNumber, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { PlusIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import CategoryDialog from "./CategoryDialog";
import { ZeroState } from "@/components/ui/state";
import { RECORD_WORDING } from "@/lib/record-wording";

interface CategoriesManagerProps {
  categories: InventoryCategory[];
}

const CategoriesManager = ({
  categories,
}: CategoriesManagerProps) => {
  const [categoryDialog, setCategoryDialog] = useState<{
    open: boolean;
    category?: InventoryCategory;
  }>({ open: false });
  const remove = useRowDelete<InventoryCategory>(
    categories,
    (category, options) => deleteInventoryCategory(category.id, options),
    { kind: "inventory_category", rowId: (category) => category.id, name: (category) => category.name },
  );
  const askDelete = remove.ask;

  const openCreate = () => setCategoryDialog({ open: true });
  const closeCategoryDialog = () => setCategoryDialog({ open: false });

  const columns = useDisplayMemo<ColumnDef<InventoryCategory>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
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
        cell: ({ row }) =>
          row.original.description ? (
            <DataTableSecondaryText>{row.original.description}</DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("Description"), truncate: true },
      },
      {
        id: "itemCount",
        accessorKey: "itemCount",
        cell: ({ row }) => (
          <DataTableNumericText>{formatNumber(row.original.itemCount ?? 0)}</DataTableNumericText>
        ),
        enableSorting: false,
        meta: { label: t("Items"), align: "right" },
      },
      rowActionsColumn<InventoryCategory>((category) => {
        const hasItems = category.itemCount !== undefined && category.itemCount > 0;
        return (
          <>
            <IconActionButton
              onClick={() => setCategoryDialog({ open: true, category })}
              aria-label={t(RECORD_WORDING.inventory_category.edit)}
            >
              <PencilIcon />
            </IconActionButton>
            <IconActionButton
              tone="danger"
              onClick={() => askDelete(category)}
              disabled={hasItems}
              // Its name is also its tooltip: a category in use says why it stays.
              aria-label={hasItems ? t("Cannot delete category with items") : t(RECORD_WORDING.inventory_category.delete)}
            >
              <TrashIcon />
            </IconActionButton>
          </>
        );
      }),
    ],
    [askDelete],
  );

  const table = useDataTable({
    data: categories,
    columns,
    getRowId: (row) => row.id,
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
              {t(RECORD_WORDING.inventory_category.add)}
            </Button>
          ) : null
        }
      />
      {categories.length === 0 ? (
        <ZeroState
          icon={<StaticModuleIcon module="inventory" />}
          title={t("No categories yet")}
          description={t(
            "Add categories to organize your inventory items and keep product lists easy to scan.",
          )}
          action={
            <Button onClick={openCreate}>
              <PlusIcon />
              {t(RECORD_WORDING.inventory_category.add)}
            </Button>
          }
        />
      ) : (
        <DataTable
          table={table}
          onRowClick={(category) => setCategoryDialog({ open: true, category })}
          pendingRowIds={remove.pendingRowIds}
        >
          <DataTableToolbar table={table} exportName="categories" />
        </DataTable>
      )}

      <CategoryDialog
        open={categoryDialog.open}
        category={categoryDialog.category}
        sortOrder={categories.length}
        onClose={closeCategoryDialog}
      />

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.inventory_category.delete)}
        detail={t("Items in this category won't be affected.")}
      />
    </>
  );
};

export default CategoriesManager;
