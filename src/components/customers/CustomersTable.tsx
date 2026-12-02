import { useEffect, useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnFiltersState,
  type ColumnDef,
} from "@tanstack/react-table";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  Pencil,
  ShoppingCart,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import PurchaseHistory from "@/components/customers/PurchaseHistory";
import { LocalAvatarImage } from "@/components/profile-avatar/LocalAvatarImage";
import {
  CustomerSegmentBadge,
  formatCustomerDate,
  getCustomerInitials,
  getCustomerTypeMeta,
} from "@/components/customers/customer-ui";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { markLocalFirstTiming } from "@/lib/local-first-timing";
import { deleteCustomer, type Customer } from "@/lib/storage";
import {
  formatPhoneDisplayValue,
  normalizePhoneSearchToken,
} from "@/shared/phone";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import {
  Dialog,
} from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import type { DataTableOption } from "@/components/ui/data-table/types";

interface CustomersTableProps {
  customers: Customer[];
  onEdit: (customer: Customer) => void;
  onUpdate: () => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const getCustomerDetailPath = (customerId: string) =>
  `/operations/customers/customer/${customerId}`;

const CustomersTable = ({
  customers,
  onEdit,
  onUpdate,
  filterRequest,
}: CustomersTableProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { formatAmount, currencyCode } = useOrganizationCurrency();
  const [searchQuery, setSearchQuery] = useState("");
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    customerId: string | null;
    customerName: string | null;
  }>({ open: false, customerId: null, customerName: null });
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);

  useEffect(() => {
    markLocalFirstTiming("CustomersTable render customers", {
      count: customers.length,
      firstCustomerId: customers[0]?.id ?? null,
    });
  }, [customers]);

  const segmentFilterOptions = useMemo<DataTableOption[]>(
    () => [
      { value: "new", label: t("New") },
      { value: "regular", label: t("Regular") },
      { value: "vip", label: t("VIP") },
      { value: "inactive", label: t("Inactive") },
    ],
    [],
  );
  const typeFilterOptions = useMemo<DataTableOption[]>(
    () => [
      { value: "individual", label: t("Individual") },
      { value: "business", label: t("Business") },
    ],
    [],
  );

  const filteredCustomers = useMemo(() => {
    const normalizedSearchPhone = normalizePhoneSearchToken(searchQuery);
    const normalizedSearch = searchQuery.toLowerCase();

    return customers.filter((customer) => {
      const matchesSearch =
        searchQuery === "" ||
        customer.full_name.toLowerCase().includes(normalizedSearch) ||
        customer.company_name?.toLowerCase().includes(normalizedSearch) ||
        customer.email?.toLowerCase().includes(normalizedSearch) ||
        customer.phone?.includes(searchQuery) ||
        (normalizedSearchPhone !== "" &&
          normalizePhoneSearchToken(customer.phone).includes(
            normalizedSearchPhone,
          )) ||
        customer.tax_id?.includes(searchQuery);

      // Segment/type live on the table's faceted column filters.
      return matchesSearch;
    });
  }, [customers, searchQuery]);

  // Rows open in name order until a header is clicked.
  const sortedCustomers = useMemo(
    () =>
      [...filteredCustomers].sort((a, b) => {
        const aName = a.full_name.toLowerCase();
        const bName = b.full_name.toLowerCase();
        return aName < bName ? -1 : aName > bName ? 1 : 0;
      }),
    [filteredCustomers],
  );

  const handleDelete = (customer: Customer) => {
    setDeleteDialog({
      open: true,
      customerId: customer.id,
      customerName: customer.full_name,
    });
  };

  // The row being deleted steps back at once (DataTable's pending rows) and
  // stays so until the list is read again without it; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());

  const confirmDelete = async ({ cascade }: { cascade: boolean }) => {
    const customerId = deleteDialog.customerId;
    if (!customerId) return;

    setPendingRowIds(new Set([customerId]));
    try {
      await deleteCustomer(customerId, cascade);
      toast({
        title: t("Changes saved"),
        description: t("Customer deleted successfully"),
        actions: [toastLinks.history()],
      });
      onUpdate();
    } catch {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete customer"),
        variant: "destructive",
      });
    } finally {
      setDeleteDialog({ open: false, customerId: null, customerName: null });
    }
  };

  const tableColumns = useMemo<ColumnDef<Customer>[]>(() => {
    const defs: ColumnDef<Customer>[] = [
      {
        id: "customer",
        accessorFn: (customer) => customer.full_name,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ row }) => {
          const customer = row.original;
          // A business is listed under its contact; its company name follows when it differs.
          const company =
            customer.company_name && customer.company_name !== customer.full_name ? customer.company_name : null;
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar className="h-6 w-6 rounded-sm border border-border bg-secondary text-secondary-foreground">
                <LocalAvatarImage
                  kind="customer"
                  id={customer.id}
                  src={customer.avatar_url}
                  alt={customer.full_name}
                  className="object-cover"
                />
                {/* A person shows their initials, a business the building glyph: the type at a glance. */}
                <AvatarFallback className="rounded-sm bg-secondary text-[0.625rem] font-semibold">
                  {customer.customer_type === "business" ? (
                    <Building2 className="h-3.5 w-3.5" />
                  ) : (
                    getCustomerInitials(customer)
                  )}
                </AvatarFallback>
              </Avatar>
              <span className="flex min-w-0 items-baseline gap-2">
                <DataTablePrimaryText data-row-primary>{customer.full_name}</DataTablePrimaryText>
                {company ? <DataTableSecondaryText>{company}</DataTableSecondaryText> : null}
              </span>
            </div>
          );
        },
        enableHiding: false,
        meta: { label: t("Customer") },
      },
      {
        id: "type",
        accessorFn: (customer) => customer.customer_type,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => {
          const typeMeta = getCustomerTypeMeta(row.original.customer_type);
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
              <typeMeta.icon className="h-3.5 w-3.5" />
              {typeMeta.label}
            </div>
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: typeFilterOptions,
        },
      },
      {
        id: "email",
        accessorFn: (customer) => customer.email ?? "",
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
        accessorFn: (customer) => customer.phone ?? "",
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
        id: "lastPurchase",
        accessorFn: (customer) => customer.last_purchase_date ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Last Purchase")} />
        ),
        cell: ({ row }) => (
          <DataTableDateText>
            {formatCustomerDate(row.original.last_purchase_date)}
          </DataTableDateText>
        ),
        meta: { label: t("Last Purchase") },
      },
      {
        id: "totalPurchases",
        accessorFn: (customer) => customer.total_purchases || 0,
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Total Purchases")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {formatAmount(row.original.total_purchases)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Total Purchases") },
      },
      {
        id: "segment",
        accessorFn: (customer) => customer.customer_segment,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Segment")} />
        ),
        cell: ({ row }) => (
          <CustomerSegmentBadge segment={row.original.customer_segment} />
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Segment"),
          variant: "multiSelect",
          options: segmentFilterOptions,
        },
      },
    ];

    defs.push({
      id: "actions",
      header: () => <span className="sr-only">{t("Actions")}</span>,
      cell: ({ row }) => {
        const customer = row.original;
        return (
          <DataTableRowActions onClick={(event) => event.stopPropagation()}>
            <DataTableIconActionButton
              onClick={() => setHistoryCustomer(customer)}
              aria-label={t("Purchase History")}
            >
              <ShoppingCart className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              onClick={() => onEdit(customer)}
              aria-label={t("Edit customer")}
            >
              <Pencil className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              tone="danger"
              onClick={() => handleDelete(customer)}
              aria-label={t("Delete customer")}
            >
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </DataTableRowActions>
        );
      },
      enableSorting: false,
      enableHiding: false,
      size: 112,
    });
    return defs;
  }, [onEdit, segmentFilterOptions, typeFilterOptions, currencyCode]);

  const customerTable = useReactTable({
    data: sortedCustomers,
    columns: tableColumns,
    getRowId: (row) => row.id,
    initialState: {
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
      // The avatar already tells a person from a business; the column is one click away in Columns.
      columnVisibility: { type: false },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (customers.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="customers" className="h-10 w-10" />}
        title={t("No customers yet")}
        description={t(
          "Add your first customer to start building purchase history and reporting.",
        )}
      />
    );
  }

  return (
    <>
      <DataTable
        table={customerTable}
        summaryLabel={t("customers")}
        pendingRowIds={pendingRowIds}
        filterRequest={filterRequest}
        onRowClick={(customer) => navigate(getCustomerDetailPath(customer.id))}
      >
        <DataTableToolbar
          table={customerTable}
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("Search customers (name, email, phone, tax ID)...")}
        />
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        title={t("Delete Customer")}
        description={t(
          "This customer and their history will be permanently deleted. This action cannot be undone.",
        )}
        onCancel={() =>
          setDeleteDialog({ open: false, customerId: null, customerName: null })
        }
        onConfirm={confirmDelete}
        itemName={deleteDialog.customerName || ""}
        entityType="customer"
        entityId={deleteDialog.customerId ?? undefined}
      />

      <Dialog
        open={historyCustomer !== null}
        onOpenChange={(open) => {
          if (!open) setHistoryCustomer(null);
        }}
      >
        <FormDialogShell
          contentClassName="max-w-3xl"
          title={t("Purchase History")}
          description={historyCustomer?.full_name}
        >
          {historyCustomer ? (
            <PurchaseHistory customerId={historyCustomer.id} />
          ) : null}
          <FormDialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setHistoryCustomer(null)}
            >
              <X className="h-4 w-4" />
              {t("Close")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </>
  );
};

export default CustomersTable;
