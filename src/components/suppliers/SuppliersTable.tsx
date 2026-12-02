import { useEffect, useMemo, useState } from "react";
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
import { useNavigate } from "react-router-dom";
import { ClipboardList, Pencil, Trash2 } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { LocalAvatarImage } from "@/components/profile-avatar/LocalAvatarImage";
import { SupplierOrderHistoryDialog } from "@/components/suppliers/SupplierOrderHistoryDialog";
import {
  SupplierRating,
  getSupplierInitials,
  getSupplierLocation,
  getSupplierTypeMeta,
} from "@/components/suppliers/supplier-ui";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { useDeferredSearch } from "@/hooks/useDeferredSearch";
import { t } from "@/lib/i18n";
import {
  markInteractionEndSoon,
  markInteractionStart,
  measureAsync,
} from "@/lib/performanceMarks";
import {
  deleteInventorySupplier,
  type InventorySupplier,
  type PurchaseOrder,
} from "@/lib/storage";
import {
  formatPhoneDisplayValue,
  normalizePhoneSearchToken,
} from "@/shared/phone";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import type { DataTableOption } from "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";

interface SuppliersTableProps {
  suppliers: InventorySupplier[];
  orders?: PurchaseOrder[];
  onEdit: (supplier: InventorySupplier) => void;
  onUpdate: () => void;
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
  onUpdate,
  filterRequest,
}: SuppliersTableProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const supplierSearch = useDeferredSearch();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    supplierId: string | null;
    supplierName: string | null;
  }>({ open: false, supplierId: null, supplierName: null });
  // The row being deleted steps back at once (DataTable's pending rows) and
  // stays so until the list is read again without it; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setPendingRowIds(new Set()), [suppliers]);
  const [historySupplier, setHistorySupplier] =
    useState<InventorySupplier | null>(null);

  const typeFilterOptions = useMemo<DataTableOption[]>(
    () => [
      { value: "manufacturer", label: t("Manufacturer") },
      { value: "distributor", label: t("Distributor") },
      { value: "wholesaler", label: t("Wholesaler") },
      { value: "retailer", label: t("Retailer") },
      { value: "service_provider", label: t("Service Provider") },
      { value: "other", label: t("Other") },
    ],
    [],
  );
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

  // The search reads more than one column (name, code, legal name, email, tax
  // ID, and a phone in any spelling), so it filters the rows before the table.
  const filteredSuppliers = useMemo(() => {
    const normalizedSearchPhone = normalizePhoneSearchToken(
      supplierSearch.deferredValue,
    );
    const query = supplierSearch.normalizedValue;
    if (query === "") return suppliers;

    return suppliers.filter(
      (supplier) =>
        supplier.name.toLowerCase().includes(query) ||
        supplier.id.toLowerCase().includes(query) ||
        supplier.legalName?.toLowerCase().includes(query) ||
        supplier.email?.toLowerCase().includes(query) ||
        supplier.taxId?.toLowerCase().includes(query) ||
        supplier.phone?.includes(supplierSearch.deferredValue) ||
        (normalizedSearchPhone !== "" &&
          normalizePhoneSearchToken(supplier.phone).includes(
            normalizedSearchPhone,
          )),
    );
  }, [supplierSearch.deferredValue, supplierSearch.normalizedValue, suppliers]);

  const handleSearchChange = (value: string) => {
    markInteractionStart("suppliers.search");
    supplierSearch.setValue(value);
    markInteractionEndSoon("suppliers.search");
  };

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    const supplierId = deleteDialog.supplierId;
    if (!supplierId) return;

    setPendingRowIds(new Set([supplierId]));
    setDeleteDialog({ open: false, supplierId: null, supplierName: null });
    try {
      await measureAsync("suppliers.delete", () =>
        deleteInventorySupplier(supplierId, cascade),
      );
      toast({
        title: t("Changes saved"),
        description: t("Supplier deleted successfully"),
        actions: [toastLinks.history()],
      });
      onUpdate();
    } catch {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete supplier"),
        variant: "destructive",
      });
    }
  };

  const tableColumns = useMemo<ColumnDef<InventorySupplier>[]>(
    () => [
      {
        id: "supplier",
        accessorFn: (supplier) => supplier.name,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Supplier")} />
        ),
        cell: ({ row }) => {
          const supplier = row.original;
          const typeMeta = getSupplierTypeMeta(supplier.supplierType);
          // Its legal name follows when it differs from the name it is known by.
          const legalName =
            supplier.legalName && supplier.legalName !== supplier.name ? supplier.legalName : null;
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar className="h-6 w-6 rounded-sm border border-border bg-secondary text-secondary-foreground">
                <LocalAvatarImage
                  kind="supplier"
                  id={supplier.id}
                  src={supplier.avatarUrl}
                  alt={supplier.name}
                  className="object-cover"
                />
                {/* The kind of supplier at a glance, until it has a photo. */}
                <AvatarFallback className="rounded-sm bg-secondary text-[0.625rem] font-semibold">
                  {supplier.avatarUrl ? (
                    getSupplierInitials(supplier)
                  ) : (
                    <typeMeta.icon className="h-3.5 w-3.5" />
                  )}
                </AvatarFallback>
              </Avatar>
              <span className="flex min-w-0 items-baseline gap-2">
                <DataTablePrimaryText data-row-primary>{supplier.name}</DataTablePrimaryText>
                {legalName ? <DataTableSecondaryText>{legalName}</DataTableSecondaryText> : null}
              </span>
            </div>
          );
        },
        enableHiding: false,
        meta: { label: t("Supplier") },
      },
      {
        id: "type",
        accessorFn: (supplier) => supplier.supplierType,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-muted-foreground">
            {getSupplierTypeMeta(row.original.supplierType).label}
          </span>
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: typeFilterOptions,
        },
      },
      {
        id: "location",
        accessorFn: (supplier) => getSupplierLocation(supplier) ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Location")} />
        ),
        cell: ({ row }) => {
          const location = getSupplierLocation(row.original);
          return location ? (
            <span className="block max-w-[14rem] truncate">{location}</span>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          );
        },
        meta: { label: t("Location") },
      },
      {
        id: "email",
        accessorFn: (supplier) => supplier.email ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Email")} />
        ),
        cell: ({ row }) =>
          row.original.email ? (
            <span className="block max-w-[16rem] truncate">{row.original.email}</span>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        meta: { label: t("Email") },
      },
      {
        id: "phone",
        accessorFn: (supplier) => supplier.phone ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Phone")} />
        ),
        cell: ({ row }) =>
          row.original.phone ? (
            <span className="whitespace-nowrap">
              {formatPhoneDisplayValue(row.original.phone) || row.original.phone}
            </span>
          ) : (
            <DataTablePlaceholder>-</DataTablePlaceholder>
          ),
        meta: { label: t("Phone") },
      },
      {
        id: "openOrders",
        accessorFn: (supplier) => Number(supplier.openOrderCount ?? 0),
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Open Orders")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableNumericText>
              {Number(row.original.openOrderCount ?? 0)}
            </DataTableNumericText>
          </div>
        ),
        meta: { label: t("Open Orders") },
      },
      {
        id: "rating",
        accessorFn: (supplier) => Number(supplier.rating ?? 0),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Rating")} />
        ),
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
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const supplier = row.original;
          return (
            <DataTableRowActions onClick={(event) => event.stopPropagation()}>
              <DataTableIconActionButton
                onClick={() => setHistorySupplier(supplier)}
                aria-label={t("Orders")}
              >
                <ClipboardList className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                onClick={() => onEdit(supplier)}
                aria-label={t("Edit supplier")}
              >
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                tone="danger"
                onClick={() =>
                  setDeleteDialog({ open: true, supplierId: supplier.id, supplierName: supplier.name })
                }
                aria-label={t("Delete supplier")}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </DataTableRowActions>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 112,
      },
    ],
    [onEdit, ratingFilterOptions, typeFilterOptions],
  );

  const supplierTable = useReactTable({
    data: filteredSuppliers,
    columns: tableColumns,
    getRowId: (row) => row.id,
    initialState: {
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
      // The avatar's glyph already tells the kind of supplier; the column is one click away in Columns.
      columnVisibility: { type: false },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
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
        pendingRowIds={pendingRowIds}
        onRowClick={(supplier) => navigate(getSupplierDetailPath(supplier.id))}
      >
        <DataTableToolbar
          table={supplierTable}
          searchValue={supplierSearch.value}
          onSearchChange={handleSearchChange}
          searchPlaceholder={t("Search suppliers (name, code, email, tax ID)...")}
        />
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        entityType="inventory_supplier"
        entityId={deleteDialog.supplierId ?? undefined}
        title={t("Delete Supplier")}
        description={t(
          "This supplier will be permanently deleted. This action cannot be undone.",
        )}
        itemName={deleteDialog.supplierName || ""}
        onConfirm={confirmDelete}
        onCancel={() =>
          setDeleteDialog({ open: false, supplierId: null, supplierName: null })
        }
      />

      <SupplierOrderHistoryDialog
        open={Boolean(historySupplier)}
        onOpenChange={(open) => {
          if (!open) {
            setHistorySupplier(null);
          }
        }}
        orders={historyOrders}
        supplier={historySupplier}
      />
    </>
  );
};

export default SuppliersTable;
