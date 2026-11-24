import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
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
import { Pencil, Trash2 } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
  DataTableSecondaryText,
  DataTableTextStack,
} from "@/components/ui/data-table-content";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  deleteVehicle,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import {
  VEHICLE_FUEL_LABELS,
  VEHICLE_OWNERSHIP_LABELS,
  formatVehicleDate,
  formatVehicleHeadline,
  translateLabel,
} from "./vehicle-ui";
import type { Customer } from "@/lib/storage";

interface VehiclesTableProps {
  vehicles: VehicleRecord[];
  customers: Customer[];
  canManage: boolean;
  onEdit: (vehicle: VehicleRecord) => void;
  onChanged?: () => void;
}

const VehiclesTable = ({
  vehicles,
  customers,
  canManage,
  onEdit,
  onChanged,
}: VehiclesTableProps) => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [pendingDelete, setPendingDelete] = useState<VehicleRecord | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  const customerByPublicId = useMemo(() => {
    const map = new Map<string, Customer>();
    customers.forEach((customer) => map.set(customer.id, customer));
    return map;
  }, [customers]);

  const handleConfirmDelete = async ({ cascade }: { cascade: boolean }) => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await deleteVehicle(pendingDelete.publicId, cascade);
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

  const columns = useMemo<ColumnDef<VehicleRecord>[]>(
    () => [
      {
        id: "vehicle",
        accessorFn: (row) => formatVehicleHeadline(row),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Vehicle")} />
        ),
        cell: ({ row }) => (
          <DataTableTextStack>
            <DataTablePrimaryText>
              {formatVehicleHeadline(row.original) || "—"}
            </DataTablePrimaryText>
            <DataTableSecondaryText>
              {row.original.licensePlate ? (
                <DataTableCodeText>
                  {row.original.licensePlate}
                </DataTableCodeText>
              ) : null}
              {row.original.vin ? ` · VIN ${row.original.vin}` : ""}
            </DataTableSecondaryText>
          </DataTableTextStack>
        ),
        sortingFn: (a, b) =>
          formatVehicleHeadline(a.original).localeCompare(
            formatVehicleHeadline(b.original),
          ),
        // The toolbar's text filter replicates the previous multi-field search.
        filterFn: (row, _columnId, value) => {
          const term = String(value ?? "").trim().toLowerCase();
          if (!term) return true;
          const vehicle = row.original;
          const haystack = [
            vehicle.make,
            vehicle.model,
            vehicle.licensePlate,
            vehicle.vin,
            vehicle.color,
            String(vehicle.year ?? ""),
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return haystack.includes(term);
        },
        meta: {
          label: t("Vehicle"),
          variant: "text",
          placeholder: t("Search..."),
        },
        enableHiding: false,
      },
      {
        id: "ownership",
        accessorKey: "ownership",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Ownership")} />
        ),
        cell: ({ row }) =>
          translateLabel(VEHICLE_OWNERSHIP_LABELS, row.original.ownership),
        sortingFn: (a, b) =>
          a.original.ownership.localeCompare(b.original.ownership),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Ownership"),
          variant: "multiSelect",
          options: (Object.keys(VEHICLE_OWNERSHIP_LABELS) as Array<
            keyof typeof VEHICLE_OWNERSHIP_LABELS
          >).map((value) => ({
            value,
            label: t(VEHICLE_OWNERSHIP_LABELS[value]),
          })),
        },
      },
      {
        // Filter-only column: fuel type isn't a displayed column, so it stays
        // hidden (initialState) and out of the Columns menu (enableHiding),
        // but keeps its faceted filter in the toolbar.
        id: "fuel",
        accessorFn: (row) => row.fuelType ?? "",
        filterFn: arrIncludesExact,
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Fuel Type"),
          variant: "multiSelect",
          options: (Object.keys(VEHICLE_FUEL_LABELS) as Array<
            keyof typeof VEHICLE_FUEL_LABELS
          >).map((value) => ({
            value,
            label: t(VEHICLE_FUEL_LABELS[value]),
          })),
        },
      },
      {
        id: "customer",
        accessorFn: (row) =>
          row.customerPublicId
            ? customerByPublicId.get(row.customerPublicId)?.full_name ?? ""
            : "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Customer")} />
        ),
        cell: ({ row }) => {
          const customer = row.original.customerPublicId
            ? customerByPublicId.get(row.original.customerPublicId)
            : undefined;
          return customer ? (
            <DataTablePrimaryText>{customer.full_name}</DataTablePrimaryText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          );
        },
        enableSorting: false,
        meta: { label: t("Customer") },
      },
      {
        id: "mileage",
        accessorKey: "mileage",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Mileage")} />
        ),
        cell: ({ row }) =>
          typeof row.original.mileage === "number" ? (
            <DataTableNumericText>
              {row.original.mileage.toLocaleString()}
            </DataTableNumericText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        sortingFn: (a, b) =>
          (a.original.mileage ?? 0) - (b.original.mileage ?? 0),
        meta: { label: t("Mileage") },
      },
      {
        id: "nextService",
        accessorFn: (row) => row.nextServiceDueDate ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            label={t("Next Service Due")}
          />
        ),
        cell: ({ row }) =>
          row.original.nextServiceDueDate ? (
            formatVehicleDate(row.original.nextServiceDueDate)
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        sortingFn: (a, b) =>
          (a.original.nextServiceDueDate ?? "").localeCompare(
            b.original.nextServiceDueDate ?? "",
          ),
        meta: { label: t("Next Service Due") },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{t("Actions")}</span>,
        cell: ({ row }) => (
          // Always-visible action buttons — never a dots menu.
          <div
            className="flex items-center justify-end gap-1"
            onClick={(event) => event.stopPropagation()}
          >
            <DataTableIconActionButton
              aria-label={t("Edit")}
              onClick={() => onEdit(row.original)}
              disabled={!canManage}
            >
              <Pencil className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              aria-label={t("Delete")}
              tone="danger"
              onClick={() => setPendingDelete(row.original)}
              disabled={!canManage}
            >
              <Trash2 className="h-4 w-4" />
            </DataTableIconActionButton>
          </div>
        ),
        enableSorting: false,
        enableHiding: false,
        size: 88,
      },
    ],
    [canManage, customerByPublicId, onEdit],
  );

  const table = useReactTable({
    data: vehicles,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "vehicle", desc: false }],
      columnVisibility: { fuel: false },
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

  if (vehicles.length === 0) {
    return (
      <DataTableZeroState
        icon={<StaticModuleIcon module="vehicles" className="h-10 w-10" />}
        title={t("No vehicles match your filters")}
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
        summaryLabel={t("Vehicles")}
        onRowClick={(vehicle) =>
          navigate(`/operations/vehicles/vehicle/${vehicle.publicId}`)
        }
      >
        <DataTableToolbar table={table} />
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(pendingDelete)}
        entityType="vehicle"
        entityId={pendingDelete?.publicId ?? undefined}
        onCancel={() => setPendingDelete(null)}
        title={t("Delete Vehicle")}
        description={t("This action cannot be undone.")}
        itemName={pendingDelete ? formatVehicleHeadline(pendingDelete) : undefined}
        onConfirm={handleConfirmDelete}
        isLoading={deleting}
      />
    </>
  );
};

export default VehiclesTable;
