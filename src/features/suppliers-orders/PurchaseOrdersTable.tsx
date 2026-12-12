import { useEffect, useMemo, useState, type ReactNode, useCallback } from "react";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTable } from "@/components/ui/data-table/data-table";
import { relatedListPreset } from "@/components/ui/data-table/related";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableExpandButton, DataTableExpandedPanel } from "@/components/ui/data-table/data-table-expansion";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableAmountText, DataTableCodeText, DataTableDateText, DataTableNumericText, DataTablePrimaryText } from "@/components/ui/data-table-content";
import { EmptyState, ErrorState } from "@/components/ui/state";
import { PurchaseOrderActionsMenu, type PurchaseOrderActionOptions } from "./PurchaseOrderActionsMenu";
import { PurchaseOrderDetailDialog } from "./PurchaseOrderDetailDialog";
import { OrderLines } from "./order-detail";
import { PO_STATUS, PurchaseOrderStatusBadge } from "./purchase-order-ui";
import { PackageIcon, PencilIcon } from "@/components/ui/phosphor-icons";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { formatDate, formatMoney, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { recordNote } from "@/lib/record-source";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { approvePurchaseOrder, deletePurchaseOrder, savePurchaseOrder, type PurchaseOrder, type PurchaseOrderStatus } from "./purchase-orders-storage";
import type { InventorySupplier } from "./suppliers-storage";
import { APPROVAL_GATED_PURCHASE_ORDER_STATUSES, CLOSED_PURCHASE_ORDER_STATUSES, PURCHASE_ORDER_MACHINE, RECEIVABLE_PURCHASE_ORDER_STATUSES } from "@/shared/vocabularies";
import { statusMove } from "@/shared/vocabulary";
import { useSettings } from "@/context/BusinessContext";
import { errorToast } from "@/lib/errors";
import { useEventCallback } from "@/hooks/use-event-callback";

interface PurchaseOrdersTableProps {
  orders: PurchaseOrder[];
  suppliers: InventorySupplier[];
  /** Editing and receiving open the owner's dialogs; without them the list is read-only (a related list in a dialog or on the supplier's page). */
  onEdit?: (order: PurchaseOrder) => void;
  onReceive?: (order: PurchaseOrder) => void;
  /** One supplier's orders (relatedListPreset): no supplier column, no toolbar. */
  related?: boolean;
  /** The line shown when there are no rows (a related list). */
  emptyLabel?: string;
  /** The first load is running: skeleton rows under the real header. */
  loading?: boolean;
  /** The load failed and there is nothing to show. */
  error?: ReactNode;
  onRetry?: () => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const PurchaseOrderItemsTable = ({ order }: { order: PurchaseOrder }) => {
  // The list endpoint intentionally returns only itemCount. Fetch the full,
  // authoritative order when the user expands a row, while still painting any
  // already-present items immediately (for cached/detail-originated rows).
  const {
    data: fullOrder,
    isPending,
    isError,
    refetch,
  } = useRpcQuery(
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
        <ErrorState onRetry={() => void refetch()} />
      ) : isPending && items.length === 0 ? (
        <LinesSkeleton count={2} className="p-4" />
      ) : items.length === 0 ? (
        <EmptyState density="compact" title={t("No items on this order.")} />
      ) : (
        <OrderLines items={items} money={(value) => formatMoney(value, order.currency)} received expanded />
      )}
    </DataTableExpandedPanel>
  );
};

const canEdit = (order: PurchaseOrder) => !CLOSED_PURCHASE_ORDER_STATUSES.includes(order.status);
const canReceive = (order: PurchaseOrder) => RECEIVABLE_PURCHASE_ORDER_STATUSES.includes(order.status);
// A draft is deleted; any other order is cancelled, where its machine allows that.
const canDelete = (order: PurchaseOrder) => order.status === "draft" || statusMove(PURCHASE_ORDER_MACHINE, order.status, "cancelled") === "move";

const PurchaseOrdersTable = ({
  orders,
  suppliers,
  onEdit,
  onReceive,
  loading,
  error,
  onRetry,
  filterRequest,
  related = false,
  emptyLabel,
}: PurchaseOrdersTableProps) => {
  const readOnly = !onEdit || !onReceive;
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
  const handleDeleteClick = useEventCallback((order: PurchaseOrder) => {
    setDetailId(null);
    setDeletingOrder(order);
  });

  const handleConfirmDelete = async () => {
    if (!deletingOrder) return;

    setRemovingId(deletingOrder.id);
    setDeletingOrder(null);
    try {
      await deletePurchaseOrder(deletingOrder.id);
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
      errorToast(t("Couldn't delete"), error);
    }
  };

  // Approval workflow: orders at/over the threshold need approving before
  // they can advance or receive stock.
  const { data: orgSettings } = useSettings();
  const approvalThreshold =
    orgSettings?.procurement?.poApprovalThreshold ?? null;
  const needsApproval = useCallback((order: PurchaseOrder) =>
    approvalThreshold != null &&
    Number(order.total ?? 0) >= approvalThreshold &&
    !order.approvedAt &&
    !CLOSED_PURCHASE_ORDER_STATUSES.includes(order.status), [approvalThreshold]);

  const handleApprove = useEventCallback(async (order: PurchaseOrder) => {
    setBusyId(order.id);
    try {
      await approvePurchaseOrder(order.id, order.version);
      toast({ title: t("Order approved"), description: order.id, actions: [toastLinks.orders()] });
    } catch (error) {
      errorToast(t("Couldn't approve the order"), error);
    } finally {
      setBusyId(null);
    }
  });

  const handleStatusChange = useEventCallback(async (
    order: PurchaseOrder,
    newStatus: PurchaseOrderStatus,
  ) => {
    if (newStatus === order.status) return;
    setBusyId(order.id);
    try {
      // No items: the status-only path, which the service checks against the order's machine.
      await savePurchaseOrder({ id: order.id, status: newStatus, items: [], version: order.version });
      toast({
        title: t("Changes saved"),
        description: t("Order status updated successfully"),
        actions: [toastLinks.orders()],
      });
    } catch (error) {
      errorToast(t("Couldn't save changes"), error);
    } finally {
      setBusyId(null);
    }
  });

  // The plain moves the order's machine allows, but not past approval while it waits for one;
  // receiving owns partial and received. Cancelled is left out because cancelling is the
  // dialog's own, confirmed, last option.
  const availableStatusesFor = useCallback((order: PurchaseOrder): PurchaseOrderStatus[] =>
    PURCHASE_ORDER_MACHINE.moves[order.status].filter(
      (s) => s !== "cancelled" && !(needsApproval(order) && APPROVAL_GATED_PURCHASE_ORDER_STATUSES.includes(s)),
    ), [needsApproval]);

  // Opening the receive flow closes our dialogs first so it isn't stacked.
  const openReceive = useEventCallback((order: PurchaseOrder) => {
    setDetailId(null);
    onReceive?.(order);
  });

  // What an order's row menu and its detail dialog's Actions offer.
  const actionOptionsFor = useCallback((order: PurchaseOrder): PurchaseOrderActionOptions => ({
    availableStatuses: availableStatusesFor(order),
    canApprove: needsApproval(order),
    canReceive: canReceive(order),
    canDelete: canDelete(order),
    onStatusChange: (target, status) => void handleStatusChange(target, status),
    onApprove: (target) => void handleApprove(target),
    onReceive: openReceive,
    onDelete: handleDeleteClick,
  }), [availableStatusesFor, needsApproval, handleStatusChange, handleApprove, openReceive, handleDeleteClick]);

  const columns = useDisplayMemo<ColumnDef<PurchaseOrder>[]>(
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
          search: (order) => [order.id, order.supplierName, recordNote(order)],
          placeholder: t("Search orders…"),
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
          <DataTableAmountText>{formatMoney(row.original.total, row.original.currency)}</DataTableAmountText>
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
      ...(readOnly
        ? []
        : [
            rowActionsColumn<PurchaseOrder>(
              (order) => (
                <>
                  <IconActionButton
                    aria-label={t("Receive items")}
                    disabled={!canReceive(order)}
                    onClick={() => openReceive(order)}
                  >
                    <PackageIcon />
                  </IconActionButton>
                  <IconActionButton aria-label={t("Edit")} disabled={!canEdit(order)} onClick={() => onEdit?.(order)}>
                    <PencilIcon />
                  </IconActionButton>
                  <PurchaseOrderActionsMenu order={order} busy={busyId !== null} {...actionOptionsFor(order)} />
                </>
              ),
              { buttons: 3 },
            ),
          ]),
    ],
    // The handlers read only setters, toast and these, so the cells stay current.
    [busyId, onEdit, readOnly, suppliers, actionOptionsFor, needsApproval, openReceive],
  );

  const preset = relatedListPreset(related, ["supplier"]);

  const table = useDataTable({
    data: orders,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "orderDate", desc: true }],
      columnVisibility: preset.columnVisibility,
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
        loading={loading}
        error={error}
        onRetry={onRetry}
        pendingRowIds={pendingRowIds}
        onRowClick={(order) => setDetailId(order.id)}
        renderExpandedRow={(order) => <PurchaseOrderItemsTable order={order} />}
        emptyContent={emptyLabel}
      >
        {preset.toolbar ? <DataTableToolbar table={table} exportName="purchase-orders" /> : null}
      </DataTable>

      <PurchaseOrderDetailDialog
        open={Boolean(detailOrder)}
        onClose={() => setDetailId(null)}
        order={detailOrder}
        busy={busyId !== null}
        actions={detailOrder && !readOnly ? actionOptionsFor(detailOrder) : null}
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
