import type { TileFilters } from "@/components/ui/data-table/tile-filters";
import { useMemo, useState } from "react";
import RepairOrderInvoiceDialog from "./RepairOrderInvoiceDialog";
import { RepairOrderPrintDialog } from "./RepairOrderPrintDialog";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { formatDate, formatMoney, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { CLOSED_REPAIR_ORDER_STATUSES, OPEN_REPAIR_ORDER_STATUSES, REPAIR_ORDER_MACHINE } from "@/shared/vocabularies";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { CheckCircleIcon, InvoiceIcon, PencilIcon, PrinterIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { FilesButton } from "@/components/files/RecordFiles";
import { relatedListPreset } from "@/components/ui/data-table/related";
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
import { toastLinks } from "@/lib/toast-actions";
import { staffDisplay } from "@/features/personnel/personnel-ui";
import { t, useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  completeRepairOrder,
  deleteRepairOrder,
  updateRepairOrderStatus,
  type RepairOrderRecord,
  type VehicleRecord,
} from "./vehicles-storage";
import {
  REPAIR_ORDER_STATUS,
} from "./vehicle-ui";
import { useVehicleLookup, vehicleColumns, vehicleSearchFields, VEHICLE_COLUMNS } from "./vehicle-columns";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { useStatusChange } from "@/hooks/use-status-change";
import { RECORD_WORDING } from "@/lib/record-wording";

const orderId = (order: RepairOrderRecord) => order.publicId;
const orderStatus = (order: RepairOrderRecord) => order.status;

/** The filters a metric tile opens this table with (useTileFilters). */
export const REPAIR_ORDER_FILTERS = {
  open: [{ id: "status", value: [...OPEN_REPAIR_ORDER_STATUSES] }],
} satisfies Record<string, TileFilters>;

interface RepairOrdersTableProps {
  repairOrders: RepairOrderRecord[];
  vehicles: VehicleRecord[];
  onEdit: (order: RepairOrderRecord) => void;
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
  related = false,
  emptyLabel,
  filterRequest,
}: RepairOrdersTableProps) => {
  const language = useLanguage();
  const { currencyCode } = useBusinessCurrency();
  const remove = useRowDelete<RepairOrderRecord>(
    repairOrders,
    (order, options) => deleteRepairOrder(order.publicId, options),
    { kind: "repair_order", name: (order) => order.publicId },
  );
  const askDelete = remove.ask;
  const invoiceDialog = useDialogTarget<RepairOrderRecord>();
  const { openEdit: sendForInvoicing } = invoiceDialog;
  const [printing, setPrinting] = useState<RepairOrderRecord | null>(null);
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const { data: staff } = useRpcQuery(api.personnel.listPersonnel, {});
  const technicianName = useMemo(() => {
    const names = new Map((staff ?? []).map((person) => [person.id, staffDisplay(person, language).name]));
    return (order: RepairOrderRecord) => (order.technicianId ? names.get(order.technicianId) : undefined);
  }, [staff, language]);

  // The status menu makes plain moves only: completing (takes the parts from
  // stock) and invoicing (its own dialog) are the row's buttons.
  const { actingId, options: optionsFor, change: runStatusChange, act } = useStatusChange({
    rowId: orderId,
    status: orderStatus,
    vocabulary: REPAIR_ORDER_STATUS,
    machine: REPAIR_ORDER_MACHINE,
    save: (order, next) => updateRepairOrderStatus(order, next),
    saved: () => ({
      title: t("Changes saved"),
      description: t("Your updates have been saved."),
      actions: [toastLinks.vehicleTab("repair-orders")],
    }),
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
          placeholder: t(RECORD_WORDING.repair_order.search),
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
            options={optionsFor(row.original)}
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
            {formatMoney(row.original.totalAmount ?? 0, row.original.currency ?? currencyCode)}
          </DataTableAmountText>
        ),
        meta: { label: t("Total amount"), align: "right", money: true },
      },
      rowActionsColumn<RepairOrderRecord>(
        (order) => {
          const acting = actingId === order.publicId;
          const closed = CLOSED_REPAIR_ORDER_STATUSES.includes(order.status);
          const open = OPEN_REPAIR_ORDER_STATUSES.includes(order.status);
          return (
            <>
              {open ? (
                <IconActionButton
                  aria-label={t("Complete repair order")}
                  onClick={() => void act(order, () => completeRepairOrder(order.publicId, order.version))}
                  disabled={acting}
                >
                  <CheckCircleIcon />
                </IconActionButton>
              ) : null}
              {closed ? (
                <FilesButton recordId={order.publicId} />
              ) : (
                <IconActionButton
                  aria-label={t("Send for invoicing")}
                  onClick={() => sendForInvoicing(order)}
                  disabled={acting}
                >
                  <InvoiceIcon />
                </IconActionButton>
              )}
              {open ? (
                <IconActionButton aria-label={t("Print repair order")} onClick={() => setPrinting(order)}>
                  <PrinterIcon />
                </IconActionButton>
              ) : null}
              <IconActionButton aria-label={t(RECORD_WORDING.repair_order.edit)} onClick={() => onEdit(order)} disabled={closed}>
                <PencilIcon />
              </IconActionButton>
              <IconActionButton
                aria-label={t(RECORD_WORDING.repair_order.delete)}
                tone="danger"
                onClick={() => askDelete(order)}
                disabled={closed}
              >
                <TrashIcon />
              </IconActionButton>
            </>
          );
        },
        { buttons: 5 },
      ),
    ],
    [actingId, act, onEdit, sendForInvoicing, vehiclesByPublicId, currencyCode, optionsFor, technicianName, runStatusChange, askDelete],
  );

  const preset = relatedListPreset(related, VEHICLE_COLUMNS);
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
        {preset.toolbar ? <DataTableToolbar table={table} exportName="repair-orders" /> : null}
      </DataTable>
      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.repair_order.delete)} />
      {/* Mounted from the first invoicing on: the draft reads the business's invoice settings. */}
      {invoiceDialog.record ? (
        <RepairOrderInvoiceDialog open={invoiceDialog.open} onClose={invoiceDialog.close} order={invoiceDialog.record} />
      ) : null}
      {printing ? (
        <RepairOrderPrintDialog order={printing} vehicle={vehiclesByPublicId.get(printing.vehicleId)} onClose={() => setPrinting(null)} />
      ) : null}
    </>
  );
};

export default RepairOrdersTable;
