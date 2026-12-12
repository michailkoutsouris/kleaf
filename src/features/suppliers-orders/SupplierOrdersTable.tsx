import type { ColumnDef } from "@tanstack/react-table";

import { BillStatusBadge } from "./OrderPayment";
import { PurchaseOrderStatusBadge } from "./purchase-order-ui";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { ZeroState } from "@/components/ui/state";
import { formatDate, formatMoney, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { PurchaseOrder } from "./purchase-orders-storage";
import { DEFAULT_BILL_PAYMENT_STATUS } from "@/shared/vocabularies";

/** What a supplier's orders come to: every order but the cancelled ones. */
export const purchaseVolume = (orders: PurchaseOrder[]) =>
  orders.reduce((sum, order) => (order.status === "cancelled" ? sum : sum + Number(order.total ?? 0)), 0);

/** One supplier's purchase orders, newest first: the related list of its page and of its Orders dialog. */
export function SupplierOrdersTable({
  orders,
  supplierCurrency,
  loading,
}: {
  orders: PurchaseOrder[];
  supplierCurrency?: string | null;
  /** The orders are still being read: skeleton rows under the header. */
  loading?: boolean;
}) {
  const columns = useDisplayMemo<ColumnDef<PurchaseOrder>[]>(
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
        cell: ({ row }) => <DataTableDateText>{formatDate(row.original.orderDate, RECORD_DATE)}</DataTableDateText>,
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
        cell: ({ row }) => <BillStatusBadge status={row.original.paymentStatus ?? DEFAULT_BILL_PAYMENT_STATUS} />,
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
      <ZeroState
        icon={<StaticModuleIcon module="suppliers-orders" />}
        title={t("No purchase orders yet")}
        description={t("Create a purchase order once suppliers and items are ready.")}
      />
    );
  }

  return <DataTable table={table} loading={loading} />;
}

