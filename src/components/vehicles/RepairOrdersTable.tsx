import { useMemo, useState } from "react";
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
import { InvoiceIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { StatusSelect } from "@/components/ui/status-select";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  completeRepairOrder,
  deleteRepairOrder,
  updateRepairOrderStatus,
  type RepairOrderRecord,
  type RepairOrderStatus,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import {
  REPAIR_ORDER_STATUS_LABELS,
  REPAIR_ORDER_STATUS_TONES,
  formatVehicleCurrency,
  formatVehicleDate,
  formatVehicleHeadline,
  statusOptions,
} from "./vehicle-ui";
import { useRowDelete } from "./use-row-delete";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

interface RepairOrdersTableProps {
  repairOrders: RepairOrderRecord[];
  vehicles: VehicleRecord[];
  onEdit: (order: RepairOrderRecord) => void;
  onSendForInvoicing?: (order: RepairOrderRecord) => void;
  onChanged?: () => void;
  /** One vehicle's orders on its own page: no vehicle columns, toolbar or pager. */
  related?: boolean;
  /** The line shown when there are no rows (a related list). */
  emptyLabel?: string;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const RepairOrdersTable = ({
  repairOrders,
  vehicles,
  onEdit,
  onSendForInvoicing,
  onChanged,
  related = false,
  emptyLabel,
  filterRequest,
}: RepairOrdersTableProps) => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<RepairOrderRecord>((order) => deleteRepairOrder(order.publicId), onChanged);

  const vehiclesByPublicId = useMemo(() => {
    const map = new Map<string, VehicleRecord>();
    vehicles.forEach((vehicle) => map.set(vehicle.publicId, vehicle));
    return map;
  }, [vehicles]);

  // Invoicing is its own dialog: without it (a vehicle's page) the status can't be picked here.
  const options = useMemo(
    () => statusOptions(REPAIR_ORDER_STATUS_LABELS, REPAIR_ORDER_STATUS_TONES, onSendForInvoicing ? [] : ["invoiced"]),
    [onSendForInvoicing],
  );

  const runStatusChange = async (
    order: RepairOrderRecord,
    next: RepairOrderStatus,
  ) => {
    if (next === order.status) return;
    setActingId(order.publicId);
    try {
      if (next === "completed") {
        await completeRepairOrder(order.publicId);
      } else if (next === "invoiced") {
        onSendForInvoicing?.(order);
        return;
      } else {
        await updateRepairOrderStatus(
          order.publicId,
          next as Exclude<RepairOrderStatus, "completed" | "invoiced">,
        );
      }
      toast({
        title: t("Changes saved"),
        description: t("Your updates have been saved."),
        actions: [toastLinks.vehicleTab("repair-orders")],
      });
      onChanged?.();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setActingId(null);
    }
  };

  const columns = useMemo<ColumnDef<RepairOrderRecord>[]>(
    () => [
      {
        id: "order",
        accessorKey: "publicId",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Repair Order")} />
        ),
        cell: ({ row }) => <DataTableCodeText>{row.original.publicId}</DataTableCodeText>,
        // The toolbar's search reads the order, its notes and its vehicle.
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const order = row.original;
          const vehicle = order.vehiclePublicId
            ? vehiclesByPublicId.get(order.vehiclePublicId)
            : undefined;
          const haystack = [
            order.publicId,
            order.complaint,
            order.diagnosis,
            order.technicianName,
            vehicle ? formatVehicleHeadline(vehicle) : "",
            vehicle?.licensePlate,
            vehicle?.vin,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(term);
        },
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Repair Order"),
          variant: "text",
          placeholder: t("Search..."),
        },
      },
      {
        id: "vehicle",
        accessorFn: (row) => {
          const vehicle = row.vehiclePublicId
            ? vehiclesByPublicId.get(row.vehiclePublicId)
            : undefined;
          return vehicle ? formatVehicleHeadline(vehicle) : "";
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Vehicle")} />
        ),
        cell: ({ getValue }) =>
          getValue<string>() ? (
            <DataTablePrimaryText>{getValue<string>()}</DataTablePrimaryText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        meta: { label: t("Vehicle") },
      },
      {
        id: "licensePlate",
        accessorFn: (row) =>
          (row.vehiclePublicId ? vehiclesByPublicId.get(row.vehiclePublicId)?.licensePlate : undefined) ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("License Plate")} />
        ),
        cell: ({ getValue }) =>
          getValue<string>() ? (
            <DataTableCodeText>{getValue<string>()}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        enableSorting: false,
        meta: { label: t("License Plate") },
      },
      {
        id: "complaint",
        accessorFn: (row) => row.complaint ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Complaint")} />
        ),
        cell: ({ getValue }) =>
          getValue<string>() ? (
            <span className="block max-w-[22rem] truncate">{getValue<string>()}</span>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        enableSorting: false,
        meta: { label: t("Complaint") },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => (
          <StatusSelect
            label={t("Status")}
            value={row.original.status}
            options={options}
            disabled={actingId === row.original.publicId}
            onChange={(next) => void runStatusChange(row.original, next)}
          />
        ),
        filterFn: arrIncludesExact,
        enableSorting: false,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: options.map(({ value, label }) => ({ value, label })),
        },
      },
      {
        id: "openedAt",
        accessorFn: (row) => row.openedAt ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Opened")} />
        ),
        cell: ({ row }) =>
          row.original.openedAt ? (
            <DataTableDateText>{formatVehicleDate(row.original.openedAt)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        sortingFn: (a, b) =>
          (a.original.openedAt ?? "").localeCompare(b.original.openedAt ?? ""),
        meta: { label: t("Opened") },
      },
      {
        id: "total",
        accessorFn: (row) => row.totalAmount ?? 0,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Total Amount")} />
        ),
        cell: ({ row }) => (
          <DataTableAmountText>
            {formatVehicleCurrency(row.original.totalAmount ?? 0, currencyCode)}
          </DataTableAmountText>
        ),
        sortingFn: (a, b) =>
          (a.original.totalAmount ?? 0) - (b.original.totalAmount ?? 0),
        meta: { label: t("Total Amount") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const order = row.original;
          const acting = actingId === order.publicId;
          const closed =
            order.status === "invoiced" || order.status === "cancelled";
          return (
            <DataTableRowActions>
              {!closed && onSendForInvoicing ? (
                <DataTableIconActionButton
                  aria-label={t("Send for invoicing")}
                  onClick={() => onSendForInvoicing(order)}
                  disabled={acting}
                >
                  <InvoiceIcon className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton
                aria-label={t("Edit")}
                onClick={() => onEdit(order)}
                disabled={closed}
              >
                <PencilIcon className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => remove.ask(order)}
                disabled={closed}
              >
                <TrashIcon className="h-4 w-4" />
              </DataTableIconActionButton>
            </DataTableRowActions>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 120,
      },
    ],
    [actingId, onEdit, onSendForInvoicing, vehiclesByPublicId, currencyCode, options, remove.ask],
  );

  const table = useReactTable({
    data: repairOrders,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "openedAt", desc: true }],
      columnVisibility: related ? { vehicle: false, licensePlate: false } : {},
      // "All" preselected — pagination kicks in only when the user picks a size.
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
        table={table} filterRequest={filterRequest}
        // An invoiced or cancelled order is not edited any more.
        onRowClick={onEdit}
        rowClickable={(order) => order.status !== "invoiced" && order.status !== "cancelled"}
        summaryLabel={t("Repair Orders")}
        hidePagination={related}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {related ? null : <DataTableToolbar table={table} />}
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(remove.pending)}
        onCancel={remove.cancel}
        title={t("Delete Repair Order")}
        description={t("This action cannot be undone.")}
        itemName={remove.pending?.publicId}
        onConfirm={remove.confirm}
        isLoading={remove.deleting}
      />
    </>
  );
};

export default RepairOrdersTable;
