import { useMemo } from "react";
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
  type ColumnFiltersState,
} from "@tanstack/react-table";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { DEFAULT_TABLE_PAGE_SIZE } from "@/components/ui/data-table/data-table-pagination";
import { DataTableColumnHeader } from "@/components/ui/data-table/data-table-column-header";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import "@/components/ui/data-table/types";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { formatNumber } from "@/lib/formats";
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
import { useRowDelete } from "./use-row-delete";
import type { Customer } from "@/lib/storage";

interface VehiclesTableProps {
  vehicles: VehicleRecord[];
  customers: Customer[];
  onEdit: (vehicle: VehicleRecord) => void;
  onChanged?: () => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const VehiclesTable = ({
  vehicles,
  customers,
  onEdit,
  onChanged,
  filterRequest,
}: VehiclesTableProps) => {
  const navigate = useNavigate();
  const remove = useRowDelete<VehicleRecord>(
    (vehicle, { cascade }) => deleteVehicle(vehicle.publicId, cascade),
    onChanged,
  );

  const customerByPublicId = useMemo(() => {
    const map = new Map<string, Customer>();
    customers.forEach((customer) => map.set(customer.id, customer));
    return map;
  }, [customers]);

  const columns = useMemo<ColumnDef<VehicleRecord>[]>(
    () => [
      {
        id: "vehicle",
        accessorFn: (row) => formatVehicleHeadline(row),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("Vehicle")} />
        ),
        cell: ({ row }) => (
          <DataTablePrimaryText data-row-primary>
            {formatVehicleHeadline(row.original) || row.original.publicId}
          </DataTablePrimaryText>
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
        id: "licensePlate",
        accessorFn: (row) => row.licensePlate ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("License Plate")} />
        ),
        cell: ({ row }) =>
          row.original.licensePlate ? (
            <DataTableCodeText>{row.original.licensePlate}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        meta: { label: t("License Plate") },
      },
      {
        // Off until asked for in Columns: the plate identifies a car day to day.
        id: "vin",
        accessorFn: (row) => row.vin ?? "",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} label={t("VIN")} />
        ),
        cell: ({ row }) =>
          row.original.vin ? (
            <DataTableCodeText>{row.original.vin}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder>—</DataTablePlaceholder>
          ),
        enableSorting: false,
        meta: { label: t("VIN") },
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
            customer.full_name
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
              {formatNumber(row.original.mileage)}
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
            <DataTableDateText>
              {formatVehicleDate(row.original.nextServiceDueDate)}
            </DataTableDateText>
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
          <DataTableRowActions
            onClick={(event) => event.stopPropagation()}
          >
            <DataTableIconActionButton
              aria-label={t("Edit")}
              onClick={() => onEdit(row.original)}
            >
              <PencilIcon className="h-4 w-4" />
            </DataTableIconActionButton>
            <DataTableIconActionButton
              aria-label={t("Delete")}
              tone="danger"
              onClick={() => remove.ask(row.original)}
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
    [customerByPublicId, onEdit, remove.ask],
  );

  const table = useReactTable({
    data: vehicles,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "vehicle", desc: false }],
      columnVisibility: { fuel: false, vin: false },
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

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        summaryLabel={t("Vehicles")}
        pendingRowIds={remove.pendingRowIds}
        onRowClick={(vehicle) =>
          navigate(`/operations/vehicles/vehicle/${vehicle.publicId}`)
        }
      >
        <DataTableToolbar table={table} />
      </DataTable>
      <DeleteConfirmDialog
        open={Boolean(remove.pending)}
        entityType="vehicle"
        entityId={remove.pending?.publicId ?? undefined}
        onCancel={remove.cancel}
        title={t("Delete Vehicle")}
        description={t("This action cannot be undone.")}
        itemName={remove.pending ? formatVehicleHeadline(remove.pending) : undefined}
        onConfirm={remove.confirm}
        isLoading={remove.deleting}
      />
    </>
  );
};

export default VehiclesTable;
