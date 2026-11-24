import { useCallback, useMemo, useState } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  Eye,
  Pencil,
  Wallet,
  Trash2,
} from "@/components/ui/phosphor-icons";

import { BillDetailDialog } from "@/components/bills/BillDetailDialog";
import { ExpenseActionsDialog } from "@/components/bills/ExpenseActionsDialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { getLanguage, t } from "@/lib/i18n";
import { deleteBill, type Bill, type Supplier } from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

interface BillsTableProps {
  bills: Bill[];
  suppliers: Supplier[];
  isLoading?: boolean;
  onEdit: (bill: Bill) => void;
  onUpdate: () => void;
  canManage?: boolean;
}

const parseDateString = (dateStr: string): string | null => {
  if (!dateStr?.trim()) return null;
  const match = dateStr.match(/(\d{4})-(\d{2})-(\d{2})/);
  return match ? match[0] : null;
};

const BillsTable = ({ bills, suppliers, isLoading = false, onEdit, onUpdate, canManage = true }: BillsTableProps) => {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    billId: string | number | null;
  }>({ open: false, billId: null });
  const [isDeleting, setIsDeleting] = useState(false);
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

  const locale = getLanguage() === "en" ? "en-GB" : "el-GR";

  const moneyFormatter = useMemo(
    () => ({
      format: (amount: number) =>
        formatMoney(amount, organizationCurrency, { locale }),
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
      return new Date(`${parsedDate}T00:00:00`).toLocaleDateString(locale, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
    },
    [locale]
  );

  const getStatusBadge = (status: Bill["status"]) => {
    if (status === "paid") {
      return <Badge variant="success">{t("PAID")}</Badge>;
    }

    if (status === "partially_paid") {
      return <Badge variant="warning">{t("PARTIALLY PAID")}</Badge>;
    }

    return <Badge variant="destructive">{t("UNPAID")}</Badge>;
  };

  const handleDeleteClick = (id: string | number) => {
    setDeleteDialog({ open: true, billId: id });
  };

  const handleDeleteCancel = () => {
    setDeleteDialog({ open: false, billId: null });
  };

  const handleDeleteConfirm = async () => {
    if (!deleteDialog.billId) return;

    setIsDeleting(true);
    try {
      await deleteBill(deleteDialog.billId);
      toast({
        title: t("Bill removed"),
        description: t("The entry has been removed from Core successfully."),
      });
      setDeleteDialog({ open: false, billId: null });
      onUpdate();
    } catch (error) {
      console.error("Error deleting bill:", error);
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
          return bill.hasItemLines ? (
            <div className="min-w-0">
              <DataTablePrimaryText>
                {t("From orders")}
              </DataTablePrimaryText>
              <DataTableSecondaryText>{String(bill.id)}</DataTableSecondaryText>
            </div>
          ) : bill.name && bill.name !== String(bill.id) ? (
            <div className="min-w-0">
              <DataTablePrimaryText>
                {bill.name}
              </DataTablePrimaryText>
              <DataTableSecondaryText>{String(bill.id)}</DataTableSecondaryText>
            </div>
          ) : (
            <DataTableCodeText>
              {String(bill.id)}
            </DataTableCodeText>
          );
        },
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const bill = row.original;
          const remaining = Math.max(0, bill.amount - bill.paidAmount);
          if (/^\d+([.,]\d+)?$/.test(term)) {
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
          <DataTablePrimaryText>
            {getSupplierName(row.original.supplierId)}
          </DataTablePrimaryText>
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
        cell: ({ row }) => getStatusBadge(row.original.status),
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
            <div
              className="flex items-center justify-end gap-1"
              onClick={(event) => event.stopPropagation()}
            >
              <DataTableIconActionButton
                onClick={() => setDetailBillId(bill.id)}
                aria-label={t("View")}
                title={t("View")}
              >
                <Eye className="h-4 w-4" />
              </DataTableIconActionButton>
              {canManage ? (
                <>
                  <DataTableIconActionButton
                    onClick={() => setActionsBillId(bill.id)}
                    aria-label={t("Manage payment")}
                    title={t("Manage payment")}
                  >
                    <Wallet className="h-4 w-4" />
                  </DataTableIconActionButton>
                  <DataTableIconActionButton
                    onClick={() => onEdit(bill)}
                    aria-label={t("Edit Bill")}
                    title={t("Edit")}
                  >
                    <Pencil className="h-4 w-4" />
                  </DataTableIconActionButton>
                  <DataTableIconActionButton
                    tone="danger"
                    onClick={() => handleDeleteClick(bill.id)}
                    aria-label={t("Delete Bill")}
                    title={t("Delete")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </DataTableIconActionButton>
                </>
              ) : null}
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: canManage ? 176 : 48,
      },
    ],
    [
      canManage,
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
      columnVisibility: { type: false },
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

  if (isLoading) {
    return (
      <div className="py-8 text-center text-sm text-muted-foreground">
        {t("Loading...")}
      </div>
    );
  }

  if (bills.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="invoicing" className="h-10 w-10" />}
        title={t("No bills yet")}
        description={t(
          "Add your first bill to start tracking payables, due dates and balances.",
        )}
      />
    );
  }

  return (
    <>
      <DataTable
        table={table}
        summaryLabel={t("bills")}
        onRowClick={(bill) => setDetailBillId(bill.id)}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        open={deleteDialog.open}
        title={t("Delete Bill")}
        description={t("This entry will be deleted if it is still a draft. Otherwise it will be cancelled and removed from Core.")}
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
        canManage={canManage}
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
