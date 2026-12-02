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
import { ArrowRightCircle, Pencil, Trash2 } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { StatusSelect } from "@/components/ui/status-select";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  convertAppointmentToRepairOrder,
  deleteServiceAppointment,
  updateServiceAppointmentStatus,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_STATUS_TONES,
  APPOINTMENT_TYPE_LABELS,
  formatVehicleDateTime,
  formatVehicleHeadline,
  statusOptions,
  translateLabel,
} from "./vehicle-ui";
import { useRowDelete } from "./use-row-delete";

interface AppointmentsTableProps {
  appointments: ServiceAppointmentRecord[];
  vehicles: VehicleRecord[];
  onEdit: (appointment: ServiceAppointmentRecord) => void;
  onChanged?: () => void;
  /** One vehicle's appointments on its own page: no vehicle columns, toolbar or pager. */
  related?: boolean;
  /** The line shown when there are no rows (a related list). */
  emptyLabel?: string;
}

const AppointmentsTable = ({
  appointments,
  vehicles,
  onEdit,
  onChanged,
  related = false,
  emptyLabel,
}: AppointmentsTableProps) => {
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<ServiceAppointmentRecord>(
    (appointment) => deleteServiceAppointment(appointment.publicId, { expectedVersion: appointment.version }),
    onChanged,
  );

  const vehiclesByPublicId = useMemo(() => {
    const map = new Map<string, VehicleRecord>();
    vehicles.forEach((vehicle) => map.set(vehicle.publicId, vehicle));
    return map;
  }, [vehicles]);
  const options = useMemo(() => statusOptions(APPOINTMENT_STATUS_LABELS, APPOINTMENT_STATUS_TONES), []);

  const runStatusChange = async (
    appointment: ServiceAppointmentRecord,
    next: ServiceAppointmentStatus,
  ) => {
    if (next === appointment.status) return;
    setActingId(appointment.publicId);
    try {
      await updateServiceAppointmentStatus(appointment.publicId, next, {
        expectedVersion: appointment.version,
      });
      toast({
        title: t("Changes saved"),
        description: t("Your updates have been saved."),
        actions: [toastLinks.vehicleTab("appointments")],
      });
      onChanged?.();
    } catch (error) {
      toast({
        title: t("Couldn't update"),
        description:
          error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setActingId(null);
    }
  };

  const runConvert = async (appointment: ServiceAppointmentRecord) => {
    setActingId(appointment.publicId);
    try {
      await convertAppointmentToRepairOrder(appointment.publicId);
      toast({
        title: t("Converted to Repair Order"),
        description: t("The appointment is now a repair order."),
        actions: [toastLinks.vehicleTab("repair-orders")],
      });
      onChanged?.();
    } catch (error) {
      toast({
        title: t("Couldn't update"),
        description:
          error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setActingId(null);
    }
  };

  const columns = useMemo<ColumnDef<ServiceAppointmentRecord>[]>(
    () => [
      {
        id: "scheduledStart",
        accessorKey: "scheduledStart",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Start Time")} />
        ),
        cell: ({ row }) => (
          <DataTableDateText className="text-foreground">
            {formatVehicleDateTime(row.original.scheduledStart)}
          </DataTableDateText>
        ),
        filterFn: (row, _columnId, value) => {
          const [range] = (value ?? []) as string[];
          if (!range) return true;
          const start = new Date();
          start.setHours(0, 0, 0, 0);
          const end = new Date(start);
          if (range === "today") end.setDate(end.getDate() + 1);
          if (range === "week") end.setDate(end.getDate() + 7);
          if (range === "month") end.setMonth(end.getMonth() + 1);
          const scheduled = new Date(row.original.scheduledStart);
          return scheduled >= start && scheduled < end;
        },
        meta: {
          label: t("Date range"),
          variant: "select",
          options: [
            { value: "today", label: t("Today") },
            { value: "week", label: t("Next 7 days") },
            { value: "month", label: t("Next 30 days") },
          ],
        },
      },
      {
        id: "subject",
        accessorFn: (appointment) => {
          const vehicle = appointment.vehiclePublicId
            ? vehiclesByPublicId.get(appointment.vehiclePublicId)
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
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const appointment = row.original;
          const vehicle = appointment.vehiclePublicId
            ? vehiclesByPublicId.get(appointment.vehiclePublicId)
            : undefined;
          return [
            appointment.publicId,
            appointment.bayLabel,
            appointment.assignedTechnicianName,
            appointment.notes,
            vehicle ? formatVehicleHeadline(vehicle) : "",
            vehicle?.licensePlate,
            appointment.customerName,
            appointment.customerPhone,
            appointment.customerEmail,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(term);
        },
        meta: {
          label: t("Vehicle"),
          variant: "text",
          placeholder: t("Search..."),
        },
        enableHiding: false,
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
        id: "customer",
        accessorFn: (row) => row.customerName ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder>—</DataTablePlaceholder>,
        meta: { label: t("Customer") },
      },
      {
        id: "type",
        accessorKey: "appointmentType",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Type")} />
        ),
        cell: ({ row }) => translateLabel(APPOINTMENT_TYPE_LABELS, row.original.appointmentType),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Type"),
          variant: "multiSelect",
          options: (Object.keys(APPOINTMENT_TYPE_LABELS) as Array<
            keyof typeof APPOINTMENT_TYPE_LABELS
          >).map((value) => ({
            value,
            label: t(APPOINTMENT_TYPE_LABELS[value]),
          })),
        },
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
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: options.map(({ value, label }) => ({ value, label })),
        },
      },
      {
        id: "technician",
        accessorFn: (appointment) => appointment.assignedTechnicianName ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Technician")} />
        ),
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder>—</DataTablePlaceholder>,
        meta: { label: t("Technician") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => {
          const appointment = row.original;
          const closed =
            appointment.status === "completed" ||
            appointment.status === "cancelled" ||
            appointment.status === "no_show";
          const acting = actingId === appointment.publicId;
          return (
            <DataTableRowActions>
              {/* The one way an appointment becomes a repair order. */}
              {!closed &&
              appointment.vehiclePublicId &&
              !appointment.repairOrderPublicId ? (
                <DataTableIconActionButton
                  aria-label={t("Convert to Repair Order")}
                  tone="accent"
                  onClick={() => void runConvert(appointment)}
                  disabled={acting}
                >
                  <ArrowRightCircle className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton
                aria-label={t("Edit")}
                onClick={() => onEdit(appointment)}
              >
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => remove.ask(appointment)}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </DataTableRowActions>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 128,
      },
    ],
    [actingId, onEdit, options, remove.ask, vehiclesByPublicId],
  );

  const table = useReactTable({
    data: appointments,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "scheduledStart", desc: false }],
      columnVisibility: related ? { subject: false, licensePlate: false } : {},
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
        table={table}
        wide={!related}
        summaryLabel={t("appointments")}
        hidePagination={related}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel}
      >
        {related ? null : <DataTableToolbar table={table} />}
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(remove.pending)}
        onCancel={remove.cancel}
        title={t("Delete Appointment")}
        description={t("This action cannot be undone.")}
        itemName={remove.pending?.publicId}
        onConfirm={remove.confirm}
        isLoading={remove.deleting}
      />
    </>
  );
};

export default AppointmentsTable;
