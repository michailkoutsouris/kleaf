import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableContactLink,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { relatedListPreset } from "@/components/ui/data-table/related";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { ArrowCircleRightIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { StatusSelect } from "@/components/ui/status-select";
import { useRowDelete } from "@/hooks/use-row-delete";
import { toastLinks } from "@/lib/toast-actions";
import { useBusiness } from "@/context/BusinessContext";
import { RECORD_DATE_TIME, formatDate } from "@/lib/formats";
import { staffDisplay } from "@/features/personnel/personnel-ui";
import { t, useLanguage } from "@/lib/i18n";
import type { Personnel } from "@/features/personnel/personnel-storage";
import type { StoreCatalogItem } from "@/features/products-services/catalog-storage";
import {
  convertAppointmentToRepairOrder,
  deleteServiceAppointment,
  updateServiceAppointmentStatus,
  type ServiceAppointmentRecord,
} from "./appointments-storage";
import type { VehicleRecord } from "@/features/vehicles/vehicles-storage";
import { APPOINTMENT_STATUS, APPOINTMENT_TYPE, isWorkshopVisit, startsInDateRange } from "./appointment-ui";
import { APPOINTMENT_MACHINE, UPCOMING_APPOINTMENT_STATUSES } from "@/shared/vocabularies";
import { useVehicleLookup, vehicleColumns, VEHICLE_COLUMNS } from "@/features/vehicles/vehicle-columns";
import { useStatusChange } from "@/hooks/use-status-change";
import { useEventCallback } from "@/hooks/use-event-callback";
import { RECORD_WORDING } from "@/lib/record-wording";

type Props = {
  appointments: ServiceAppointmentRecord[];
  onEdit: (appointment: ServiceAppointmentRecord) => void;
  /**
   * Which columns the list opens on: the Vehicles workshop's (vehicle, type,
   * technician) or the schedule's (contact, service, staff). The rest is in
   * Columns; each row's actions and links follow the row itself.
   */
  view?: "schedule" | "workshop";
  /** One vehicle's appointments on its own page: no vehicle columns or toolbar. */
  related?: boolean;
  /** The line shown when there are no rows. */
  emptyLabel?: string;
  vehicles?: VehicleRecord[];
  personnel?: Personnel[];
  services?: StoreCatalogItem[];
};

const NONE: never[] = [];
const appointmentId = (appointment: ServiceAppointmentRecord) => appointment.publicId;
const appointmentStatus = (appointment: ServiceAppointmentRecord) => appointment.status;

/** A vehicle's upcoming visit that is not yet a repair order. */
const canConvert = (appointment: ServiceAppointmentRecord) =>
  Boolean(appointment.vehicleId) &&
  !appointment.repairOrderId &&
  UPCOMING_APPOINTMENT_STATUSES.includes(appointment.status);

/** THE service appointments table, on the Appointments schedule's list view and in Vehicles. */
export default function AppointmentsTable({
  appointments,
  onEdit,
  view = "schedule",
  related = false,
  emptyLabel,
  vehicles = NONE,
  personnel = NONE,
  services = NONE,
}: Props) {
  const language = useLanguage();
  const { timeZone } = useBusiness();
  const remove = useRowDelete<ServiceAppointmentRecord>(
    appointments,
    (appointment, options) => deleteServiceAppointment(appointment.publicId, { ...options, expectedVersion: appointment.version }),
    { kind: "service_appointment", name: (appointment) => appointment.customerName || appointment.publicId },
  );
  const askDelete = remove.ask;
  const vehiclesByPublicId = useVehicleLookup(vehicles);
  const personnelById = useMemo(() => new Map(personnel.map((person) => [person.id, person])), [personnel]);
  const servicesById = useMemo(() => new Map(services.map((service) => [service.id, service])), [services]);
  const workshop = view === "workshop";

  const { actingId, options: statusOptions, change: changeStatus, act } = useStatusChange({
    machine: APPOINTMENT_MACHINE,
    rowId: appointmentId,
    status: appointmentStatus,
    vocabulary: APPOINTMENT_STATUS,
    save: (appointment, next) => updateServiceAppointmentStatus(appointment.publicId, appointment.version, next),
    saved: (appointment) => ({
      title: t("Appointment updated"),
      description: t("The appointment status was updated."),
      actions: [isWorkshopVisit(appointment) ? toastLinks.vehicleTab("appointments") : toastLinks.appointments()],
    }),
    failed: "Couldn't update appointment",
  });

  const convert = useEventCallback((appointment: ServiceAppointmentRecord) =>
    void act(appointment, () => convertAppointmentToRepairOrder(appointment.publicId, appointment.version), {
      title: t("Converted to repair order"),
      description: t("The appointment is now a repair order."),
      actions: [toastLinks.vehicleTab("repair-orders")],
    }));

  const anyConvertible = appointments.some(canConvert);

  const columns = useMemo<ColumnDef<ServiceAppointmentRecord>[]>(() => {
    const serviceName = (appointment: ServiceAppointmentRecord) =>
      appointment.serviceId ? servicesById.get(appointment.serviceId)?.customName : undefined;
    const personName = (appointment: ServiceAppointmentRecord) => {
      const person = appointment.personnelId ? personnelById.get(appointment.personnelId) : undefined;
      return person ? staffDisplay(person, language).name : undefined;
    };
    const search = (appointment: ServiceAppointmentRecord) => [
      appointment.publicId,
      appointment.customerName,
      appointment.customerPhone,
      appointment.customerEmail,
      appointment.bayLabel,
      appointment.notes,
      serviceName(appointment),
      personName(appointment),
    ];
    const searchPhones = (appointment: ServiceAppointmentRecord) => [appointment.customerPhone];
    return [
      {
        id: "scheduledStart",
        accessorKey: "scheduledStart",
        header: ({ column }) => <DataTableColumnHeader column={column} label={t("Date & time")} />,
        cell: ({ row }) => {
          const date = new Date(row.original.scheduledStart);
          return (
            <DataTableDateText className="text-foreground">
              {Number.isNaN(date.getTime()) ? row.original.scheduledStart : formatDate(date, RECORD_DATE_TIME)}
            </DataTableDateText>
          );
        },
        filterFn: (row, _columnId, value) =>
          startsInDateRange(((value ?? []) as string[])[0], row.original.scheduledStart, timeZone),
        meta: {
          label: t("Date range"),
          headerLabel: t("Date & time"),
          exportValue: (appointment) => {
            const date = new Date(appointment.scheduledStart);
            return Number.isNaN(date.getTime()) ? appointment.scheduledStart : formatDate(date, RECORD_DATE_TIME);
          },
          variant: "select",
          options: [
            { value: "today", label: t("Today") },
            { value: "week", label: t("Next 7 days") },
            { value: "month", label: t("Next 30 days") },
          ],
        },
      },
      // The workshop searches from its Vehicle column; the schedule from Customer.
      ...(workshop ? vehicleColumns<ServiceAppointmentRecord>(vehiclesByPublicId, {
            fields: search,
            phones: searchPhones,
            placeholder: t(RECORD_WORDING.service_appointment.search),
          }) : []),
      {
        id: "customer",
        accessorFn: (appointment) => appointment.customerName ?? "",
        cell: ({ row }) => {
          const appointment = row.original;
          return appointment.customerName ? (
            <DataTablePrimaryText>{appointment.customerName}</DataTablePrimaryText>
          ) : (
            <DataTablePlaceholder />
          );
        },
        meta: workshop
          ? { label: t("Customer") }
          : { label: t("Customer"), variant: "text", placeholder: t(RECORD_WORDING.service_appointment.search), search, searchPhones },
        enableHiding: workshop,
      },
      {
        id: "contact",
        accessorFn: (appointment) => appointment.customerPhone || appointment.customerEmail || "",
        cell: ({ row }) => (
          <DataTableSecondaryText>
            {row.original.customerPhone ? (
              <DataTableContactLink kind="phone" value={row.original.customerPhone} />
            ) : (
              <DataTableContactLink kind="email" value={row.original.customerEmail} />
            )}
          </DataTableSecondaryText>
        ),
        meta: { label: t("Contact") },
      },
      {
        id: "service",
        accessorFn: (appointment) => serviceName(appointment) ?? "",
        cell: ({ row }) => serviceName(row.original) || <DataTablePlaceholder />,
        meta: { label: t("Service") },
      },
      {
        id: "personnel",
        accessorFn: (appointment) => personName(appointment) ?? "",
        cell: ({ getValue }) => getValue<string>() || <DataTablePlaceholder />,
        // The workshop calls the staff member on a visit its technician.
        meta: { label: workshop ? t("Technician") : t("Staff member") },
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
          return (
            <StatusSelect
              label={t("Status")}
              value={appointment.status}
              options={statusOptions(appointment)}
              disabled={actingId === appointment.publicId}
              onChange={(next) => void changeStatus(appointment, next)}
            />
          );
        },
        filterFn: arrIncludesExact,
        meta: { label: t("Status"), variant: "multiSelect", options: APPOINTMENT_STATUS.options() },
      },
      rowActionsColumn<ServiceAppointmentRecord>(
        (appointment) => {
          return (
            <>
              {/* The one way an appointment becomes a repair order. */}
              {canConvert(appointment) ? (
                <IconActionButton
                  aria-label={t("Convert to repair order")}
                  onClick={() => convert(appointment)}
                  disabled={actingId === appointment.publicId}
                >
                  <ArrowCircleRightIcon />
                </IconActionButton>
              ) : null}
              <IconActionButton aria-label={t(RECORD_WORDING.service_appointment.edit)} onClick={() => onEdit(appointment)}>
                <PencilIcon />
              </IconActionButton>
              <IconActionButton aria-label={t(RECORD_WORDING.service_appointment.delete)} tone="danger" onClick={() => askDelete(appointment)}>
                <TrashIcon />
              </IconActionButton>
            </>
          );
        },
        { buttons: anyConvertible ? 3 : 2 },
      ),
    ];
  }, [actingId, anyConvertible, language, onEdit, personnelById, servicesById, timeZone, vehiclesByPublicId, workshop, statusOptions, changeStatus, convert, askDelete]);

  const preset = relatedListPreset(
    related,
    VEHICLE_COLUMNS,
    workshop ? { contact: false, service: false } : { type: false },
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
        {preset.toolbar ? <DataTableToolbar table={table} exportName="appointments" /> : null}
      </DataTable>
      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(RECORD_WORDING.service_appointment.delete)}
      />
    </>
  );
}
