import { useState, useMemo } from "react";
import {
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getExpandedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import {
  DataTableExpandButton,
  DataTableExpandedPanel,
  DataTableExpandedTable,
  DataTableExpandedTableHead,
  DataTableExpandedTableHeader,
} from "@/components/ui/data-table/data-table-expansion";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { PurchaseOrderActionsDialog } from "@/components/purchase-orders/PurchaseOrderActionsDialog";
import { PurchaseOrderDetailDialog } from "@/components/purchase-orders/PurchaseOrderDetailDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import {
  Eye,
  Pencil,
  FlowArrow,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { t, getLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useToast } from "@/hooks/use-toast";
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
  onUpdate: () => void;
  canManage?: boolean;
}

const STATUS_STYLES: Record<
  PurchaseOrderStatus,
  {
    variant: "default" | "secondary" | "outline" | "destructive";
    className?: string;
  }
> = {
  draft: { variant: "outline", className: "text-muted-foreground" },
  pending: { variant: "secondary" },
  approved: { variant: "default" },
  ordered: { variant: "default" },
  partial: { variant: "secondary" },
  received: { variant: "default" },
  cancelled: { variant: "destructive" },
  closed: { variant: "outline", className: "text-muted-foreground" },
};

const STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  draft: "Draft",
  pending: "Pending",
  approved: "Approved",
  ordered: "Ordered",
  partial: "Partial",
  received: "Received",
  cancelled: "Cancelled",
  closed: "Closed",
};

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
  formatMoney(amount, currencyCode, {
    locale: getLanguage() === "el" ? "el-GR" : "en-US",
  });

const PurchaseOrderItemsTable = ({ order }: { order: PurchaseOrder }) => {
  // The list endpoint intentionally returns only itemCount. Fetch the full,
  // authoritative order when the user expands a row, while still painting any
  // already-present items immediately (for cached/detail-originated rows).
  const {
    data: fullOrder,
    isPending,
    isError,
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
        <div className="px-4 py-5 text-sm text-destructive">
          {t("Couldn't load data")}
        </div>
      ) : isPending && items.length === 0 ? (
        <div className="px-4 py-5 text-sm text-muted-foreground">
          {t("Loading…")}
        </div>
      ) : items.length === 0 ? (
        <div className="px-4 py-5 text-sm text-muted-foreground">
          {t("No items on this order.")}
        </div>
      ) : (
        <DataTableExpandedTable>
          <DataTableExpandedTableHeader>
            <DataTableExpandedTableHead>
              {t("Product")}
            </DataTableExpandedTableHead>
            <DataTableExpandedTableHead className="text-center">
              {t("Ordered")}
            </DataTableExpandedTableHead>
            <DataTableExpandedTableHead className="text-center">
              {t("Received")}
            </DataTableExpandedTableHead>
            <DataTableExpandedTableHead className="text-center">
              {t("Remaining")}
            </DataTableExpandedTableHead>
            <DataTableExpandedTableHead className="text-right">
              {t("Unit cost")}
            </DataTableExpandedTableHead>
            <DataTableExpandedTableHead className="text-right">
              {t("Line total")}
            </DataTableExpandedTableHead>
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
                  <TableCell className="text-center">
                    <DataTableNumericText>
                      {item.quantityOrdered}
                    </DataTableNumericText>
                  </TableCell>
                  <TableCell className="text-center">
                    <DataTableNumericText>{received}</DataTableNumericText>
                  </TableCell>
                  <TableCell className="text-center">
                    <DataTableNumericText>{remaining}</DataTableNumericText>
                  </TableCell>
                  <TableCell className="text-right">
                    <DataTableAmountText>
                      {formatCurrency(item.unitPrice, order.currency)}
                    </DataTableAmountText>
                  </TableCell>
                  <TableCell className="text-right">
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
  onUpdate,
  canManage = true,
}: PurchaseOrdersTableProps) => {
  const { toast } = useToast();
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingOrder, setDeletingOrder] = useState<PurchaseOrder | null>(
    null,
  );
  const [detailId, setDetailId] = useState<string | null>(null);
  const [actionsId, setActionsId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // The detail / actions dialogs read the freshest row by id, so their status,
  // payment, and available actions re-evaluate in place after a change.
  const detailOrder = useMemo(
    () => (detailId ? (orders.find((o) => o.id === detailId) ?? null) : null),
    [detailId, orders],
  );
  const actionsOrder = useMemo(
    () => (actionsId ? (orders.find((o) => o.id === actionsId) ?? null) : null),
    [actionsId, orders],
  );

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return new Intl.DateTimeFormat(getLanguage() === "el" ? "el-GR" : "en-US", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(date);
  };

  const handleDeleteClick = (order: PurchaseOrder) => {
    setDeletingOrder(order);
    setDeleteDialogOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!deletingOrder) return;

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
      });
      onUpdate();
    } catch (error) {
      console.error("Error deleting purchase order:", error);
      toast({
        title: t("Couldn't delete"),
        description: t("Failed to delete purchase order. Please try again."),
        variant: "destructive",
      });
    } finally {
      setDeleteDialogOpen(false);
      setDeletingOrder(null);
    }
  };

  // Approval workflow (Tier 2): orders at/over the org threshold need an
  // owner/admin approval before they can advance or receive stock.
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
      toast({ title: t("Order approved"), description: order.id });
      onUpdate();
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
      });
      onUpdate();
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
  // excluded because cancelling lives on the row's delete/cancel control.
  const availableStatusesFor = (
    order: PurchaseOrder | null,
  ): PurchaseOrderStatus[] =>
    order
      ? STATUS_TRANSITIONS[order.status].filter((s) => s !== "cancelled")
      : [];

  // Opening the receive flow closes our dialogs first so it isn't stacked.
  const openReceive = (order: PurchaseOrder) => {
    setDetailId(null);
    setActionsId(null);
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
              showLabel={t("Show details")}
              hideLabel={t("Hide details")}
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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Order #")} />
        ),
        cell: ({ row }) => (
          <DataTableCodeText className="text-foreground">
            {row.original.id}
          </DataTableCodeText>
        ),
        filterFn: (row, _columnId, value) => {
          const query = String(value ?? "")
            .trim()
            .toLowerCase();
          if (!query) return true;
          const order = row.original;
          return [order.id, order.supplierName, order.notes].some((field) =>
            field?.toLowerCase().includes(query),
          );
        },
        meta: {
          label: t("Order #"),
          variant: "text",
          placeholder: t("Search orders..."),
        },
        enableHiding: false,
      },
      {
        id: "supplier",
        accessorFn: (order) => String(order.supplierId),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Supplier")} />
        ),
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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Date")} />
        ),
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
        header: ({ column }) => (
          <div className="flex justify-center">
            <DataTableColumnHeader column={column} label={t("Items")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-center">
            <DataTableNumericText>
              {row.original.itemCount || 0}
            </DataTableNumericText>
          </div>
        ),
        meta: { label: t("Items") },
      },
      {
        id: "total",
        accessorFn: (order) => order.total || 0,
        header: ({ column }) => (
          <div className="flex justify-end">
            <DataTableColumnHeader column={column} label={t("Total")} />
          </div>
        ),
        cell: ({ row }) => (
          <div className="text-right">
            <DataTableAmountText>
              {formatCurrency(row.original.total, row.original.currency)}
            </DataTableAmountText>
          </div>
        ),
        meta: { label: t("Total") },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => {
          const order = row.original;
          return (
            <span className="inline-flex items-center gap-1">
              <Badge
                variant={STATUS_STYLES[order.status].variant}
                className={STATUS_STYLES[order.status].className}
              >
                {t(STATUS_LABELS[order.status])}
              </Badge>
              {needsApproval(order) ? (
                <Badge variant="destructive">{t("Needs approval")}</Badge>
              ) : null}
            </span>
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: (Object.keys(STATUS_LABELS) as PurchaseOrderStatus[]).map(
            (status) => ({
              value: status,
              label: t(STATUS_LABELS[status]),
            }),
          ),
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const order = row.original;
          return (
            <div
              className="flex items-center justify-end gap-1"
              onClick={(event) => event.stopPropagation()}
            >
              <DataTableIconActionButton
                aria-label={t("View order")}
                title={t("View")}
                onClick={() => setDetailId(order.id)}
              >
                <Eye className="h-4 w-4" />
              </DataTableIconActionButton>
              {canManage ? (
                <>
                  <DataTableIconActionButton
                    aria-label={t("Order actions")}
                    title={t("Actions")}
                    onClick={() => setActionsId(order.id)}
                  >
                    <FlowArrow className="h-4 w-4" />
                  </DataTableIconActionButton>
                  <DataTableIconActionButton
                    aria-label={t("Edit")}
                    title={t("Edit")}
                    disabled={!canEdit(order)}
                    onClick={() => onEdit(order)}
                  >
                    <Pencil className="h-4 w-4" />
                  </DataTableIconActionButton>
                  <DataTableIconActionButton
                    tone="danger"
                    aria-label={
                      order.status === "draft" ? t("Delete") : t("Cancel")
                    }
                    title={order.status === "draft" ? t("Delete") : t("Cancel")}
                    disabled={!canDelete(order)}
                    onClick={() => handleDeleteClick(order)}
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
    [approvalThreshold, canManage, onEdit, suppliers],
  );

  const table = useReactTable({
    data: orders,
    columns,
    getRowId: (row) => row.id,
    initialState: {
      sorting: [{ id: "orderDate", desc: true }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      columnPinning: { right: ["actions"] },
    },
    getRowCanExpand: (row) =>
      Number(row.original.itemCount ?? row.original.items?.length ?? 0) > 0,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (orders.length === 0) {
    return (
      <DataTableZeroState
        icon={
          <StaticModuleIcon module="suppliers-orders" className="h-10 w-10" />
        }
        title={t("No purchase orders yet")}
        description={t(
          "Create your first purchase order to track incoming stock and supplier commitments.",
        )}
      />
    );
  }

  return (
    <>
      <DataTable
        table={table}
        summaryLabel={t("orders")}
        onRowClick={(order) => setDetailId(order.id)}
        renderExpandedRow={(order) => <PurchaseOrderItemsTable order={order} />}
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <PurchaseOrderDetailDialog
        open={Boolean(detailOrder)}
        onClose={() => setDetailId(null)}
        order={detailOrder}
        canManage={canManage}
        busy={busyId !== null}
        availableStatuses={availableStatusesFor(detailOrder)}
        canApprove={detailOrder ? needsApproval(detailOrder) : false}
        canReceive={detailOrder ? canReceive(detailOrder) : false}
        onStatusChange={handleStatusChange}
        onApprove={handleApprove}
        onReceive={openReceive}
      />

      <PurchaseOrderActionsDialog
        open={Boolean(actionsOrder)}
        onClose={() => setActionsId(null)}
        order={actionsOrder}
        busy={busyId !== null}
        availableStatuses={availableStatusesFor(actionsOrder)}
        canApprove={actionsOrder ? needsApproval(actionsOrder) : false}
        canReceive={actionsOrder ? canReceive(actionsOrder) : false}
        onStatusChange={handleStatusChange}
        onApprove={handleApprove}
        onReceive={openReceive}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deletingOrder?.status === "draft"
                ? t("Delete Purchase Order?")
                : t("Cancel Purchase Order?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deletingOrder?.status === "draft"
                ? t(
                    "This will permanently delete the draft order. This action cannot be undone.",
                  )
                : t(
                    "This will cancel the purchase order. The order will be marked as cancelled but not deleted.",
                  )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              <X className="h-4 w-4" />
              {t("Cancel")}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete}>
              <Trash2 className="h-4 w-4" />
              {deletingOrder?.status === "draft"
                ? t("Delete")
                : t("Cancel Order")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default PurchaseOrdersTable;
