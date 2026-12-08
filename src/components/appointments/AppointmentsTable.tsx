import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { DataTableIconActionButton, rowActionsColumn } from "@/components/ui/data-table-actions";
import {
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate } from "@/lib/formats";
import { isScheduleClosure } from "@/lib/appointment-scheduling";
import { t, useLanguage } from "@/lib/i18n";
import type { Personnel, StoreCatalogItem } from "@/lib/storage";
import {
  deleteServiceAppointment,
  updateServiceAppointmentStatus,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
} from "@/lib/appointments-storage";
import { APPOINTMENT_STATUS } from "@/components/appointments/appointment-ui";
import { StatusSelect } from "@/components/ui/status-select";

type Props = {
  appointments: ServiceAppointmentRecord[];
  personnel: Personnel[];
  services: StoreCatalogItem[];
  onEdit: (appointment: ServiceAppointmentRecord) => void;
};

function formatDateTime(value: string, language: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return formatDate(date, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function AppointmentsTable({
  appointments,
  personnel,
  services,
  onEdit,
}: Props) {
  const language = useLanguage();
  const { toast } = useToast();
  const [actingId, setActingId] = useState<string | null>(null);
  const remove = useRowDelete<ServiceAppointmentRecord>(
    appointments,
    (appointment) => deleteServiceAppointment(appointment.publicId, { expectedVersion: appointment.version }),
    { name: (appointment) => appointment.customerName || appointment.publicId },
  );

  const personnelById = useMemo(
    () => new Map(personnel.map((person) => [person.id, person])),
    [personnel],
  );
  const servicesById = useMemo(
    () => new Map(services.map((service) => [service.id, service])),
    [services],
  );

  const changeStatus = async (
    appointment: ServiceAppointmentRecord,
    next: ServiceAppointmentStatus,
  ) => {
    if (appointment.status === next) return;
    setActingId(appointment.publicId);
    try {
      await updateServiceAppointmentStatus(appointment.publicId, next, {
        expectedVersion: appointment.version,
      });
      toast({
        title: t("Appointment updated"),
        description: t("The appointment status was updated."),
        actions: [toastLinks.appointments()],
      });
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

  const columns = useMemo<ColumnDef<ServiceAppointmentRecord>[]>(
    () => [
      {
        id: "scheduledStart",
        accessorKey: "scheduledStart",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Date & time")} />
        ),
        cell: ({ row }) =>
          formatDateTime(row.original.scheduledStart, language),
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
        meta: {
          label: t("Customer"),
          variant: "text",
          placeholder: t("Search appointments"),
          search: (appointment) => [
            appointment.publicId,
            appointment.customerName,
            appointment.customerPhone,
            appointment.customerEmail,
            appointment.bayLabel,
            appointment.notes,
            appointment.servicePublicId ? servicesById.get(appointment.servicePublicId)?.customName : undefined,
            appointment.personnelPublicId ? personnelById.get(appointment.personnelPublicId)?.fullName : undefined,
          ],
        },
        enableHiding: false,
      },
      {
        id: "contact",
        accessorFn: (appointment) => appointment.customerPhone || appointment.customerEmail || "",
        cell: ({ row }) => {
          const contact = row.original.customerPhone || row.original.customerEmail;
          return contact ? (
            <DataTableSecondaryText>{contact}</DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder />
          );
        },
        meta: { label: t("Contact") },
      },
      {
        id: "service",
        accessorFn: (appointment) =>
          servicesById.get(appointment.servicePublicId ?? "")?.customName ?? "",
        cell: ({ row }) => {
          const appointment = row.original;
          const service = appointment.servicePublicId
            ? servicesById.get(appointment.servicePublicId)
            : undefined;
          return isScheduleClosure(appointment.source) ? (
            <DataTableSecondaryText>
              {appointment.notes || t("Unavailable")}
            </DataTableSecondaryText>
          ) : service?.customName ? (
            service.customName
          ) : (
            <DataTablePlaceholder />
          );
        },
        meta: { label: t("Service") },
      },
      {
        id: "personnel",
        accessorFn: (appointment) =>
          personnelById.get(appointment.personnelPublicId ?? "")?.fullName ?? "",
        cell: ({ row }) => {
          const person = personnelById.get(row.original.personnelPublicId ?? "");
          return (
            person?.preferredName ||
            person?.fullName || <DataTablePlaceholder />
          );
        },
        meta: { label: t("Staff member") },
      },
      {
        id: "status",
        accessorKey: "status",
        cell: ({ row }) => {
          const appointment = row.original;
          return isScheduleClosure(appointment.source) ? (
            <Badge tone="neutral" icon={null}>{t("Closure")}</Badge>
          ) : (
            <StatusSelect
              label={t("Status")}
              value={appointment.status}
              options={APPOINTMENT_STATUS.options()}
              disabled={actingId === appointment.publicId}
              onChange={(next) => void changeStatus(appointment, next)}
            />
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: APPOINTMENT_STATUS.options(),
        },
      },
      rowActionsColumn<ServiceAppointmentRecord>(
        (row) => (
          <>
            <DataTableIconActionButton
              aria-label={t("Edit")}
              onClick={() => onEdit(row)}
            >
              <PencilIcon />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              aria-label={t("Delete")}
              tone="danger"
              onClick={() => remove.ask(row)}
            >
              <TrashIcon />
            </DataTableIconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    ],
    [
      actingId,
      language,
      onEdit,
      personnelById,
      remove.ask,
      servicesById,
    ],
  );

  const table = useDataTable({
    data: appointments,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "scheduledStart", desc: false }],
    },
  });

  return (
    <>
      <DataTable
        table={table}
        onRowClick={onEdit}
        summaryLabel={t("appointments")}
        pendingRowIds={remove.pendingRowIds}
        emptyContent={
          appointments.length === 0
            ? t("No appointments yet")
            : undefined
        }
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        {...remove.dialogProps}
        title={t(remove.pending && isScheduleClosure(remove.pending.source) ? "Delete closure?" : "Delete Appointment")}
      />
    </>
  );
}
