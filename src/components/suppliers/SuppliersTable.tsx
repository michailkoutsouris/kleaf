import { useMemo, useState } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { useNavigate } from "react-router-dom";
import { ClipboardTextIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { LocalAvatarImage } from "@/components/profile-avatar/LocalAvatarImage";
import { SupplierOrderHistoryDialog } from "@/components/suppliers/SupplierOrderHistoryDialog";
import {
  SupplierRating,
  getSupplierInitials,
  getSupplierLocation,
  SUPPLIER_TYPE,
} from "@/components/suppliers/supplier-ui";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t } from "@/lib/i18n";
import {
  deleteInventorySupplier,
  type InventorySupplier,
  type PurchaseOrder,
} from "@/lib/storage";
import {
  formatPhoneDisplayValue,
} from "@/shared/phone";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import type { DataTableOption } from "@/components/ui/data-table/types";
import { arrIncludesExact, matchesPhone, matchesSearch } from "@/components/ui/data-table/filters";
import {
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";

interface SuppliersTableProps {
  suppliers: InventorySupplier[];
  orders?: PurchaseOrder[];
  onEdit: (supplier: InventorySupplier) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const getSupplierDetailPath = (supplierId: string) =>
  `/operations/suppliers-orders/supplier/${supplierId}`;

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
    (supplier, { cascade }) => deleteInventorySupplier(supplier.id, cascade),
    { rowId: (supplier) => supplier.id, name: (supplier) => supplier.name, entityType: "inventory_supplier" },
  );
  const [historySupplier, setHistorySupplier] =
    useState<InventorySupplier | null>(null);

  const ratingFilterOptions = useMemo<DataTableOption[]>(
    () => [
      { value: "5", label: `5 ${t("Stars")}` },
      { value: "4", label: `4+ ${t("Stars")}` },
      { value: "3", label: `3+ ${t("Stars")}` },
      { value: "2", label: `2+ ${t("Stars")}` },
      { value: "1", label: `1+ ${t("Stars")}` },
      { value: "0", label: t("No Rating") },
    ],
    [],
  );

  const tableColumns = useMemo<ColumnDef<InventorySupplier>[]>(
    () => [
      {
        id: "supplier",
        accessorFn: (supplier) => supplier.name,
        cell: ({ row }) => {
          const supplier = row.original;
          const TypeIcon = SUPPLIER_TYPE.icon(supplier.supplierType) ?? SUPPLIER_TYPE.icon("other")!;
          // Its legal name follows when it differs from the name it is known by.
          const legalName =
            supplier.legalName && supplier.legalName !== supplier.name ? supplier.legalName : null;
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar className="kleaf-icon-tile h-6 w-6 rounded-sm">
                <LocalAvatarImage
                  kind="supplier"
                  id={supplier.id}
                  src={supplier.avatarUrl}
                  alt={supplier.name}
                  className="object-cover"
                />
                {/* The kind of supplier at a glance, until it has a photo. */}
                <AvatarFallback className="rounded-sm bg-transparent text-micro font-medium">
                  {supplier.avatarUrl ? (
                    getSupplierInitials(supplier)
                  ) : (
                    <TypeIcon className="h-3.5 w-3.5" />
                  )}
                </AvatarFallback>
              </Avatar>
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
        meta: { label: t("Supplier"), variant: "text", placeholder: t("Search suppliers (name, code, email, tax ID)...") },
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
        cell: ({ row }) => row.original.email || <DataTablePlaceholder />,
        meta: { label: t("Email"), truncate: true },
      },
      {
        id: "phone",
        accessorFn: (supplier) => supplier.phone ?? "",
        cell: ({ row }) =>
          row.original.phone ? (
            <span className="whitespace-nowrap">
              {formatPhoneDisplayValue(row.original.phone) || row.original.phone}
            </span>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Phone") },
      },
      {
        id: "openOrders",
        accessorFn: (supplier) => Number(supplier.openOrderCount ?? 0),
        cell: ({ row }) => (
          <DataTableNumericText>{Number(row.original.openOrderCount ?? 0)}</DataTableNumericText>
        ),
        meta: { label: t("Open Orders"), align: "right" },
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
            <DataTableIconActionButton onClick={() => setHistorySupplier(supplier)} aria-label={t("Orders")}>
              <ClipboardTextIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton onClick={() => onEdit(supplier)} aria-label={t("Edit supplier")}>
              <PencilIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton tone="danger" onClick={() => remove.ask(supplier)} aria-label={t("Delete supplier")}>
              <TrashIcon />
            </DataTableIconActionButton>
          </>
        ),
        { buttons: 3 },
      ),
    ],
    [onEdit, ratingFilterOptions, remove.ask],
  );

  const supplierTable = useDataTable({
    data: suppliers,
    columns: tableColumns,
    getRowId: (row) => row.id,
    initialState: {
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
        summaryLabel={t("suppliers")}
        pendingRowIds={remove.pendingRowIds}
        onRowClick={(supplier) => navigate(getSupplierDetailPath(supplier.id))}
      >
        <DataTableToolbar table={supplierTable} />
      </DataTable>

      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete Supplier")} />

      <SupplierOrderHistoryDialog
        open={Boolean(historySupplier)}
        onClose={() => setHistorySupplier(null)}
        orders={historyOrders}
        supplier={historySupplier}
      />
    </>
  );
};

export default SuppliersTable;
