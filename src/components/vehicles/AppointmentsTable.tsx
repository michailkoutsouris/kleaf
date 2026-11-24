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
import {
  DataTableIconActionButton,
} from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import type { Personnel, StoreCatalogItem } from "@/lib/storage";
import {
  SERVICE_APPOINTMENT_STATUS_VALUES,
} from "@/lib/validation";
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
  APPOINTMENT_TYPE_LABELS,
  formatVehicleDateTime,
  formatVehicleHeadline,
  translateLabel,
} from "./vehicle-ui";

interface AppointmentsTableProps {
  appointments: ServiceAppointmentRecord[];
  vehicles: VehicleRecord[];
  canManage: boolean;
  onEdit: (appointment: ServiceAppointmentRecord) => void;
  onChanged?: () => void;
  personnel?: Personnel[];
  services?: StoreCatalogItem[];
}

const AppointmentsTable = ({
  appointments,
  vehicles,
  canManage,
  onEdit,
  onChanged,
  personnel,
  services,
}: AppointmentsTableProps) => {
  const { toast } = useToast();
  const [pendingDelete, setPendingDelete] =
    useState<ServiceAppointmentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);

  const vehiclesByPublicId = useMemo(() => {
    const map = new Map<string, VehicleRecord>();
    vehicles.forEach((vehicle) => map.set(vehicle.publicId, vehicle));
    return map;
  }, [vehicles]);
  const personnelById = useMemo(
    () => new Map((personnel ?? []).map((person) => [person.id, person])),
    [personnel],
  );
  const servicesById = useMemo(
    () => new Map((services ?? []).map((service) => [service.id, service])),
    [services],
  );
  const staffCentric = personnel !== undefined || services !== undefined;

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

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteServiceAppointment(pendingDelete.publicId, {
        expectedVersion: pendingDelete.version,
      });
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

  const columns = useMemo<ColumnDef<ServiceAppointmentRecord>[]>(
    () => [
      {
        id: "scheduledStart",
        accessorKey: "scheduledStart",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Start Time")} />
        ),
        cell: ({ row }) => formatVehicleDateTime(row.original.scheduledStart),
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
          if (staffCentric) return appointment.customerName ?? "";
          const vehicle = appointment.vehiclePublicId
            ? vehiclesByPublicId.get(appointment.vehiclePublicId)
            : undefined;
          return vehicle ? formatVehicleHeadline(vehicle) : "";
        },
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            label={staffCentric ? t("Customer") : t("Vehicle")}
          />
        ),
        cell: ({ row }) => {
          const appointment = row.original;
          const vehicle = appointment.vehiclePublicId
            ? vehiclesByPublicId.get(appointment.vehiclePublicId)
            : undefined;
          return staffCentric && appointment.customerName ? (
            <DataTableTextStack>
              <DataTablePrimaryText>{appointment.customerName}</DataTablePrimaryText>
              <DataTableSecondaryText>
                {appointment.customerPhone || appointment.customerEmail}
              </DataTableSecondaryText>
            </DataTableTextStack>
          ) : vehicle ? (
            <DataTableTextStack>
              <DataTablePrimaryText>{formatVehicleHeadline(vehicle)}</DataTablePrimaryText>
              {vehicle.licensePlate ? (
                <DataTableSecondaryText>
                  <DataTableCodeText>{vehicle.licensePlate}</DataTableCodeText>
                </DataTableSecondaryText>
              ) : null}
            </DataTableTextStack>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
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
            appointment.servicePublicId
              ? servicesById.get(appointment.servicePublicId)?.customName
              : "",
            appointment.personnelPublicId
              ? personnelById.get(appointment.personnelPublicId)?.fullName
              : "",
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase()
            .includes(term);
        },
        meta: {
          label: staffCentric ? t("Customer") : t("Vehicle"),
          variant: "text",
          placeholder: t("Search..."),
        },
        enableHiding: false,
      },
      {
        id: "type",
        accessorKey: "appointmentType",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            label={staffCentric ? t("Service") : t("Type")}
          />
        ),
        cell: ({ row }) => {
          const appointment = row.original;
          return staffCentric && appointment.servicePublicId
            ? servicesById.get(appointment.servicePublicId)?.customName ??
                appointment.servicePublicId
            : translateLabel(
                APPOINTMENT_TYPE_LABELS,
                appointment.appointmentType,
              );
        },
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
        cell: ({ row }) => {
          const appointment = row.original;
          return (
            <Select
              value={appointment.status}
              onValueChange={(value) =>
                void runStatusChange(
                  appointment,
                  value as ServiceAppointmentStatus,
                )
              }
              disabled={!canManage || actingId === appointment.publicId}
            >
              <SelectTrigger
                className="h-8 w-full max-w-[12rem]"
                aria-label={t("Status")}
              >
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
          options: (Object.keys(APPOINTMENT_STATUS_LABELS) as Array<
            keyof typeof APPOINTMENT_STATUS_LABELS
          >).map((value) => ({
            value,
            label: t(APPOINTMENT_STATUS_LABELS[value]),
          })),
        },
      },
      {
        id: "technician",
        accessorFn: (appointment) =>
          appointment.personnelPublicId
            ? personnelById.get(appointment.personnelPublicId)?.fullName ?? ""
            : appointment.assignedTechnicianName ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            label={staffCentric ? t("Staff member") : t("Technician")}
          />
        ),
        cell: ({ row }) => {
          const appointment = row.original;
          const person = appointment.personnelPublicId
            ? personnelById.get(appointment.personnelPublicId)
            : undefined;
          return (
            person?.preferredName ||
            person?.fullName ||
            appointment.assignedTechnicianName || (
              <DataTablePlaceholder>—</DataTablePlaceholder>
            )
          );
        },
        meta: {
          label: staffCentric ? t("Staff member") : t("Technician"),
        },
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
            <div className="flex items-center justify-end gap-1">
              {!closed &&
              appointment.vehiclePublicId &&
              !appointment.repairOrderPublicId ? (
                <DataTableIconActionButton
                  aria-label={t("Convert to Repair Order")}
                  tone="accent"
                  onClick={() => void runConvert(appointment)}
                  disabled={!canManage || acting}
                >
                  <ArrowRightCircle className="h-4 w-4" />
                </DataTableIconActionButton>
              ) : null}
              <DataTableIconActionButton
                aria-label={t("Edit")}
                onClick={() => onEdit(appointment)}
                disabled={!canManage}
              >
                <Pencil className="h-4 w-4" />
              </DataTableIconActionButton>
              <DataTableIconActionButton
                aria-label={t("Delete")}
                tone="danger"
                onClick={() => setPendingDelete(appointment)}
                disabled={!canManage}
              >
                <Trash2 className="h-4 w-4" />
              </DataTableIconActionButton>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: false,
        size: 128,
      },
    ],
    [
      actingId,
      canManage,
      onEdit,
      personnelById,
      servicesById,
      staffCentric,
      vehiclesByPublicId,
    ],
  );

  const table = useReactTable({
    data: appointments,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "scheduledStart", desc: false }],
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
      <DataTable table={table} summaryLabel={t("appointments")}>
        <DataTableToolbar table={table} />
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
        title={t("Delete Appointment")}
        description={t("This action cannot be undone.")}
        itemName={pendingDelete?.publicId}
        onConfirm={handleConfirmDelete}
        isLoading={deleting}
      />
    </>
  );
};

export default AppointmentsTable;
