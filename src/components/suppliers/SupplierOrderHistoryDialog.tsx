import { useMemo } from "react";
import {
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";

import { BillStatusBadge } from "@/components/bills/ExpensePayment";
import { PurchaseOrderStatusBadge } from "@/components/purchase-orders/purchase-order-ui";
import { Button } from "@/components/ui/button";
import { XIcon } from "@/components/ui/phosphor-icons";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import "@/components/ui/data-table/types";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { DetailFacts } from "@/components/ui/page-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import {
  formatSupplierCurrency,
  formatSupplierDate,
} from "@/components/suppliers/supplier-ui";
import { t } from "@/lib/i18n";
import type { InventorySupplier, PurchaseOrder } from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

interface SupplierOrderHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orders: PurchaseOrder[];
  supplier?: Pick<InventorySupplier, "currency" | "name"> | null;
}

/** A supplier's purchase orders as a record view: how many, what they come to, then the list. */
function SupplierOrderHistoryDialog({
  open,
  onOpenChange,
  orders,
  supplier,
}: SupplierOrderHistoryDialogProps) {
  const totalOrderValue = orders.reduce(
    (sum, order) => (order.status === "cancelled" ? sum : sum + Number(order.total ?? 0)),
    0,
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell
        contentClassName="max-w-3xl"
        allowDismiss
        title={t("Purchase Orders")}
        description={supplier?.name}
      >
        <div className="grid gap-4">
          {orders.length > 0 ? (
            <DetailFacts
              items={[
                { label: t("Orders"), value: <span className="font-mono tabular-nums">{orders.length}</span> },
                {
                  label: t("Purchase volume"),
                  value: (
                    <span className="font-mono tabular-nums">
                      {formatSupplierCurrency(totalOrderValue, supplier?.currency)}
                    </span>
                  ),
                },
              ]}
            />
          ) : null}
          <SupplierOrdersTable orders={orders} supplierCurrency={supplier?.currency} />
        </div>
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            <XIcon />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}

const PAYMENT_STATUS = { unpaid: "unpaid", partial: "partially_paid", paid: "paid" } as const;

/** One supplier's purchase orders, newest first: the related list of its page and of its Orders dialog. */
function SupplierOrdersTable({
  orders,
  supplierCurrency,
  loading,
}: {
  orders: PurchaseOrder[];
  supplierCurrency?: string;
  /** The orders are still being read: skeleton rows under the header. */
  loading?: boolean;
}) {
  const columns = useMemo<ColumnDef<PurchaseOrder>[]>(
    () => [
      {
        id: "id",
        accessorKey: "id",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Order #")} />,
        cell: ({ row }) => <DataTableCodeText className="text-foreground">{row.original.id}</DataTableCodeText>,
        meta: { label: t("Order #") },
      },
      {
        id: "orderDate",
        accessorFn: (order) => order.orderDate ?? "",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Date")} />,
        cell: ({ row }) => <DataTableDateText>{formatSupplierDate(row.original.orderDate)}</DataTableDateText>,
        meta: { label: t("Date") },
      },
      {
        id: "items",
        accessorFn: (order) => order.itemCount || 0,
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Items")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableNumericText>{row.original.itemCount || 0}</DataTableNumericText>
          </div>
        ),
        meta: { label: t("Items") },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Status")} />,
        cell: ({ row }) => <PurchaseOrderStatusBadge status={row.original.status} />,
        meta: { label: t("Status") },
      },
      {
        id: "payment",
        accessorKey: "paymentStatus",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Payment")} />,
        cell: ({ row }) => <BillStatusBadge status={PAYMENT_STATUS[row.original.paymentStatus] ?? "unpaid"} />,
        meta: { label: t("Payment") },
      },
      {
        id: "total",
        accessorFn: (order) => Number(order.total ?? 0),
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Total")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {formatMoney(Number(row.original.total ?? 0), row.original.currency || supplierCurrency)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Total") },
      },
    ],
    [supplierCurrency],
  );

  const table = useReactTable({
    data: orders,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "orderDate", desc: true }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (orders.length === 0 && !loading) {
    return (
      <EmptyState
        density="compact"
        icon={<StaticModuleIcon module="suppliers-orders" />}
        title={t("No purchase orders yet")}
        description={t("Create a purchase order once suppliers and items are ready.")}
      />
    );
  }

  return (
    <DataTable
      table={table}
      summaryLabel={t("orders")}
      loading={loading}
      hidePagination={orders.length <= DEFAULT_TABLE_PAGE_SIZE}
    />
  );
}

export { SupplierOrderHistoryDialog, SupplierOrdersTable };
