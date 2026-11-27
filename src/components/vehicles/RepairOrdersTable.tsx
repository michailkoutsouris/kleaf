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
} from "@tanstack/react-table";
import {
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  FileText,
  Invoice,
  PackageCheck,
  Pencil,
  Trash2,
  Wrench,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import {
  TableCell,
  TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  completeRepairOrder,
  deleteRepairOrder,
  updateRepairOrderStatus,
  type RepairOrderRecord,
  type RepairOrderStatus,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import { StatusTimeline } from "./StatusTimeline";
import {
  REPAIR_ORDER_STATUS_LABELS,
  formatVehicleCurrency,
  formatVehicleHeadline,
} from "./vehicle-ui";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

interface RepairOrdersTableProps {
  repairOrders: RepairOrderRecord[];
  vehicles: VehicleRecord[];
  onEdit: (order: RepairOrderRecord) => void;
  onSendForInvoicing?: (order: RepairOrderRecord) => void;
  onChanged?: () => void;
}

const REPAIR_ORDER_STEPS: Array<{
  value: RepairOrderStatus;
  label: string;
  icon: LucideIcon;
}> = [
  { value: "draft", label: REPAIR_ORDER_STATUS_LABELS.draft, icon: FileText },
  {
    value: "estimate",
    label: REPAIR_ORDER_STATUS_LABELS.estimate,
    icon: FileSearch,
  },
  {
    value: "approved",
    label: REPAIR_ORDER_STATUS_LABELS.approved,
    icon: ClipboardCheck,
  },
  {
    value: "in_progress",
    label: REPAIR_ORDER_STATUS_LABELS.in_progress,
    icon: Wrench,
  },
  {
    value: "awaiting_parts",
    label: REPAIR_ORDER_STATUS_LABELS.awaiting_parts,
    icon: PackageCheck,
  },
  {
    value: "completed",
    label: REPAIR_ORDER_STATUS_LABELS.completed,
    icon: CheckCircle2,
  },
  {
    value: "invoiced",
    label: REPAIR_ORDER_STATUS_LABELS.invoiced,
    icon: Invoice,
  },
];

const REPAIR_ORDER_SIDE_STATES: Array<{
  value: RepairOrderStatus;
  label: string;
  tone?: "destructive" | "muted";
  icon?: "x";
}> = [
  {
    value: "cancelled",
    label: REPAIR_ORDER_STATUS_LABELS.cancelled,
    tone: "destructive",
    icon: "x",
  },
];

const RepairOrdersTable = ({
  repairOrders,
  vehicles,
  onEdit,
  onSendForInvoicing,
  onChanged,
}: RepairOrdersTableProps) => {
  const { currencyCode } = useOrganizationCurrency();
  const { toast } = useToast();
  const [pendingDelete, setPendingDelete] =
    useState<RepairOrderRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const vehiclesByPublicId = useMemo(() => {
    const map = new Map<string, VehicleRecord>();
    vehicles.forEach((vehicle) => map.set(vehicle.publicId, vehicle));
    return map;
  }, [vehicles]);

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

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteRepairOrder(pendingDelete.publicId);
      toast({
        title: t("Deleted"),
        description: t("The item has been removed."),
      });
      onChanged?.();
      setPendingDelete(null);
    } catch (error) {
      toast({
        title: t("Couldn't delete"),
        description:
          error instanceof Error ? error.message : t("Failed to delete"),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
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
        cell: ({ row }) => (
          <DataTableTextStack>
            <DataTableCodeText>{row.original.publicId}</DataTableCodeText>
            {row.original.complaint ? (
              <DataTableSecondaryText>
                {row.original.complaint}
              </DataTableSecondaryText>
            ) : null}
          </DataTableTextStack>
        ),
        // The toolbar's text filter replicates the previous multi-field search.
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
        cell: ({ row }) => {
          const vehicle = row.original.vehiclePublicId
            ? vehiclesByPublicId.get(row.original.vehiclePublicId)
            : undefined;
          return vehicle ? (
            <DataTableTextStack>
              <DataTablePrimaryText>
                {formatVehicleHeadline(vehicle)}
              </DataTablePrimaryText>
              {vehicle.licensePlate ? (
                <DataTableSecondaryText>
                  <DataTableCodeText>
                    {vehicle.licensePlate}
                  </DataTableCodeText>
                </DataTableSecondaryText>
              ) : null}
            </DataTableTextStack>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        enableSorting: false,
        meta: { label: t("Vehicle") },
      },
      {
        // Filter-only column: status lives on the per-row timeline, so the
        // column stays hidden (initialState) and out of the Columns menu
        // (enableHiding), but keeps its faceted filter in the toolbar.
        id: "status",
        accessorKey: "status",
        filterFn: arrIncludesExact,
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: (Object.keys(REPAIR_ORDER_STATUS_LABELS) as Array<
            keyof typeof REPAIR_ORDER_STATUS_LABELS
          >).map((value) => ({
            value,
            label: t(REPAIR_ORDER_STATUS_LABELS[value]),
          })),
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
            <DataTableDateText>{row.original.openedAt}</DataTableDateText>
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
            // Always-visible action buttons — never a dots menu.
            <div className="flex items-center justify-end gap-1">
              {!closed ? (
                <DataTableIconActionButton
                  aria-label={t("Send for invoicing")}
                  tone="accent"
                  onClick={() => onSendForInvoicing?.(order)}
                  disabled={acting}
                >
                  <Invoice className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton
                aria-label={t("Edit")}
                onClick={() => onEdit(order)}
                disabled={closed}
              >
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => setPendingDelete(order)}
                disabled={closed}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 120,
      },
    ],
    [actingId, onEdit, onSendForInvoicing, vehiclesByPublicId, currencyCode],
  );

  const table = useReactTable({
    data: repairOrders,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "openedAt", desc: true }],
      columnVisibility: { status: false },
      // "All" preselected — pagination kicks in only when the user picks a size.
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
      // Actions stay visible while the table scrolls horizontally.
      // No sticky actions column here: every row is followed by a
      // full-width status-timeline sub-row, which has no pinned cell of its
      // own — on horizontal overflow the timeline would slide visibly
      // beneath the floating actions buttons.
    },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
    getPaginationRowModel: getPaginationRowModel(),
  });

  if (repairOrders.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="vehicles" className="h-10 w-10" />}
        title={t("No repair orders match your filters")}
        description={t(
          "Try adjusting your search or filters to find what you need.",
        )}
      />
    );
  }

  return (
    <>
      <DataTable
        table={table}
        summaryLabel={t("Repair Orders")}
        rowClassName="!border-b-0"
        renderSubRow={(order, visibleColumnCount) => {
          const acting = actingId === order.publicId;
          return (
            <TableRow
              key={`${order.publicId}-timeline`}
              className="hover:bg-transparent"
            >
              <TableCell colSpan={visibleColumnCount} className="pt-0">
                <StatusTimeline<RepairOrderStatus>
                  steps={REPAIR_ORDER_STEPS}
                  current={order.status}
                  sideStates={REPAIR_ORDER_SIDE_STATES}
                  disabled={acting}
                  onSelect={(next) => void runStatusChange(order, next)}
                />
              </TableCell>
            </TableRow>
          );
        }}
      >
        <DataTableToolbar table={table} />
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        title={t("Delete Repair Order")}
        description={t("This action cannot be undone.")}
        itemName={pendingDelete?.publicId}
        onConfirm={handleConfirmDelete}
        isLoading={deleting}
      />
    </>
  );
};

export default RepairOrdersTable;
