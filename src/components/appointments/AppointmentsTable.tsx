import { useEffect, useMemo, useState } from "react";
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

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import {
  DataTableIconActionButton,
  DataTableRowActions,
} from "@/components/ui/data-table-actions";
import {
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate } from "@/lib/formats";
import { isScheduleClosure } from "@/lib/appointment-scheduling";
import { t, useLanguage } from "@/lib/i18n";
import type { Personnel, StoreCatalogItem } from "@/lib/storage";
import { SERVICE_APPOINTMENT_STATUS_VALUES } from "@/lib/validation";
import {
  deleteServiceAppointment,
  updateServiceAppointmentStatus,
  type ServiceAppointmentRecord,
  type ServiceAppointmentStatus,
} from "@/lib/appointments-storage";
import { APPOINTMENT_STATUS_LABELS } from "@/components/appointments/appointment-ui";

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
  const [pendingDelete, setPendingDelete] =
    useState<ServiceAppointmentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  // The row being deleted steps back at once and stays so until the list is
  // read again without it; a refusal brings it back.
  const [pendingRowIds, setPendingRowIds] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setPendingRowIds(new Set()), [appointments]);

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

  const remove = async () => {
    if (!pendingDelete) return;
    const isClosure = isScheduleClosure(pendingDelete.source);
    setDeleting(true);
    setPendingRowIds(new Set([pendingDelete.publicId]));
    try {
      await deleteServiceAppointment(pendingDelete.publicId, {
        expectedVersion: pendingDelete.version,
      });
      toast({
        title: t(isClosure ? "Closure deleted" : "Appointment deleted"),
        description: t(
          isClosure
            ? "The closure was removed from the schedule."
            : "The appointment was removed from the schedule.",
        ),
        actions: [toastLinks.history()],
      });
      setPendingDelete(null);
    } catch (error) {
      setPendingRowIds(new Set());
      toast({
        title: t("Couldn't delete appointment"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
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
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ row }) => {
          const appointment = row.original;
          return isScheduleClosure(appointment.source) ? (
            <DataTablePrimaryText>{t("Closure")}</DataTablePrimaryText>
          ) : appointment.customerName ? (
            <DataTablePrimaryText>{appointment.customerName}</DataTablePrimaryText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLocaleLowerCase();
          if (!term) return true;
          const appointment = row.original;
          const service = appointment.servicePublicId
            ? servicesById.get(appointment.servicePublicId)
            : undefined;
          const staff = appointment.personnelPublicId
            ? personnelById.get(appointment.personnelPublicId)
            : undefined;
          return [
            appointment.publicId,
            appointment.customerName,
            appointment.customerPhone,
            appointment.customerEmail,
            appointment.bayLabel,
            appointment.notes,
            service?.customName,
            staff?.fullName,
          ]
            .filter(Boolean)
            .join(" ")
            .toLocaleLowerCase()
            .includes(term);
        },
        meta: {
          label: t("Customer"),
          variant: "text",
          placeholder: t("Search appointments"),
        },
        enableHiding: false,
      },
      {
        id: "contact",
        accessorFn: (appointment) => appointment.customerPhone || appointment.customerEmail || "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Contact")} />
        ),
        cell: ({ row }) => {
          const contact = row.original.customerPhone || row.original.customerEmail;
          return contact ? (
            <DataTableSecondaryText>{contact}</DataTableSecondaryText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        meta: { label: t("Contact") },
      },
      {
        id: "service",
        accessorFn: (appointment) =>
          servicesById.get(appointment.servicePublicId ?? "")?.customName ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Service")} />
        ),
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
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        meta: { label: t("Service") },
      },
      {
        id: "personnel",
        accessorFn: (appointment) =>
          personnelById.get(appointment.personnelPublicId ?? "")?.fullName ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Staff member")} />
        ),
        cell: ({ row }) => {
          const person = personnelById.get(row.original.personnelPublicId ?? "");
          return (
            person?.preferredName ||
            person?.fullName || <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        meta: { label: t("Staff member") },
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Status")} />
        ),
        cell: ({ row }) => {
          const appointment = row.original;
          return isScheduleClosure(appointment.source) ? (
            <Badge variant="secondary" icon={null}>{t("Closure")}</Badge>
          ) : (
            <Select
              value={appointment.status}
              onValueChange={(value) =>
                void changeStatus(appointment, value as ServiceAppointmentStatus)
              }
              disabled={actingId === appointment.publicId}
            >
              <SelectTrigger className="h-7 w-full max-w-[11rem]" aria-label={t("Status")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SERVICE_APPOINTMENT_STATUS_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(APPOINTMENT_STATUS_LABELS[value])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        },
        filterFn: arrIncludesExact,
        meta: {
          label: t("Status"),
          variant: "multiSelect",
          options: SERVICE_APPOINTMENT_STATUS_VALUES.map((value) => ({
            value,
            label: t(APPOINTMENT_STATUS_LABELS[value]),
          })),
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => (
          <DataTableRowActions>
            <DataTableIconActionButton
              aria-label={t("Edit")}
              onClick={() => onEdit(row.original)}
            >
              <PencilIcon className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              aria-label={t("Delete")}
              tone="danger"
              onClick={() => setPendingDelete(row.original)}
            >
              <TrashIcon className="h-4 w-4" />
            </DataTableIconActionButton>
          </DataTableRowActions>
        ),
        enableSorting: false,
        enableHiding: false,
        size: 88,
      },
    ],
    [
      actingId,
      language,
      onEdit,
      personnelById,
      servicesById,
    ],
  );

  const table = useReactTable({
    data: appointments,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "scheduledStart", desc: false }],
      pagination: { pageIndex: 0, pageSize: DEFAULT_TABLE_PAGE_SIZE },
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
        onRowClick={onEdit}
        summaryLabel={t("appointments")}
        pendingRowIds={pendingRowIds}
        emptyContent={
          appointments.length === 0
            ? t("No appointments yet")
            : undefined
        }
      >
        <DataTableToolbar table={table} />
      </DataTable>

      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        title={t(
          pendingDelete && isScheduleClosure(pendingDelete.source)
            ? "Delete closure?"
            : "Delete Appointment",
        )}
        description={t("This action cannot be undone.")}
        itemName={pendingDelete?.customerName || pendingDelete?.publicId}
        onConfirm={remove}
        isLoading={deleting}
      />
    </>
  );
}
