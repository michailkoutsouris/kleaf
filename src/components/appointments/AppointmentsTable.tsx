import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { ArrowCircleRightIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { StatusSelect } from "@/components/ui/status-select";
import { useRowDelete } from "@/hooks/use-row-delete";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate } from "@/lib/formats";
import { isScheduleClosure } from "@/lib/appointment-scheduling";
import { staffDisplay } from "@/components/personnel/personnel-ui";
import { t, useLanguage } from "@/lib/i18n";
import type { Personnel } from "@/lib/personnel-storage";
import type { StoreCatalogItem } from "@/lib/catalog-storage";
import {
  convertAppointmentToRepairOrder,
  deleteServiceAppointment,
  updateServiceAppointmentStatus,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
} from "@/lib/appointments-storage";
import type { VehicleRecord } from "@/lib/vehicles-storage";
import { APPOINTMENT_STATUS, APPOINTMENT_TYPE } from "@/components/appointments/appointment-ui";
import { useVehicleLookup, vehicleColumns, vehicleListPreset } from "@/components/vehicles/vehicle-columns";

type Props = {
  appointments: ServiceAppointmentRecord[];
  onEdit: (appointment: ServiceAppointmentRecord) => void;
  /**
   * The Vehicles workshop list: opens on the vehicle, type and technician
   * columns, and offers the conversion to a repair order. The schedule's list
   * opens on contact, service and staff instead; the rest is in Columns.
   */
  workshop?: boolean;
  /** One vehicle's appointments on its own page: no vehicle columns or toolbar. */
  related?: boolean;
  /** The line shown when there are no rows. */
  emptyLabel?: string;
  vehicles?: VehicleRecord[];
  personnel?: Personnel[];
  services?: StoreCatalogItem[];
};

const NONE: never[] = [];

/** THE service appointments table, on the Appointments schedule's list view and in Vehicles. */
export default function AppointmentsTable({
  appointments,
  onEdit,
  workshop = false,
  related = false,
  emptyLabel,
  vehicles = NONE,
  personnel = NONE,
  services = NONE,
}: Props) {
  const language = useLanguage();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<ServiceAppointmentRecord>(
    appointments,
    (appointment) => deleteServiceAppointment(appointment.publicId, { expectedVersion: appointment.version }),
    { name: (appointment) => appointment.customerName || appointment.publicId },
  );
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const personnelById = useMemo(() => new Map(personnel.map((person) => [person.id, person])), [personnel]);
  const servicesById = useMemo(() => new Map(services.map((service) => [service.id, service])), [services]);
  const link = workshop ? toastLinks.vehicleTab("appointments") : toastLinks.appointments();

  const act = async (appointment: ServiceAppointmentRecord, run: () => Promise<unknown>, done: { title: string; description: string }, actions = [link]) => {
    setActingId(appointment.publicId);
    try {
      await run();
      toast({ ...done, actions });
    } catch (error) {
      toast({
        title: t("Couldn't update appointment"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setActingId(null);
    }
  };

  const changeStatus = (appointment: ServiceAppointmentRecord, next: ServiceAppointmentStatus) => {
    if (appointment.status === next) return;
    void act(appointment, () => updateServiceAppointmentStatus(appointment.publicId, appointment.version, next), {
      title: t("Appointment updated"),
      description: t("The appointment status was updated."),
    });
  };

  const convert = (appointment: ServiceAppointmentRecord) =>
    void act(
      appointment,
      () => convertAppointmentToRepairOrder(appointment.publicId, appointment.version),
      { title: t("Converted to Repair Order"), description: t("The appointment is now a repair order.") },
      [toastLinks.vehicleTab("repair-orders")],
    );

  const columns = useMemo<ColumnDef<ServiceAppointmentRecord>[]>(() => {
    const serviceName = (appointment: ServiceAppointmentRecord) =>
      appointment.servicePublicId ? servicesById.get(appointment.servicePublicId)?.customName : undefined;
    const personName = (appointment: ServiceAppointmentRecord) => {
      const person = appointment.personnelPublicId ? personnelById.get(appointment.personnelPublicId) : undefined;
      return person ? staffDisplay(person, language).name : undefined;
    };
    const search = (appointment: ServiceAppointmentRecord) => [
      appointment.publicId,
      appointment.customerName,
      appointment.customerPhone,
      appointment.customerEmail,
      appointment.bayLabel,
      appointment.assignedTechnicianName,
      appointment.notes,
      serviceName(appointment),
      personName(appointment),
    ];
    return [
      {
        id: "scheduledStart",
        accessorKey: "scheduledStart",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Date & time")} />,
        cell: ({ row }) => {
          const date = new Date(row.original.scheduledStart);
          return (
            <DataTableDateText className="text-foreground">
              {Number.isNaN(date.getTime()) ? row.original.scheduledStart : formatDate(date, { dateStyle: "medium", timeStyle: "short" })}
            </DataTableDateText>
          );
        },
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
      // The workshop searches from its Vehicle column; the schedule from Customer.
      ...(workshop ? vehicleColumns<ServiceAppointmentRecord>(vehiclesByPublicId, search) : []),
      {
        id: "customer",
        accessorFn: (appointment) => appointment.customerName ?? "",
        cell: ({ row }) => {
          const appointment = row.original;
          return isScheduleClosure(appointment.source) ? (
            <DataTablePrimaryText>{t("Closure")}</DataTablePrimaryText>
          ) : appointment.customerName ? (
            <DataTablePrimaryText>{appointment.customerName}</DataTablePrimaryText>
          ) : (
            <DataTablePlaceholder />
          );
        },
        meta: workshop
          ? { label: t("Customer") }
          : { label: t("Customer"), variant: "text", placeholder: t("Search appointments"), search },
        enableHiding: workshop,
      },
      {
        id: "contact",
        accessorFn: (appointment) => appointment.customerPhone || appointment.customerEmail || "",
        cell: ({ getValue }) =>
          getValue<string>() ? <DataTableSecondaryText>{getValue<string>()}</DataTableSecondaryText> : <DataTablePlaceholder />,
        meta: { label: t("Contact") },
      },
      {
        id: "service",
        accessorFn: (appointment) => serviceName(appointment) ?? "",
        cell: ({ row }) => {
          const appointment = row.original;
          return isScheduleClosure(appointment.source) ? (
            <DataTableSecondaryText>{appointment.notes || t("Unavailable")}</DataTableSecondaryText>
          ) : (
            serviceName(appointment) || <DataTablePlaceholder />
          );
        },
        meta: { label: t("Service") },
      },
      {
        id: "personnel",
        accessorFn: (appointment) => personName(appointment) ?? "",
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder />,
        meta: { label: t("Staff member") },
      },
      {
        id: "type",
        accessorKey: "appointmentType",
        cell: ({ row }) => APPOINTMENT_TYPE.label(row.original.appointmentType),
        filterFn: arrIncludesExact,
        meta: { label: t("Type"), variant: "multiSelect", options: APPOINTMENT_TYPE.options() },
      },
      {
        id: "status",
        accessorKey: "status",
        cell: ({ row }) => {
          const appointment = row.original;
          return isScheduleClosure(appointment.source) ? (
            <Badge tone="neutral" icon={null}>
              {t("Closure")}
            </Badge>
          ) : (
            <StatusSelect
              label={t("Status")}
              value={appointment.status}
              options={APPOINTMENT_STATUS.options()}
              disabled={actingId === appointment.publicId}
              onChange={(next) => changeStatus(appointment, next)}
            />
          );
        },
        filterFn: arrIncludesExact,
        meta: { label: t("Status"), variant: "multiSelect", options: APPOINTMENT_STATUS.options() },
      },
      {
        id: "technician",
        accessorFn: (appointment) => appointment.assignedTechnicianName ?? "",
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder />,
        meta: { label: t("Technician") },
      },
      rowActionsColumn<ServiceAppointmentRecord>(
        (appointment) => {
          const closed = appointment.status === "completed" || appointment.status === "cancelled" || appointment.status === "no_show";
          return (
            <>
              {/* The one way an appointment becomes a repair order. */}
              {workshop && !closed && appointment.vehicleId && !appointment.repairOrderId ? (
                <IconActionButton
                  aria-label={t("Convert to Repair Order")}
                  onClick={() => convert(appointment)}
                  disabled={actingId === appointment.publicId}
                >
                  <ArrowCircleRightIcon />
                </IconActionButton>
              ) : null}
              <IconActionButton aria-label={t("Edit")} onClick={() => onEdit(appointment)}>
                <PencilIcon />
              </IconActionButton>
              <IconActionButton aria-label={t("Delete")} tone="danger" onClick={() => remove.ask(appointment)}>
                <TrashIcon />
              </IconActionButton>
            </>
          );
        },
        { buttons: workshop ? 3 : 2 },
      ),
    ];
  }, [actingId, language, onEdit, personnelById, remove.ask, servicesById, vehiclesByPublicId, workshop]);

  const preset = vehicleListPreset(
    related,
    workshop ? { contact: false, service: false, personnel: false } : { type: false, technician: false },
  );
  const table = useDataTable({
    data: appointments,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "scheduledStart", desc: false }],
      columnVisibility: preset.columnVisibility,
    },
  });

  return (
    <>
      <DataTable
        table={table}
        onRowClick={onEdit}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={emptyLabel ?? (appointments.length === 0 ? t("No appointments yet") : undefined)}
      >
        {preset.toolbar ? <DataTableToolbar table={table} /> : null}
      </DataTable>
      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(remove.pending && isScheduleClosure(remove.pending.source) ? "Delete closure?" : "Delete Appointment")}
      />
    </>
  );
}
