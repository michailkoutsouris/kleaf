import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";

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
import { useDataTable } from "@/components/ui/data-table/use-data-table";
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
  onClose: () => void;
  orders: PurchaseOrder[];
  supplier?: Pick<InventorySupplier, "currency" | "name"> | null;
}

/** A supplier's purchase orders as a record view: how many, what they come to, then the list. */
function SupplierOrderHistoryDialog({
  open,
  onClose,
  orders,
  supplier,
}: SupplierOrderHistoryDialogProps) {
  const totalOrderValue = orders.reduce(
    (sum, order) => (order.status === "cancelled" ? sum : sum + Number(order.total ?? 0)),
    0,
  );

  return (
    <FormDialogShell
      open={open}
      onClose={onClose}
      size="3xl"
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
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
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
        cell: ({ row }) => <DataTableCodeText className="text-foreground">{row.original.id}</DataTableCodeText>,
        meta: { label: t("Order #") },
      },
      {
        id: "orderDate",
        accessorFn: (order) => order.orderDate ?? "",
        cell: ({ row }) => <DataTableDateText>{formatSupplierDate(row.original.orderDate)}</DataTableDateText>,
        meta: { label: t("Date") },
      },
      {
        id: "items",
        accessorFn: (order) => order.itemCount || 0,
        cell: ({ row }) => (
          <DataTableNumericText>{row.original.itemCount || 0}</DataTableNumericText>
        ),
        meta: { label: t("Items"), align: "right" },
      },
      {
        id: "status",
        accessorKey: "status",
        cell: ({ row }) => <PurchaseOrderStatusBadge status={row.original.status} />,
        meta: { label: t("Status") },
      },
      {
        id: "payment",
        accessorKey: "paymentStatus",
        cell: ({ row }) => <BillStatusBadge status={PAYMENT_STATUS[row.original.paymentStatus] ?? "unpaid"} />,
        meta: { label: t("Payment") },
      },
      {
        id: "total",
        accessorFn: (order) => Number(order.total ?? 0),
        cell: ({ row }) => (
          <DataTableAmountText>
            {formatMoney(Number(row.original.total ?? 0), row.original.currency || supplierCurrency)}
          </DataTableAmountText>
        ),
        meta: { label: t("Total"), align: "right" },
      },
    ],
    [supplierCurrency],
  );

  const table = useDataTable({
    data: orders,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "orderDate", desc: true }],
    },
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

  return <DataTable table={table} summaryLabel={t("orders")} loading={loading} />;
}

export { SupplierOrderHistoryDialog, SupplierOrdersTable };
