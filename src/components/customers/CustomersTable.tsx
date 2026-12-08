import { useEffect, useMemo, useState } from "react";
import type { ColumnFiltersState, ColumnDef } from "@tanstack/react-table";
import { useNavigate } from "react-router-dom";
import { BuildingsIcon, PencilIcon, ShoppingCartIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import PurchaseHistory from "@/components/customers/PurchaseHistory";
import { LocalAvatarImage } from "@/components/profile-avatar/LocalAvatarImage";
import {
  CustomerSegmentBadge,
  formatCustomerDate,
  getCustomerInitials,
  CUSTOMER_SEGMENT,
  CUSTOMER_TYPE,
} from "@/components/customers/customer-ui";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t } from "@/lib/i18n";
import { markLocalFirstTiming } from "@/lib/local-first-timing";
import { deleteCustomer, type Customer } from "@/lib/storage";
import {
  formatPhoneDisplayValue,
} from "@/shared/phone";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact, matchesPhone, matchesSearch } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";

interface CustomersTableProps {
  customers: Customer[];
  onEdit: (customer: Customer) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const getCustomerDetailPath = (customerId: string) =>
  `/operations/customers/customer/${customerId}`;

const CustomersTable = ({
  customers,
  onEdit,
  filterRequest,
}: CustomersTableProps) => {
  const navigate = useNavigate();
  const { formatAmount, currencyCode } = useOrganizationCurrency();
  const remove = useRowDelete<Customer>(
    customers,
    (customer, { cascade }) => deleteCustomer(customer.id, cascade),
    { rowId: (customer) => customer.id, name: (customer) => customer.full_name, entityType: "customer" },
  );
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);

  useEffect(() => {
    markLocalFirstTiming("CustomersTable render customers", {
      count: customers.length,
      firstCustomerId: customers[0]?.id ?? null,
    });
  }, [customers]);

  const tableColumns = useMemo<ColumnDef<Customer>[]>(() => {
    const defs: ColumnDef<Customer>[] = [
      {
        id: "customer",
        accessorFn: (customer) => customer.full_name,
        cell: ({ row }) => {
          const customer = row.original;
          // A business is listed under its contact; its company name follows when it differs.
          const company =
            customer.company_name && customer.company_name !== customer.full_name ? customer.company_name : null;
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar className="kleaf-icon-tile h-6 w-6 rounded-sm">
                <LocalAvatarImage
                  kind="customer"
                  id={customer.id}
                  src={customer.avatar_url}
                  alt={customer.full_name}
                  className="object-cover"
                />
                {/* A person shows their initials, a business the building glyph: the type at a glance. */}
                <AvatarFallback className="rounded-sm bg-transparent text-micro font-medium">
                  {customer.customer_type === "business" ? (
                    <BuildingsIcon className="h-3.5 w-3.5" />
                  ) : (
                    getCustomerInitials(customer)
                  )}
                </AvatarFallback>
              </Avatar>
              <DataTableTextStack>
                <DataTablePrimaryText>{customer.full_name}</DataTablePrimaryText>
                {company ? <DataTableSecondaryText>{company}</DataTableSecondaryText> : null}
              </DataTableTextStack>
            </div>
          );
        },
        // A phone number is found however it is spaced or prefixed.
        filterFn: (row, _columnId, value) => {
          const customer = row.original;
          return (
            matchesSearch(value, [customer.full_name, customer.company_name, customer.email, customer.phone, customer.tax_id]) ||
            matchesPhone(value, customer.phone)
          );
        },
        enableHiding: false,
        meta: { label: t("Customer"), variant: "text", placeholder: t("Search customers (name, email, phone, tax ID)...") },
      },
      {
        id: "type",
        accessorFn: (customer) => customer.customer_type,
        cell: ({ row }) => {
          const TypeIcon = CUSTOMER_TYPE.icon(row.original.customer_type) ?? CUSTOMER_TYPE.icon("individual")!;
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
              <TypeIcon className="h-3.5 w-3.5" />
              {CUSTOMER_TYPE.label(row.original.customer_type)}
            </div>
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: CUSTOMER_TYPE.options(),
        },
      },
      {
        id: "email",
        accessorFn: (customer) => customer.email ?? "",
        cell: ({ row }) => row.original.email || <DataTablePlaceholder />,
        meta: { label: t("Email"), truncate: true },
      },
      {
        id: "phone",
        accessorFn: (customer) => customer.phone ?? "",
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
        id: "lastPurchase",
        accessorFn: (customer) => customer.last_purchase_date ?? "",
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
        cell: ({ row }) => (
          <DataTableAmountText>{formatAmount(row.original.total_purchases)}</DataTableAmountText>
        ),
        meta: { label: t("Total Purchases"), align: "right" },
      },
      {
        id: "segment",
        accessorFn: (customer) => customer.customer_segment,
        cell: ({ row }) => (
          <CustomerSegmentBadge segment={row.original.customer_segment} />
        ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Segment"),
          variant: "multiSelect",
          options: CUSTOMER_SEGMENT.options(),
        },
      },
    ];

    defs.push(
      rowActionsColumn<Customer>(
        (customer) => (
          <>
            <DataTableIconActionButton onClick={() => setHistoryCustomer(customer)} aria-label={t("Purchase History")}>
              <ShoppingCartIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton onClick={() => onEdit(customer)} aria-label={t("Edit customer")}>
              <PencilIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton tone="danger" onClick={() => remove.ask(customer)} aria-label={t("Delete customer")}>
              <TrashIcon />
            </DataTableIconActionButton>
          </>
        ),
        { buttons: 3 },
      ),
    );
    return defs;
  }, [onEdit, currencyCode, remove.ask]);

  const customerTable = useDataTable({
    data: customers,
    columns: tableColumns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "customer", desc: false }],
      // The avatar already tells a person from a business; the column is one click away in Columns.
      columnVisibility: { type: false },
    },
  });

  return (
    <>
      <DataTable
        table={customerTable}
        summaryLabel={t("customers")}
        pendingRowIds={remove.pendingRowIds}
        filterRequest={filterRequest}
        onRowClick={(customer) => navigate(getCustomerDetailPath(customer.id))}
      >
        <DataTableToolbar table={customerTable} />
      </DataTable>

      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete Customer")} />

      <FormDialogShell
        open={historyCustomer !== null}
        onClose={() => setHistoryCustomer(null)}
        size="3xl"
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
            <XIcon />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </>
  );
};

export default CustomersTable;
