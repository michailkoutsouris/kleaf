import { useMemo } from "react";
import { vehicleColorLabel } from "./vehicle-data";
import { recordPath } from "@/lib/modules";
import { useNavigate } from "react-router-dom";
import type { ColumnDef, ColumnFiltersState } from "@tanstack/react-table";
import { PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DataTable } from "@/components/ui/data-table/data-table";
import { useDataTable } from "@/components/ui/data-table/use-data-table";
import { DataTableToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { arrIncludesExact } from "@/components/ui/data-table/filters";
import { rowActionsColumn } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTableNumericText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { TONE_TEXT } from "@/components/ui/tone";
import { useBusiness } from "@/context/BusinessContext";
import { formatDate, formatNumber, RECORD_DATE, useDisplayMemo } from "@/lib/formats";
import { t } from "@/lib/i18n";
import {
  deleteVehicle,
  type VehicleRecord,
} from "./vehicles-storage";
import {
  isVehicleDateOverdue,
  VEHICLE_FUEL,
  VEHICLE_OWNERSHIP,
} from "./vehicle-ui";
import { vehicleHeadline } from "@/shared/vehicle-label";
import { useRowDelete } from "@/hooks/use-row-delete";
import type { Customer } from "@/features/customers/customers-storage";
import { customerDisplayName } from "@/shared/customer-name";
import { RECORD_WORDING } from "@/lib/record-wording";
import { SEARCH_FIELDS } from "@/shared/search";
import { FIELD_LABELS } from "@/shared/field-labels";

interface VehiclesTableProps {
  vehicles: VehicleRecord[];
  customers: Customer[];
  onEdit: (vehicle: VehicleRecord) => void;
  /** Filters a metric tile asked for (DataTable `filterRequest`). */
  filterRequest?: ColumnFiltersState;
}

const VehiclesTable = ({
  vehicles,
  customers,
  onEdit,
  filterRequest,
}: VehiclesTableProps) => {
  const { timeZone } = useBusiness();
  const navigate = useNavigate();
  const remove = useRowDelete<VehicleRecord>(
    vehicles,
    (vehicle, options) => deleteVehicle(vehicle.publicId, options),
    { kind: "vehicle", name: vehicleHeadline },
  );
  const askDelete = remove.ask;

  const customerByPublicId = useMemo(() => {
    const map = new Map<string, Customer>();
    customers.forEach((customer) => map.set(customer.id, customer));
    return map;
  }, [customers]);

  const columns = useDisplayMemo<ColumnDef<VehicleRecord>[]>(
    () => [
      {
        id: "vehicle",
        accessorFn: (row) => vehicleHeadline(row),
        cell: ({ row }) => (
          <DataTablePrimaryText>
            {vehicleHeadline(row.original) || row.original.publicId}
          </DataTablePrimaryText>
        ),
        sortingFn: (a, b) =>
          vehicleHeadline(a.original).localeCompare(
            vehicleHeadline(b.original),
          ),
        meta: {
          label: t("Vehicle"),
          variant: "text",
          placeholder: t(RECORD_WORDING.vehicle.search),
          // The colour's label too: the window words it, so the stored fields can't hold it.
          search: (vehicle) => [...SEARCH_FIELDS.vehicle(vehicle), vehicleColorLabel(vehicle.color)],
        },
        enableHiding: false,
      },
      {
        id: "licensePlate",
        accessorFn: (row) => row.licensePlate ?? "",
        cell: ({ row }) =>
          row.original.licensePlate ? (
            <DataTableCodeText>{row.original.licensePlate}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        meta: { label: t(FIELD_LABELS.licensePlate) },
      },
      {
        // Off until asked for in Columns: the plate identifies a car day to day.
        id: "vin",
        accessorFn: (row) => row.vin ?? "",
        cell: ({ row }) =>
          row.original.vin ? (
            <DataTableCodeText>{row.original.vin}</DataTableCodeText>
          ) : (
            <DataTablePlaceholder />
          ),
        enableSorting: false,
        meta: { label: t("VIN") },
      },
      {
        id: "ownership",
        accessorKey: "ownership",
        cell: ({ row }) =>
          VEHICLE_OWNERSHIP.label(row.original.ownership),
        sortingFn: (a, b) =>
          a.original.ownership.localeCompare(b.original.ownership),
        filterFn: arrIncludesExact,
        meta: {
          label: t("Ownership"),
          variant: "multiSelect",
          options: VEHICLE_OWNERSHIP.options(),
        },
      },
      {
        // Filter-only: the fuel filter needs a column to read.
        id: "fuel",
        accessorFn: (row) => row.fuelType ?? "",
        filterFn: arrIncludesExact,
        enableSorting: false,
        enableHiding: false,
        meta: {
          label: t("Fuel type"),
          variant: "multiSelect",
          options: VEHICLE_FUEL.options(),
        },
      },
      {
        id: "customer",
        accessorFn: (row) => {
          const customer = row.customerId ? customerByPublicId.get(row.customerId) : undefined;
          return customer ? customerDisplayName(customer) : "";
        },
        cell: ({ row }) => {
          const customer = row.original.customerId
            ? customerByPublicId.get(row.original.customerId)
            : undefined;
          return customer ? (
            customerDisplayName(customer)
          ) : (
            <DataTablePlaceholder />
          );
        },
        enableSorting: false,
        meta: { label: t("Customer") },
      },
      {
        id: "mileage",
        accessorKey: "mileage",
        cell: ({ row }) =>
          typeof row.original.mileage === "number" ? (
            <DataTableNumericText>
              {formatNumber(row.original.mileage)}
            </DataTableNumericText>
          ) : (
            <DataTablePlaceholder />
          ),
        sortingFn: (a, b) =>
          (a.original.mileage ?? 0) - (b.original.mileage ?? 0),
        meta: { label: t("Mileage") },
      },
      {
        id: "nextService",
        accessorFn: (row) => row.nextServiceDueDate ?? "",
        cell: ({ row }) =>
          row.original.nextServiceDueDate ? (
            <DataTableDateText
              className={isVehicleDateOverdue(row.original.nextServiceDueDate, timeZone) ? TONE_TEXT.danger : undefined}
            >
              {formatDate(row.original.nextServiceDueDate, RECORD_DATE)}
            </DataTableDateText>
          ) : (
            <DataTablePlaceholder />
          ),
        sortingFn: (a, b) =>
          (a.original.nextServiceDueDate ?? "").localeCompare(
            b.original.nextServiceDueDate ?? "",
          ),
        meta: { label: t("Next service due") },
      },
      rowActionsColumn<VehicleRecord>(
        (row) => (
          <>
            <IconActionButton
              aria-label={t(RECORD_WORDING.vehicle.edit)}
              onClick={() => onEdit(row)}
            >
              <PencilIcon />
            </IconActionButton>
            <IconActionButton
              aria-label={t(RECORD_WORDING.vehicle.delete)}
              tone="danger"
              onClick={() => askDelete(row)}
            >
              <TrashIcon />
            </IconActionButton>
          </>
        ),
        { buttons: 2 },
      ),
    ],
    [customerByPublicId, onEdit, askDelete, timeZone],
  );

  const table = useDataTable({
    data: vehicles,
    columns,
    getRowId: (row) => row.publicId,
    initialState: {
      sorting: [{ id: "vehicle", desc: false }],
      columnVisibility: { fuel: false, vin: false },
    },
  });

  return (
    <>
      <DataTable
        table={table} filterRequest={filterRequest}
        pendingRowIds={remove.pendingRowIds}
        onRowClick={(vehicle) =>
          navigate(recordPath("vehicles", vehicle.publicId))
        }
      >
        <DataTableToolbar table={table} exportName="vehicles" />
      </DataTable>
      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.vehicle.delete)} />
    </>
  );
};

export default VehiclesTable;
