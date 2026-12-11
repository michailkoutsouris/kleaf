import { useEffect, useMemo, useState } from "react";
import type { ColumnFiltersState, ColumnDef } from "@tanstack/react-table";
import { useNavigate } from "react-router-dom";
import { PencilIcon, ShoppingCartIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import PurchaseHistoryDialog from "@/components/customers/PurchaseHistory";
import {
  CustomerSegmentBadge,
  formatCustomerDate,
  CUSTOMER_SEGMENT,
  CUSTOMER_TYPE,
} from "@/components/customers/customer-ui";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useRowDelete } from "@/hooks/use-row-delete";
import { t, useLanguage } from "@/lib/i18n";
import { deleteCustomer, type Customer } from "@/lib/storage";
import {
  formatPhoneDisplayValue,
} from "@/shared/phone";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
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
import { RecordAvatar } from "@/components/ui/record";
import { customerDisplayName, customerOtherName } from "@/shared/customer-name";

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
  const language = useLanguage();
  const navigate = useNavigate();
  const { formatAmount, currencyCode } = useOrganizationCurrency();
  const remove = useRowDelete<Customer>(
    customers,
    (customer, { cascade }) => deleteCustomer(customer.id, cascade),
    { rowId: (customer) => customer.id, name: customerDisplayName, entityType: "customer" },
  );
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);

  const tableColumns = useMemo<ColumnDef<Customer>[]>(() => {
    const defs: ColumnDef<Customer>[] = [
      {
        id: "customer",
        accessorFn: customerDisplayName,
        cell: ({ row }) => {
          const customer = row.original;
          // A business is listed under its company, a private customer under their name; the other name follows.
          const other = customerOtherName(customer);
          return (
            <div className="flex min-w-0 items-center gap-2.5">
              <RecordAvatar
                src={customer.avatarUrl}
                name={customerDisplayName(customer)}
                icon={customer.customerType === "business" ? CUSTOMER_TYPE.icon("business") : null}
              />
              <DataTableTextStack>
                <DataTablePrimaryText>{customerDisplayName(customer)}</DataTablePrimaryText>
                {other ? <DataTableSecondaryText>{other}</DataTableSecondaryText> : null}
              </DataTableTextStack>
            </div>
          );
        },
        // A phone number is found however it is spaced or prefixed.
        filterFn: (row, _columnId, value) => {
          const customer = row.original;
          return (
            matchesSearch(value, [customer.fullName, customer.companyName, customer.email, customer.phone, customer.taxId]) ||
            matchesPhone(value, customer.phone)
          );
        },
        enableHiding: false,
        meta: { label: t("Customer"), variant: "text", placeholder: t("Search customers (name, email, phone, tax ID)...") },
      },
      {
        id: "type",
        accessorFn: (customer) => customer.customerType,
        cell: ({ row }) => {
          const TypeIcon = CUSTOMER_TYPE.icon(row.original.customerType) ?? CUSTOMER_TYPE.icon("individual")!;
          return (
            <div className="flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
              <TypeIcon className="h-3.5 w-3.5" />
              {CUSTOMER_TYPE.label(row.original.customerType)}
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
        accessorFn: (customer) => customer.lastPurchaseDate ?? "",
        cell: ({ row }) => (
          <DataTableDateText>
            {formatCustomerDate(row.original.lastPurchaseDate)}
          </DataTableDateText>
        ),
        meta: { label: t("Last Purchase") },
      },
      {
        id: "totalPurchases",
        accessorFn: (customer) => customer.totalPurchases || 0,
        cell: ({ row }) => (
          <DataTableAmountText>{formatAmount(row.original.totalPurchases)}</DataTableAmountText>
        ),
        meta: { label: t("Total Purchases"), align: "right" },
      },
      {
        id: "segment",
        accessorFn: (customer) => customer.customerSegment,
        cell: ({ row }) => (
          <CustomerSegmentBadge segment={row.original.customerSegment} />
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
            <IconActionButton onClick={() => setHistoryCustomer(customer)} aria-label={t("Purchase History")}>
              <ShoppingCartIcon />
            </IconActionButton>
            <IconActionButton onClick={() => onEdit(customer)} aria-label={t("Edit customer")}>
              <PencilIcon />
            </IconActionButton>
            <IconActionButton tone="danger" onClick={() => remove.ask(customer)} aria-label={t("Delete customer")}>
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 3 },
      ),
    );
    return defs;
  }, [onEdit, currencyCode, remove.ask, language]);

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

      <PurchaseHistoryDialog customer={historyCustomer} onClose={() => setHistoryCustomer(null)} />
    </>
  );
};

export default CustomersTable;
