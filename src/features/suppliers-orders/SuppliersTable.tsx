import { useMemo, useState } from "react";
import { recordPath } from "@/lib/modules";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { useNavigate } from "react-router-dom";
import { ClipboardTextIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import PurchaseOrdersTable from "./PurchaseOrdersTable";
import { purchaseFacts } from "./purchase-order-ui";
import { HistoryDialog } from "@/components/ui/history-dialog";
import {
  SupplierRating,
  getSupplierLocation,
  SUPPLIER_TYPE,
} from "./supplier-ui";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t } from "@/lib/i18n";
import { useDisplayMemo } from "@/lib/formats";
import { deleteInventorySupplier, type InventorySupplier } from "./suppliers-storage";
import type { PurchaseOrder } from "./purchase-orders-storage";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import type { DataTableOption } from "@/components/ui/data-table/types";
import { arrIncludesExact, matchesPhone, matchesSearch } from "@/components/ui/data-table/filters";
import { DataTableContactLink, DataTableNumericText, DataTablePlaceholder, DataTablePrimaryText, DataTableSecondaryText, DataTableTextStack } from "@/components/ui/data-table-content";
import { RecordAvatar } from "@/components/ui/record";

interface SuppliersTableProps {
  suppliers: InventorySupplier[];
  orders?: PurchaseOrder[];
  onEdit: (supplier: InventorySupplier) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

// The list recipe (DESIGN.md): one table of single-line rows that open the
// supplier's page, three row actions, and every state drawn by the table. The
// page owns the zero state (no suppliers at all) and the Add Supplier action.
const SuppliersTable = ({
  suppliers,
  orders = [],
  onEdit,
  filterRequest,
}: SuppliersTableProps) => {
  const navigate = useNavigate();
  const remove = useRowDelete<InventorySupplier>(
    suppliers,
    (supplier, options) => deleteInventorySupplier(supplier.id, options),
    { rowId: (supplier) => supplier.id, name: (supplier) => supplier.name },
  );
  const askDelete = remove.ask;
  const [historySupplier, setHistorySupplier] =
    useState<InventorySupplier | null>(null);

  const ratingFilterOptions = useDisplayMemo<DataTableOption[]>(
    () => [
      { value: "5", label: t("{{rating}} stars", { rating: 5 }) },
      { value: "4", label: t("{{rating}}+ stars", { rating: 4 }) },
      { value: "3", label: t("{{rating}}+ stars", { rating: 3 }) },
      { value: "2", label: t("{{rating}}+ stars", { rating: 2 }) },
      { value: "1", label: t("{{rating}}+ stars", { rating: 1 }) },
      { value: "0", label: t("No Rating") },
    ],
    [],
  );

  const tableColumns = useDisplayMemo<ColumnDef<InventorySupplier>[]>(
    () => [
      {
        id: "supplier",
        accessorFn: (supplier) => supplier.name,
        sortingFn: (a, b) => a.original.name.localeCompare(b.original.name),
        cell: ({ row }) => {
          const supplier = row.original;
          const TypeIcon = SUPPLIER_TYPE.icon(supplier.supplierType) ?? SUPPLIER_TYPE.icon("other")!;
          // Its legal name follows when it differs from the name it is known by.
          const legalName =
            supplier.legalName && supplier.legalName !== supplier.name ? supplier.legalName : null;
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <RecordAvatar src={supplier.avatarUrl} name={supplier.name} icon={TypeIcon} />
              <DataTableTextStack>
                <DataTablePrimaryText>{supplier.name}</DataTablePrimaryText>
                {legalName ? <DataTableSecondaryText>{legalName}</DataTableSecondaryText> : null}
              </DataTableTextStack>
            </div>
          );
        },
        // Name, code, legal name, email, tax ID, and a phone in any spelling.
        filterFn: (row, _columnId, value) => {
          const supplier = row.original;
          return (
            matchesSearch(value, [supplier.name, supplier.id, supplier.legalName, supplier.email, supplier.taxId, supplier.phone]) ||
            matchesPhone(value, supplier.phone)
          );
        },
        enableHiding: false,
        meta: { label: t("Supplier"), variant: "text", placeholder: t("Search suppliers (name, code, email, phone, tax ID)…") },
      },
      {
        id: "type",
        accessorFn: (supplier) => supplier.supplierType,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-muted-foreground">
            {SUPPLIER_TYPE.label(row.original.supplierType)}
          </span>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: SUPPLIER_TYPE.options(),
        },
      },
      {
        id: "location",
        accessorFn: (supplier) => getSupplierLocation(supplier) ?? "",
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder />,
        meta: { label: t("Location"), truncate: true },
      },
      {
        id: "email",
        accessorFn: (supplier) => supplier.email ?? "",
        cell: ({ row }) => <DataTableContactLink kind="email" value={row.original.email} />,
        meta: { label: t("Email"), truncate: true },
      },
      {
        id: "phone",
        accessorFn: (supplier) => supplier.phone ?? "",
        cell: ({ row }) => <DataTableContactLink kind="phone" value={row.original.phone} />,
        meta: { label: t("Phone") },
      },
      {
        id: "openOrders",
        accessorFn: (supplier) => Number(supplier.openOrderCount ?? 0),
        cell: ({ row }) => (
          <DataTableNumericText>{Number(row.original.openOrderCount ?? 0)}</DataTableNumericText>
        ),
        meta: { label: t("Open orders"), align: "right" },
      },
      {
        id: "rating",
        accessorFn: (supplier) => Number(supplier.rating ?? 0),
        cell: ({ row }) => <SupplierRating rating={row.original.rating} />,
        filterFn: (row, columnId, value) => {
          const selected = (value ?? []) as string[];
          if (selected.length === 0) return true;
          const rating = row.getValue<number>(columnId);
          return selected.some((selectedRating) =>
            selectedRating === "0"
              ? rating === 0
              : rating >= Number(selectedRating),
          );
        },
        meta: {
          label: t("Rating"),
          variant: "multiSelect",
          options: ratingFilterOptions,
        },
      },
      rowActionsColumn<InventorySupplier>(
        (supplier) => (
          <>
            <IconActionButton onClick={() => setHistorySupplier(supplier)} aria-label={t("Orders")}>
              <ClipboardTextIcon />
            </IconActionButton>
            <IconActionButton onClick={() => onEdit(supplier)} aria-label={t("Edit supplier")}>
              <PencilIcon />
            </IconActionButton>
            <IconActionButton tone="danger" onClick={() => askDelete(supplier)} aria-label={t("Delete supplier")}>
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 3 },
      ),
    ],
    [onEdit, ratingFilterOptions, askDelete],
  );

  const supplierTable = useDataTable({
    data: suppliers,
    columns: tableColumns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "supplier", desc: false }],
      // The avatar's glyph already tells the kind of supplier; the column is one click away in Columns.
      columnVisibility: { type: false },
    },
  });

  const historyOrders = useMemo(() => {
    if (!historySupplier) {
      return [];
    }

    return orders.filter(
      (order) => String(order.supplierId) === String(historySupplier.id),
    );
  }, [historySupplier, orders]);

  return (
    <>
      <DataTable
        table={supplierTable} filterRequest={filterRequest}
        pendingRowIds={remove.pendingRowIds}
        onRowClick={(supplier) => navigate(recordPath("suppliers-orders", supplier.id))}
      >
        <DataTableToolbar table={supplierTable} exportName="suppliers" />
      </DataTable>

      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete supplier")} />

      <HistoryDialog
        open={Boolean(historySupplier)}
        onClose={() => setHistorySupplier(null)}
        title={t("Purchase orders")}
        description={historySupplier?.name}
        facts={historyOrders.length > 0 ? purchaseFacts(historyOrders, historySupplier?.currency ?? null) : undefined}
      >
        <PurchaseOrdersTable related orders={historyOrders} suppliers={suppliers} emptyLabel={t("No purchase orders yet")} />
      </HistoryDialog>
    </>
  );
};

export default SuppliersTable;
