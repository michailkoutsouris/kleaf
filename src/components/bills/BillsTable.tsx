import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { PencilIcon, WalletIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import { BillDetailDialog } from "@/components/bills/BillDetailDialog";
import { BILL_STATUS, BillStatusBadge, PaymentMenu } from "@/components/bills/ExpensePayment";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableDateText,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useRowDelete } from "@/hooks/use-row-delete";
import { formatDate, formatLocale } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { deleteBill, type Bill, type Supplier } from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

interface BillsTableProps {
  bills: Bill[];
  suppliers: Supplier[];
  isLoading?: boolean;
  /** The ledger could not be loaded: the reason, shown in the table with Try again. */
  error?: ReactNode;
  onRetry?: () => void;
  onEdit: (bill: Bill) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const parseDateString = (dateStr: string): string | null => {
  if (!dateStr?.trim()) return null;
  const match = dateStr.match(/(\d{4})-(\d{2})-(\d{2})/);
  return match ? match[0] : null;
};

// The list recipe (DESIGN.md): single-line rows that open the bill, three row
// actions at most, and every state drawn by the table. The page owns the
// zero state (no bills at all) and the Add Bill action.
const BillsTable = ({ bills, suppliers, isLoading = false, error, onRetry, onEdit, filterRequest }: BillsTableProps) => {
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const remove = useRowDelete<Bill>(
    bills,
    (bill) => deleteBill(bill.id),
    { rowId: (bill) => String(bill.id), name: (bill) => bill.name ?? String(bill.id) },
  );
  const [detailBillId, setDetailBillId] = useState<string | number | null>(
    null,
  );

  // The detail dialog reads the freshest row by id, so it re-evaluates in place
  // after a payment change (no stale snapshot).
  const detailBill = useMemo(
    () =>
      detailBillId != null
        ? bills.find((b) => String(b.id) === String(detailBillId)) ?? null
        : null,
    [detailBillId, bills],
  );

  const locale = formatLocale(); // memo key: formats changed

  const moneyFormatter = useMemo(
    () => ({
      format: (amount: number) =>
        formatMoney(amount, organizationCurrency),
    }),
    [locale, organizationCurrency]
  );

  const getSupplierName = useCallback(
    (supplierId: string | number) => {
      const match = suppliers.find((supplier) => String(supplier.id) === String(supplierId));
      return match?.name || t("Unknown");
    },
    [suppliers]
  );

  const formatDateLabel = useCallback(
    (rawDate: string) => {
      const parsedDate = parseDateString(rawDate);
      if (!parsedDate) return "-";
      return formatDate(new Date(`${parsedDate}T00:00:00`), {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    },
    [locale]
  );

  const columns = useMemo<ColumnDef<Bill>[]>(
    () => [
      {
        id: "name",
        accessorFn: (bill) => bill.name ?? String(bill.id),
        cell: ({ row }) => {
          const bill = row.original;
          const code = String(bill.id);
          const title = bill.hasItemLines ? t("From orders") : bill.name && bill.name !== code ? bill.name : null;
          // One line: the bill's title, then its code; a bill with no title is listed by its code.
          return (
            <DataTableTextStack>
              <DataTablePrimaryText className={title ? undefined : "font-mono"}>{title ?? code}</DataTablePrimaryText>
              {title ? <DataTableSecondaryText className="font-mono">{code}</DataTableSecondaryText> : null}
            </DataTableTextStack>
          );
        },
        meta: {
          label: t("Name"),
          variant: "text",
          placeholder: t("Search bills (date, supplier, amount, status, etc.)"),
          search: (bill) => [
            bill.name ?? String(bill.id),
            getSupplierName(bill.supplierId),
            bill.status,
            BILL_STATUS.label(bill.status),
            formatDateLabel(bill.date),
          ],
          searchAmounts: (bill) => [bill.amount, bill.paidAmount, Math.max(0, bill.amount - bill.paidAmount)],
        },
        enableHiding: false,
      },
      {
        id: "date",
        accessorFn: (bill) =>
          new Date(parseDateString(bill.date) || "1970-01-01").getTime(),
        cell: ({ row }) => (
          <DataTableDateText>{formatDateLabel(row.original.date)}</DataTableDateText>
        ),
        meta: { label: t("Date") },
      },
      {
        id: "supplier",
        accessorFn: (bill) => String(bill.supplierId),
        cell: ({ row }) => getSupplierName(row.original.supplierId),
        sortingFn: (a, b) =>
          getSupplierName(a.original.supplierId).localeCompare(
            getSupplierName(b.original.supplierId),
          ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Supplier"),
          truncate: true,
          tooltip: (bill) => getSupplierName(bill.supplierId),
          variant: "multiSelect",
          options: suppliers.map((supplier) => ({
            value: String(supplier.id),
            label: supplier.name,
          })),
        },
      },
      {
        id: "amount",
        accessorKey: "amount",
        cell: ({ row }) => (
          <DataTableAmountText>{moneyFormatter.format(row.original.amount)}</DataTableAmountText>
        ),
        meta: { label: t("Amount"), align: "right" },
      },
      {
        id: "paidAmount",
        accessorKey: "paidAmount",
        cell: ({ row }) => (
          <DataTableAmountText>{moneyFormatter.format(row.original.paidAmount)}</DataTableAmountText>
        ),
        meta: { label: t("Paid"), align: "right" },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => <BillStatusBadge status={row.original.status} />,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Payment status"),
          variant: "multiSelect",
          options: BILL_STATUS.options(),
        },
      },
      {
        id: "remaining",
        accessorFn: (bill) => Math.max(0, bill.amount - bill.paidAmount),
        cell: ({ row }) => (
          <DataTableAmountText>
            {moneyFormatter.format(Math.max(0, row.original.amount - row.original.paidAmount))}
          </DataTableAmountText>
        ),
        meta: { label: t("Remaining"), align: "right" },
      },
      {
        id: "type",
        accessorFn: (bill) => (bill.hasItemLines ? "orders" : "manual"),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: [
            { value: "orders", label: t("From orders") },
            { value: "manual", label: t("Manual") },
          ],
        },
        enableSorting: false,
        enableHiding: false,
      },
      rowActionsColumn<Bill>(
        (bill) => (
          <>
            <PaymentMenu
              bill={bill}
              trigger={
                <DataTableIconActionButton aria-label={t("Manage payment")}>
                  <WalletIcon />
                </DataTableIconActionButton>
              }
            />
            <DataTableIconActionButton onClick={() => onEdit(bill)} aria-label={t("Edit Bill")}>
              <PencilIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton tone="danger" onClick={() => remove.ask(bill)} aria-label={t("Delete Bill")}>
              <TrashIcon />
            </DataTableIconActionButton>
          </>
        ),
        { buttons: 3 },
      ),
    ],
    [
      formatDateLabel,
      getSupplierName,
      moneyFormatter,
      onEdit,
      remove.ask,
      suppliers,
    ],
  );

  const table = useDataTable({
    data: bills,
    columns,
    getRowId: (row) => String(row.id),
    initialState: {
      // Amount, balance and status tell a bill's payment; what was paid is one click away in Columns.
      columnVisibility: { type: false, paidAmount: false },
    },
  });

  return (
    <>
      <DataTable
        table={table}
        filterRequest={filterRequest}
        summaryLabel={t("bills")}
        loading={isLoading}
        error={error}
        onRetry={onRetry}
        pendingRowIds={remove.pendingRowIds}
        onRowClick={(bill) => setDetailBillId(bill.id)}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t("Delete Bill")}
        description={t("This bill will be deleted if it is still a draft. Otherwise it will be cancelled and removed from the expense ledger.")}
      />

      <BillDetailDialog
        open={Boolean(detailBill)}
        onClose={() => setDetailBillId(null)}
        bill={detailBill}
        supplierName={
          detailBill ? getSupplierName(detailBill.supplierId) : ""
        }
      />
    </>
  );
};

export default BillsTable;
