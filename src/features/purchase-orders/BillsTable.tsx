import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { PencilIcon, ReceiptIcon, ShoppingCartIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import { BillDetailDialog } from "./BillDetailDialog";
import { PaymentsButton } from "@/features/payments/PaymentsDialog";
import { BillStatusBadge, paidBill } from "./OrderPayment";
import { PAYMENT_STATUS } from "@/lib/payment-vocabularies";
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
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { useRowDelete } from "@/hooks/use-row-delete";
import { NUMERIC_DATE, dateValueOf, formatDate, formatMoney, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { deleteBill, type Bill } from "./purchase-orders-storage";
import { owed } from "@/shared/balances";
import type { InventorySupplier } from "@/features/suppliers/suppliers-storage";
import { PURCHASE_ORDER_KINDS } from "@/shared/vocabularies";
import { Figure } from "@/components/ui/figure";
import { RECORD_WORDING } from "@/lib/record-wording";

/** The Type filter: an expense entered by hand, or an order's bill. */
const BILL_KIND = defineVocabulary(PURCHASE_ORDER_KINDS.entries, { order: ShoppingCartIcon, expense: ReceiptIcon });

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

// The list recipe (DESIGN.md): single-line rows that open the bill, three row
// actions at most, and every state drawn by the table. The page owns the
// zero state (no bills at all) and the Add expense action.
const BillsTable = ({ bills, suppliers, isLoading = false, error, onRetry, onEdit, filterRequest }: BillsTableProps) => {
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const remove = useRowDelete<Bill>(
    bills,
    (bill, options) => deleteBill(bill.id, options),
    { kind: "purchase_order", recordKind: "expense", rowId: (bill) => bill.id, name: (bill) => bill.name || bill.id },
  );
  const askDelete = remove.ask;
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

  const getSupplierName = useCallback(
    (supplierId: string) => {
      const match = suppliers.find((supplier) => supplier.id === supplierId);
      return match?.name || t("Unknown");
    },
    [suppliers]
  );

  const formatDateLabel = useDisplayMemo(
    () => (rawDate: string) => {
      const parsedDate = dateValueOf(rawDate);
      if (!parsedDate) return "-";
      return formatDate(new Date(`${parsedDate}T00:00:00`), NUMERIC_DATE);
    },
    [],
  );

  const columns = useDisplayMemo<ColumnDef<Bill>[]>(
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
              <DataTablePrimaryText>{title ?? <Figure>{code}</Figure>}</DataTablePrimaryText>
              {title ? <DataTableSecondaryText><Figure>{code}</Figure></DataTableSecondaryText> : null}
            </DataTableTextStack>
          );
        },
        meta: {
          label: t("Name"),
          variant: "text",
          placeholder: t(RECORD_WORDING.bill.search),
          search: (bill) => [
            bill.name || bill.id,
            getSupplierName(bill.supplierId),
            bill.status,
            PAYMENT_STATUS.label(bill.status),
            formatDateLabel(bill.date),
          ],
          searchAmounts: (bill) => [bill.amount, bill.paidAmount, owed(bill.amount, bill.paidAmount, bill.status, bill.currency ?? businessCurrency)],
        },
        enableHiding: false,
      },
      {
        id: "date",
        accessorFn: (bill) =>
          new Date(dateValueOf(bill.date) || "1970-01-01").getTime(),
        cell: ({ row }) => (
          <DataTableDateText>{formatDateLabel(row.original.date)}</DataTableDateText>
        ),
        meta: { label: t("Date"), exportValue: (bill) => formatDateLabel(bill.date) },
      },
      {
        id: "dueDate",
        accessorFn: (bill) => bill.dueDate ?? "",
        cell: ({ row }) =>
          row.original.dueDate ? <DataTableDateText>{formatDateLabel(row.original.dueDate)}</DataTableDateText> : <DataTablePlaceholder />,
        meta: { label: t("Due date"), exportValue: (bill) => (bill.dueDate ? formatDateLabel(bill.dueDate) : "") },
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
          exportValue: (bill) => getSupplierName(bill.supplierId),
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
          <DataTableAmountText>{formatMoney(row.original.amount, row.original.currency ?? businessCurrency)}</DataTableAmountText>
        ),
        meta: { label: t("Amount"), align: "right", money: true },
      },
      {
        id: "paidAmount",
        accessorKey: "paidAmount",
        cell: ({ row }) => (
          <DataTableAmountText>{formatMoney(row.original.paidAmount, row.original.currency ?? businessCurrency)}</DataTableAmountText>
        ),
        meta: { label: t("Paid"), align: "right", money: true },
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
        accessorFn: (bill) => owed(bill.amount, bill.paidAmount, bill.status, bill.currency ?? businessCurrency),
        cell: ({ row }) => {
          const currency = row.original.currency ?? businessCurrency;
          return (
            <DataTableAmountText>
              {formatMoney(owed(row.original.amount, row.original.paidAmount, row.original.status, currency), currency)}
            </DataTableAmountText>
          );
        },
        meta: { label: t("Remaining"), align: "right", money: true },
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
            <PaymentsButton record={paidBill(bill)} />
            <IconActionButton onClick={() => onEdit(bill)} aria-label={t(RECORD_WORDING.bill.edit)}>
              <PencilIcon />
            </IconActionButton>
            <IconActionButton tone="danger" onClick={() => askDelete(bill)} aria-label={t(RECORD_WORDING.bill.delete)}>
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
      businessCurrency,
      onEdit,
      askDelete,
      suppliers,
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
        <DataTableToolbar table={table} exportName="expenses" />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.bill.delete)}
        description={t("This expense will be deleted if it is still a draft. Otherwise it will be cancelled and removed from the expense ledger.")}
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
