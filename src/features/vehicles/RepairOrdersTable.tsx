import { useCallback, useMemo, useState } from "react";
import { formatDate, formatMoney, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { statusesOutOfReach } from "@/shared/vocabulary";
import { REPAIR_ORDER_MACHINE, REPAIR_ORDER_STATUSES } from "@/shared/vocabularies";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { InvoiceIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableAmountText,
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
} from "@/components/ui/data-table-content";
import { StatusSelect } from "@/components/ui/status-select";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { staffDisplay } from "@/features/personnel/personnel-ui";
import { t, useLanguage } from "@/lib/i18n";
import type { Personnel } from "@/features/personnel/personnel-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  completeRepairOrder,
  deleteRepairOrder,
  updateRepairOrderStatus,
  type RepairOrderRecord,
  type RepairOrderStatus,
  type VehicleRecord,
} from "./vehicles-storage";
import {
  REPAIR_ORDER_STATUS,
} from "./vehicle-ui";
import { useVehicleLookup, vehicleColumns, vehicleSearchFields, vehicleListPreset } from "./vehicle-columns";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { errorToast } from "@/lib/errors";
import { useEventCallback } from "@/hooks/use-event-callback";

interface RepairOrdersTableProps {
  repairOrders: RepairOrderRecord[];
  vehicles: VehicleRecord[];
  onEdit: (order: RepairOrderRecord) => void;
  onSendForInvoicing?: (order: RepairOrderRecord) => void;
  /** One vehicle's orders on its own page: no vehicle columns or toolbar. */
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
  related = false,
  emptyLabel,
  filterRequest,
}: RepairOrdersTableProps) => {
  const language = useLanguage();
  const { currencyCode } = useOrganizationCurrency();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<RepairOrderRecord>(
    repairOrders,
    (order) => deleteRepairOrder(order.publicId),
    { name: (order) => order.publicId },
  );
  const askDelete = remove.ask;
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const { data: staff } = useRpcQuery<Personnel[]>(api.personnel.listPersonnel, {});
  const technicianName = useMemo(() => {
    const names = new Map((staff ?? []).map((person) => [person.id, staffDisplay(person, language).name]));
    return (order: RepairOrderRecord) => (order.technicianId ? names.get(order.technicianId) : undefined);
  }, [staff, language]);

  // Invoicing is its own dialog: without it (a vehicle's page) the status can't be picked here.
  const actionsHere = useMemo(() => (onSendForInvoicing ? ["complete", "invoice"] : ["complete"]), [onSendForInvoicing]);
  const optionsFor = useCallback(
    (from: RepairOrderStatus) =>
      REPAIR_ORDER_STATUS.options(statusesOutOfReach(REPAIR_ORDER_MACHINE, REPAIR_ORDER_STATUSES.values, from, actionsHere)),
    [actionsHere],
  );

  const runStatusChange = useEventCallback(async (
    order: RepairOrderRecord,
    next: RepairOrderStatus,
  ) => {
    if (next === order.status) return;
    setActingId(order.publicId);
    try {
      if (next === "completed") {
        await completeRepairOrder(order.publicId, order.version);
      } else if (next === "invoiced") {
        onSendForInvoicing?.(order);
        return;
      } else {
        await updateRepairOrderStatus(
          order,
          next as Exclude<RepairOrderStatus, "completed" | "invoiced">,
        );
      }
      toast({
        title: t("Changes saved"),
        description: t("Your updates have been saved."),
        actions: [toastLinks.vehicleTab("repair-orders")],
      });
    } catch (error) {
      errorToast(t("Couldn't save changes"), error, "Failed to update item");
    } finally {
      setActingId(null);
    }
  });

  const columns = useDisplayMemo<ColumnDef<RepairOrderRecord>[]>(
    () => [
      {
        id: "order",
        accessorKey: "publicId",
        cell: ({ row }) => <DataTableCodeText>{row.original.publicId}</DataTableCodeText>,
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Repair order"),
          variant: "text",
          placeholder: t("Search"),
          // The order, its notes and its vehicle.
          search: (order) => [
            order.publicId,
            order.complaint,
            order.diagnosis,
            technicianName(order),
            ...vehicleSearchFields(vehiclesByPublicId, order),
          ],
        },
      },
      ...vehicleColumns<RepairOrderRecord>(vehiclesByPublicId),
      {
        id: "complaint",
        accessorFn: (row) => row.complaint ?? "",
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder />,
        enableSorting: false,
        meta: { label: t("Complaint"), truncate: true },
      },
      {
        id: "status",
        accessorKey: "status",
        cell: ({ row }) => (
          <StatusSelect
            label={t("Status")}
            value={row.original.status}
            options={optionsFor(row.original.status)}
            disabled={actingId === row.original.publicId}
            onChange={(next) => void runStatusChange(row.original, next)}
          />
        ),
        filterFn: arrIncludesExact,
        enableSorting: false,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: REPAIR_ORDER_STATUS.options().map(({ value, label }) => ({ value, label })),
        },
      },
      {
        id: "openedAt",
        accessorFn: (row) => row.openedAt ?? "",
        cell: ({ row }) =>
          row.original.openedAt ? (
            <DataTableDateText>{formatDate(row.original.openedAt, RECORD_DATE)}</DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t("Opened") },
      },
      {
        id: "total",
        accessorFn: (row) => row.totalAmount ?? 0,
        cell: ({ row }) => (
          <DataTableAmountText>
            {formatMoney(row.original.totalAmount ?? 0, currencyCode)}
          </DataTableAmountText>
        ),
        meta: { label: t("Total Amount"), align: "right" },
      },
      rowActionsColumn<RepairOrderRecord>(
        (order) => {
          const acting = actingId === order.publicId;
          const closed = order.status === "invoiced" || order.status === "cancelled";
          return (
            <>
              {!closed && onSendForInvoicing ? (
                <IconActionButton
                  aria-label={t("Send for invoicing")}
                  onClick={() => onSendForInvoicing(order)}
                  disabled={acting}
                >
                  <InvoiceIcon />
                </IconActionButton>
              ) : null}
              <IconActionButton aria-label={t("Edit")} onClick={() => onEdit(order)} disabled={closed}>
                <PencilIcon />
              </IconActionButton>
              <IconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => askDelete(order)}
                disabled={closed}
              >
                <TrashIcon />
              </IconActionButton>
            </>
          );
        },
        { buttons: 3 },
      ),
    ],
    [actingId, onEdit, onSendForInvoicing, vehiclesByPublicId, currencyCode, optionsFor, technicianName, runStatusChange, askDelete],
  );

  const preset = vehicleListPreset(related);
  const table = useDataTable({
    data: repairOrders,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "openedAt", desc: true }],
      columnVisibility: preset.columnVisibility,
    },
  });

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        // An invoiced or cancelled order is not edited any more.
        onRowClick={onEdit}
        rowClickable={(order) => order.status !== "invoiced" && order.status !== "cancelled"}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {preset.toolbar ? <DataTableToolbar table={table} /> : null}
      </DataTable>
      <DeleteConfirmDialog {...remove.dialogProps} title={t("Delete Repair Order")} />
    </>
  );
};

export default RepairOrdersTable;
