import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import {
  DataTableExpandButton,
  DataTableExpandedPanel,
  DataTableExpandedTable,
  DataTableExpandedTableHead,
  DataTableExpandedTableHeader,
} from "@/components/ui/data-table/data-table-expansion";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTableErrorState } from "@/components/ui/data-table-state";
import { EmptyState } from "@/components/ui/state";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { PurchaseOrderActionsMenu } from "@/components/purchase-orders/PurchaseOrderActionsMenu";
import { PurchaseOrderDetailDialog } from "@/components/purchase-orders/PurchaseOrderDetailDialog";
import {
  PO_STATUS,
  PurchaseOrderStatusBadge,
} from "@/components/purchase-orders/purchase-order-ui";
import { PackageIcon, PencilIcon } from "@/components/ui/phosphor-icons";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { measureAsync } from "@/lib/performanceMarks";
import {
  approvePurchaseOrder,
  deletePurchaseOrder,
  savePurchaseOrder,
  type PurchaseOrder,
  type PurchaseOrderStatus,
  type InventorySupplier,
} from "@/lib/storage";
import { formatMoney } from "@/shared/currency";

interface PurchaseOrdersTableProps {
  orders: PurchaseOrder[];
  suppliers: InventorySupplier[];
  onEdit: (order: PurchaseOrder) => void;
  onReceive: (order: PurchaseOrder) => void;
  /** The first load is running: skeleton rows under the real header. */
  loading?: boolean;
  /** The load failed and there is nothing to show. */
  error?: ReactNode;
  onRetry?: () => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

// Valid manual status transitions surfaced in the inline status dropdown.
// `partial` and `received` are intentionally NOT exposed here — those are owned
// by the Receive Items workflow so quantities and status stay in sync.
const STATUS_TRANSITIONS: Record<PurchaseOrderStatus, PurchaseOrderStatus[]> = {
  draft: ["pending", "approved", "cancelled"],
  pending: ["approved", "draft", "cancelled"],
  approved: ["ordered", "cancelled"],
  ordered: ["cancelled"],
  partial: ["cancelled"],
  received: ["closed"],
  cancelled: [],
  closed: [],
};

const formatCurrency = (amount: number, currencyCode?: string) =>
  formatMoney(amount, currencyCode);

const PurchaseOrderItemsTable = ({ order }: { order: PurchaseOrder }) => {
  // The list endpoint intentionally returns only itemCount. Fetch the full,
  // authoritative order when the user expands a row, while still painting any
  // already-present items immediately (for cached/detail-originated rows).
  const {
    data: fullOrder,
    isPending,
    isError,
    refetch,
  } = useRpcQuery<PurchaseOrder | null>(
    api.purchaseOrders.getPurchaseOrder,
    { id: order.id },
    { enabled: true },
  );
  const items = fullOrder?.items ?? order.items ?? [];
  const itemCount = fullOrder?.items?.length ?? order.itemCount ?? items.length;

  return (
    <DataTableExpandedPanel
      id={`purchase-order-${order.id}-items`}
      title={t("Order items")}
      count={itemCount}
    >
      {isError && items.length === 0 ? (
        <DataTableErrorState onRetry={() => void refetch()} />
      ) : isPending && items.length === 0 ? (
        <div aria-busy="true" className="space-y-2 px-4 py-4">
          <Skeleton className="h-3 w-56" />
          <Skeleton className="h-3 w-40" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState density="compact" title={t("No items on this order.")} />
      ) : (
        <DataTableExpandedTable>
          <DataTableExpandedTableHeader>
            <DataTableExpandedTableHead>
              {t("Product")}
            </DataTableExpandedTableHead>
            <DataTableExpandedTableHead align="right">{t("Ordered")}</DataTableExpandedTableHead>
            <DataTableExpandedTableHead align="right">{t("Received")}</DataTableExpandedTableHead>
            <DataTableExpandedTableHead align="right">{t("Remaining")}</DataTableExpandedTableHead>
            <DataTableExpandedTableHead align="right">{t("Unit cost")}</DataTableExpandedTableHead>
            <DataTableExpandedTableHead align="right">{t("Line total")}</DataTableExpandedTableHead>
          </DataTableExpandedTableHeader>
          <TableBody>
            {items.map((item, index) => {
              const received = Number(item.quantityReceived ?? 0);
              const remaining = Math.max(
                0,
                Number(item.quantityOrdered) - received,
              );
              const lineTotal =
                item.lineTotal ?? item.quantityOrdered * item.unitPrice;

              return (
                <TableRow key={item.id ?? `${item.itemId}-${index}`}>
                  <TableCell>
                    <div className="min-w-48">
                      <DataTablePrimaryText>
                        {item.itemName || item.description || t("Product")}
                      </DataTablePrimaryText>
                      <DataTableSecondaryText>
                        {item.sku || item.itemId}
                      </DataTableSecondaryText>
                    </div>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableNumericText>
                      {item.quantityOrdered}
                    </DataTableNumericText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableNumericText>{received}</DataTableNumericText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableNumericText>{remaining}</DataTableNumericText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {formatCurrency(item.unitPrice, order.currency)}
                    </DataTableAmountText>
                  </TableCell>
                  <TableCell align="right">
                    <DataTableAmountText>
                      {formatCurrency(lineTotal, order.currency)}
                    </DataTableAmountText>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </DataTableExpandedTable>
      )}
    </DataTableExpandedPanel>
  );
};

const PurchaseOrdersTable = ({
  orders,
  suppliers,
  onEdit,
  onReceive,
  loading,
  error,
  onRetry,
  filterRequest,
}: PurchaseOrdersTableProps) => {
  const { toast } = useToast();
  const [deletingOrder, setDeletingOrder] = useState<PurchaseOrder | null>(
    null,
  );
  // The order being deleted or cancelled steps back at once (DataTable's
  // pending rows) until the list is read again; a refusal brings it back.
  const [removingId, setRemovingId] = useState<string | null>(null);
  useEffect(() => setRemovingId(null), [orders]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // The detail / actions dialogs read the freshest row by id, so their status,
  // payment, and available actions re-evaluate in place after a change.
  const detailOrder = useMemo(
    () => (detailId ? (orders.find((o) => o.id === detailId) ?? null) : null),
    [detailId, orders],
  );

  // Asking to delete or cancel closes our dialogs first so the confirmation isn't stacked.
  const handleDeleteClick = (order: PurchaseOrder) => {
    setDetailId(null);
    setDeletingOrder(order);
  };

  const handleConfirmDelete = async () => {
    if (!deletingOrder) return;

    setRemovingId(deletingOrder.id);
    setDeletingOrder(null);
    try {
      await measureAsync("purchase-orders.delete", () =>
        deletePurchaseOrder(deletingOrder.id),
      );
      toast({
        title: t("Changes saved"),
        description:
          deletingOrder.status === "draft"
            ? t("Purchase order deleted successfully")
            : t("Purchase order cancelled successfully"),
        actions: [toastLinks.history()],
      });
    } catch (error) {
      setRemovingId(null);
      toast({
        title: t("Couldn't delete"),
        description:
          error instanceof Error && error.message
            ? t(error.message)
            : t("Failed to delete purchase order. Please try again."),
        variant: "destructive",
      });
    }
  };

  // Approval workflow: orders at/over the threshold need approving before
  // they can advance or receive stock.
  const { data: orgSettings } = useRpcQuery<{
    procurement?: { poApprovalThreshold: number | null };
  }>(api.settings.getSettings, {});
  const approvalThreshold =
    orgSettings?.procurement?.poApprovalThreshold ?? null;
  const needsApproval = (order: PurchaseOrder) =>
    approvalThreshold != null &&
    Number(order.total ?? 0) >= approvalThreshold &&
    !order.approvedAt &&
    !["cancelled", "received", "closed"].includes(order.status);

  const handleApprove = async (order: PurchaseOrder) => {
    setBusyId(order.id);
    try {
      await approvePurchaseOrder(order.id);
      toast({ title: t("Order approved"), description: order.id, actions: [toastLinks.orders()] });
    } catch (error) {
      toast({
        title: t("Couldn't approve the order"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (
    order: PurchaseOrder,
    newStatus: PurchaseOrderStatus,
  ) => {
    if (newStatus === order.status) return;
    setBusyId(order.id);
    try {
      await measureAsync("purchase-orders.status", () =>
        savePurchaseOrder({
          id: order.id,
          status: newStatus,
          items: order.items || [],
        }),
      );
      toast({
        title: t("Changes saved"),
        description: t("Order status updated successfully"),
        actions: [toastLinks.orders()],
      });
    } catch (error) {
      console.error("Error updating order status:", error);
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error && error.message
            ? error.message
            : t("Failed to update order status. Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusyId(null);
    }
  };

  const canEdit = (order: PurchaseOrder) => {
    return !["received", "cancelled", "closed"].includes(order.status);
  };

  const canReceive = (order: PurchaseOrder) => {
    return ["approved", "ordered", "partial"].includes(order.status);
  };

  const canDelete = (order: PurchaseOrder) => {
    return ["draft", "pending", "approved", "ordered"].includes(order.status);
  };

  // Valid status transitions surfaced in the Actions dialog — `cancelled` is
  // excluded because cancelling is the dialog's own, confirmed, last option.
  const availableStatusesFor = (
    order: PurchaseOrder | null,
  ): PurchaseOrderStatus[] =>
    order
      ? STATUS_TRANSITIONS[order.status].filter((s) => s !== "cancelled")
      : [];

  // Opening the receive flow closes our dialogs first so it isn't stacked.
  const openReceive = (order: PurchaseOrder) => {
    setDetailId(null);
    onReceive(order);
  };

  const columns = useMemo<ColumnDef<PurchaseOrder>[]>(
    () => [
      {
        id: "expand",
        header: () => <span className="sr-only">{t("Order items")}</span>,
        cell: ({ row }) =>
          row.getCanExpand() ? (
            <DataTableExpandButton
              expanded={row.getIsExpanded()}
              aria-controls={`purchase-order-${row.original.id}-items`}
              onClick={() => row.toggleExpanded()}
            />
          ) : null,
        enableSorting: false,
        enableHiding: false,
        size: 44,
      },
      {
        id: "id",
        accessorKey: "id",
        cell: ({ row }) => <DataTableCodeText className="text-foreground">{row.original.id}</DataTableCodeText>,
        meta: {
          label: t("Order #"),
          variant: "text",
          search: (order) => [order.id, order.supplierName, order.notes],
          placeholder: t("Search orders..."),
        },
        enableHiding: false,
      },
      {
        id: "supplier",
        accessorFn: (order) => String(order.supplierId),
        cell: ({ row }) => (
          <DataTablePrimaryText>
            {row.original.supplierName}
          </DataTablePrimaryText>
        ),
        sortingFn: (a, b) =>
          (a.original.supplierName ?? "").localeCompare(
            b.original.supplierName ?? "",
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
        id: "orderDate",
        accessorKey: "orderDate",
        cell: ({ row }) => (
          <DataTableDateText>
            {formatDate(row.original.orderDate)}
          </DataTableDateText>
        ),
        sortingFn: (a, b) =>
          new Date(a.original.orderDate).getTime() -
          new Date(b.original.orderDate).getTime(),
        meta: { label: t("Date") },
      },
      {
        id: "items",
        accessorFn: (order) => order.itemCount || 0,
        cell: ({ row }) => <DataTableNumericText>{row.original.itemCount || 0}</DataTableNumericText>,
        meta: { label: t("Items"), align: "right" },
      },
      {
        id: "total",
        accessorFn: (order) => order.total || 0,
        cell: ({ row }) => (
          <DataTableAmountText>{formatCurrency(row.original.total, row.original.currency)}</DataTableAmountText>
        ),
        meta: { label: t("Total"), align: "right" },
      },
      {
        id: "status",
        accessorKey: "status",
        cell: ({ row }) => {
          const order = row.original;
          return (
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <PurchaseOrderStatusBadge status={order.status} />
              {needsApproval(order) ? (
                <Badge tone="warning">{t("Needs approval")}</Badge>
              ) : null}
            </span>
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: PO_STATUS.options(),
        },
      },
      // Three at most: the frequent one (receiving), editing, and the
      // menu that holds every other step. A click on the row views it.
      rowActionsColumn<PurchaseOrder>(
        (order) => (
          <>
            <DataTableIconActionButton
              aria-label={t("Receive items")}
              disabled={!canReceive(order)}
              onClick={() => openReceive(order)}
            >
              <PackageIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton aria-label={t("Edit")} disabled={!canEdit(order)} onClick={() => onEdit(order)}>
              <PencilIcon />
            </DataTableIconActionButton>
            <PurchaseOrderActionsMenu
              order={order}
              busy={busyId !== null}
              availableStatuses={availableStatusesFor(order)}
              canApprove={needsApproval(order)}
              canReceive={canReceive(order)}
              canDelete={canDelete(order)}
              onStatusChange={(target, status) => void handleStatusChange(target, status)}
              onApprove={(target) => void handleApprove(target)}
              onReceive={openReceive}
              onDelete={handleDeleteClick}
            />
          </>
        ),
        { buttons: 3 },
      ),
    ],
    // The handlers read only setters, toast and these, so the cells stay current.
    [approvalThreshold, busyId, onEdit, onReceive, suppliers],
  );

  const table = useDataTable({
    data: orders,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "orderDate", desc: true }],
    },
    getRowCanExpand: (row) =>
      Number(row.original.itemCount ?? row.original.items?.length ?? 0) > 0,
  });

  const pendingRowIds = useMemo(
    () => new Set([removingId, busyId].filter((id): id is string => id !== null)),
    [removingId, busyId],
  );
  const deletingDraft = deletingOrder?.status === "draft";

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        summaryLabel={t("orders")}
        loading={loading}
        error={error}
        onRetry={onRetry}
        pendingRowIds={pendingRowIds}
        onRowClick={(order) => setDetailId(order.id)}
        renderExpandedRow={(order) => <PurchaseOrderItemsTable order={order} />}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <PurchaseOrderDetailDialog
        open={Boolean(detailOrder)}
        onClose={() => setDetailId(null)}
        order={detailOrder}
        busy={busyId !== null}
        availableStatuses={availableStatusesFor(detailOrder)}
        canApprove={detailOrder ? needsApproval(detailOrder) : false}
        canReceive={detailOrder ? canReceive(detailOrder) : false}
        canDelete={detailOrder ? canDelete(detailOrder) : false}
        onStatusChange={handleStatusChange}
        onApprove={handleApprove}
        onReceive={openReceive}
        onDelete={handleDeleteClick}
      />

      <DeleteConfirmDialog
        open={deletingOrder !== null}
        title={deletingDraft ? t("Delete Purchase Order?") : t("Cancel Purchase Order?")}
        description={
          deletingDraft
            ? undefined
            : t("This will cancel the purchase order. The order will be marked as cancelled but not deleted.")
        }
        itemName={deletingOrder?.id}
        holdLabel={deletingDraft ? undefined : t("Hold to cancel order")}
        onCancel={() => setDeletingOrder(null)}
        onConfirm={handleConfirmDelete}
      />
    </>
  );
};

export default PurchaseOrdersTable;
