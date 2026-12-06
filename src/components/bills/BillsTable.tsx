import { useCallback, useMemo, useState, type ReactNode } from "react";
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
import { Pencil, Wallet, Trash2 } from "@/components/ui/phosphor-icons";

import { BillDetailDialog } from "@/components/bills/BillDetailDialog";
import { BillStatusBadge, ExpenseActionsDialog } from "@/components/bills/ExpenseActionsDialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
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
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate, formatLocale, isDiscreet } from "@/lib/formats";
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
  onUpdate: () => void;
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
const BillsTable = ({ bills, suppliers, isLoading = false, error, onRetry, onEdit, onUpdate, filterRequest }: BillsTableProps) => {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    billId: string | number | null;
  }>({ open: false, billId: null });
  const [isDeleting, setIsDeleting] = useState(false);
  // The row being deleted steps back at once and stays so until the ledger is read again.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  const [detailBillId, setDetailBillId] = useState<string | number | null>(
    null,
  );
  const [actionsBillId, setActionsBillId] = useState<string | number | null>(
    null,
  );

  // Both the detail and the payment dialogs read the freshest row by id, so
  // they re-evaluate in place after a payment change (no stale snapshot).
  const detailBill = useMemo(
    () =>
      detailBillId != null
        ? bills.find((b) => String(b.id) === String(detailBillId)) ?? null
        : null,
    [detailBillId, bills],
  );
  const actionsBill = useMemo(
    () =>
      actionsBillId != null
        ? bills.find((b) => String(b.id) === String(actionsBillId)) ?? null
        : null,
    [actionsBillId, bills],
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

  const handleDeleteClick = (id: string | number) => {
    setDeleteDialog({ open: true, billId: id });
  };

  const handleDeleteCancel = () => {
    setDeleteDialog({ open: false, billId: null });
  };

  const handleDeleteConfirm = async () => {
    if (!deleteDialog.billId) return;

    setIsDeleting(true);
    setPendingRowIds(new Set([String(deleteDialog.billId)]));
    try {
      await deleteBill(deleteDialog.billId);
      toast({
        title: t("Bill removed"),
        description: t("The bill has been removed from the expense ledger."),
        actions: [toastLinks.history()],
      });
      setDeleteDialog({ open: false, billId: null });
      onUpdate();
    } catch (error) {
      console.error("Error deleting bill:", error);
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete bill. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const columns = useMemo<ColumnDef<Bill>[]>(
    () => [
      {
        id: "name",
        accessorFn: (bill) => bill.name ?? String(bill.id),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Name")} />
        ),
        cell: ({ row }) => {
          const bill = row.original;
          const code = String(bill.id);
          const title = bill.hasItemLines ? t("From orders") : bill.name && bill.name !== code ? bill.name : null;
          // One line: the bill's title, then its code; a bill with no title is listed by its code.
          return (
            <span className="flex min-w-0 items-baseline gap-2">
              <DataTablePrimaryText data-row-primary className={title ? undefined : "font-mono"}>
                {title ?? code}
              </DataTablePrimaryText>
              {title ? <DataTableSecondaryText className="font-mono">{code}</DataTableSecondaryText> : null}
            </span>
          );
        },
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const bill = row.original;
          const remaining = Math.max(0, bill.amount - bill.paidAmount);
          // Not in discreet mode: a search by amount would tell the amounts it hides.
          if (!isDiscreet() && /^\d+([.,]\d+)?$/.test(term)) {
            const number = term.replace(",", ".");
            return [bill.amount, bill.paidAmount, remaining].some((amount) =>
              amount.toFixed(2).includes(number),
            );
          }
          return [
            bill.name ?? String(bill.id),
            getSupplierName(bill.supplierId),
            bill.status,
            formatDateLabel(bill.date),
          ].some((field) => field.toLowerCase().includes(term));
        },
        meta: {
          label: t("Name"),
          variant: "text",
          placeholder: t("Search bills (date, supplier, amount, status, etc.)"),
        },
        enableHiding: false,
      },
      {
        id: "date",
        accessorFn: (bill) =>
          new Date(parseDateString(bill.date) || "1970-01-01").getTime(),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Date")} />
        ),
        cell: ({ row }) => (
          <DataTableDateText>{formatDateLabel(row.original.date)}</DataTableDateText>
        ),
        meta: { label: t("Date") },
      },
      {
        id: "supplier",
        accessorFn: (bill) => String(bill.supplierId),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Supplier")} />
        ),
        cell: ({ row }) => (
          <span className="block max-w-[16rem] truncate">{getSupplierName(row.original.supplierId)}</span>
        ),
        sortingFn: (a, b) =>
          getSupplierName(a.original.supplierId).localeCompare(
            getSupplierName(b.original.supplierId),
          ),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Supplier"),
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
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Amount")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {moneyFormatter.format(row.original.amount)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Amount") },
      },
      {
        id: "paidAmount",
        accessorKey: "paidAmount",
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Paid")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {moneyFormatter.format(row.original.paidAmount)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Paid") },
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
          options: [
            { value: "unpaid", label: t("Unpaid") },
            { value: "partially_paid", label: t("Partially paid") },
            { value: "paid", label: t("Paid") },
          ],
        },
      },
      {
        id: "remaining",
        accessorFn: (bill) => Math.max(0, bill.amount - bill.paidAmount),
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Remaining")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {moneyFormatter.format(
                Math.max(0, row.original.amount - row.original.paidAmount),
              )}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Remaining") },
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
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const bill = row.original;
          return (
            <DataTableRowActions onClick={(event) => event.stopPropagation()}>
              <DataTableIconActionButton
                onClick={() => setActionsBillId(bill.id)}
                aria-label={t("Manage payment")}
              >
                <Wallet className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton onClick={() => onEdit(bill)} aria-label={t("Edit Bill")}>
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                tone="danger"
                onClick={() => handleDeleteClick(bill.id)}
                aria-label={t("Delete Bill")}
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
    [
      formatDateLabel,
      getSupplierName,
      moneyFormatter,
      onEdit,
      suppliers,
    ],
  );

  const table = useReactTable({
    data: bills,
    columns,
    getRowId: (row) => String(row.id),
    initialState: {
      // Amount, balance and status tell a bill's payment; what was paid is one click away in Columns.
      columnVisibility: { type: false, paidAmount: false },
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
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
        pendingRowIds={pendingRowIds}
        onRowClick={(bill) => setDetailBillId(bill.id)}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        title={t("Delete Bill")}
        description={t("This bill will be deleted if it is still a draft. Otherwise it will be cancelled and removed from the expense ledger.")}
        onConfirm={handleDeleteConfirm}
        onCancel={handleDeleteCancel}
        isLoading={isDeleting}
      />

      <BillDetailDialog
        open={Boolean(detailBill)}
        onClose={() => setDetailBillId(null)}
        bill={detailBill}
        supplierName={
          detailBill ? getSupplierName(detailBill.supplierId) : ""
        }
        onSaved={onUpdate}
      />

      <ExpenseActionsDialog
        open={Boolean(actionsBill)}
        onClose={() => setActionsBillId(null)}
        bill={actionsBill}
        onSaved={onUpdate}
      />
    </>
  );
};

export default BillsTable;
