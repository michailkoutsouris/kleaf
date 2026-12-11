import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { PencilIcon, WalletIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import { BillDetailDialog } from "@/components/bills/BillDetailDialog";
import { PAYMENT_STATUS, BillStatusBadge, PaymentMenu } from "@/components/purchase-orders/OrderPayment";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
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
import { formatDate, formatLocale, formatMoney } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { deleteBill, type Bill } from "@/lib/purchase-orders-storage";
import type { InventorySupplier } from "@/lib/suppliers-storage";
import { PURCHASE_ORDER_KINDS } from "@/shared/vocabularies";

/** The Type filter: an expense entered by hand, or an order's bill. */
const BILL_KIND = defineVocabulary(PURCHASE_ORDER_KINDS.entries);

interface BillsTableProps {
  bills: Bill[];
  suppliers: InventorySupplier[];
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
  const language = useLanguage();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const remove = useRowDelete<Bill>(
    bills,
    (bill) => deleteBill(bill.id),
    { rowId: (bill) => bill.id, name: (bill) => bill.name || bill.id },
  );
  const [detailBillId, setDetailBillId] = useState<string | null>(null);

  // The detail dialog reads the freshest row by id, so it re-evaluates in place
  // after a payment change (no stale snapshot).
  const detailBill = useMemo(
    () =>
      detailBillId != null
        ? bills.find((b) => b.id === detailBillId) ?? null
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
    (supplierId: string) => {
      const match = suppliers.find((supplier) => supplier.id === supplierId);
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
        accessorFn: (bill) => bill.name || bill.id,
        cell: ({ row }) => {
          const bill = row.original;
          const code = bill.id;
          const title = bill.kind === "order" ? t("From orders") : bill.name || null;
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
          placeholder: t("Search bills (name, supplier, date, amount, status)…"),
          search: (bill) => [
            bill.name || bill.id,
            getSupplierName(bill.supplierId),
            bill.status,
            PAYMENT_STATUS.label(bill.status),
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
        accessorFn: (bill) => bill.supplierId,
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
            value: supplier.id,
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
          options: PAYMENT_STATUS.options(),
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
        accessorFn: (bill) => bill.kind,
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: BILL_KIND.options(),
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
                <IconActionButton aria-label={t("Manage payment")}>
                  <WalletIcon />
                </IconActionButton>
              }
            />
            <IconActionButton onClick={() => onEdit(bill)} aria-label={t("Edit Bill")}>
              <PencilIcon />
            </IconActionButton>
            <IconActionButton tone="danger" onClick={() => remove.ask(bill)} aria-label={t("Delete Bill")}>
              <TrashIcon />
            </IconActionButton>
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
      suppliers, language,
    ],
  );

  const table = useDataTable({
    data: bills,
    columns,
    getRowId: (row) => row.id,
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
