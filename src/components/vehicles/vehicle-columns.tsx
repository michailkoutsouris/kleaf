import { useMemo } from "react";
import type { ColumnDef, VisibilityState } from "@tanstack/react-table";

import {
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { t } from "@/lib/i18n";
import type { VehicleRecord } from "@/lib/vehicles-storage";

import { formatVehicleHeadline } from "./vehicle-ui";

type VehicleLookup = ReadonlyMap<string, VehicleRecord>;
interface VehicleReference {
  vehiclePublicId?: string | null;
}

/** Vehicles by publicId, for the tables whose records point at one. */
export function useVehicleLookup(vehicles: VehicleRecord[]): VehicleLookup {
  return useMemo(() => new Map(vehicles.map((vehicle) => [vehicle.publicId, vehicle])), [vehicles]);
}

/** What a record's search reads of its vehicle. */
export function vehicleSearchFields(vehicles: VehicleLookup, row: VehicleReference): unknown[] {
  const vehicle = row.vehiclePublicId ? vehicles.get(row.vehiclePublicId) : undefined;
  return vehicle ? [formatVehicleHeadline(vehicle), vehicle.licensePlate, vehicle.vin] : [];
}

/**
 * How a vehicle record table opens: on a vehicle's own page (`related`) it
 * drops the vehicle columns and the toolbar, since the page is that vehicle.
 * `hidden` are the columns the table hides anyway.
 */
export function vehicleListPreset(related: boolean, hidden: VisibilityState = {}) {
  return {
    columnVisibility: related ? { ...hidden, vehicle: false, licensePlate: false } : hidden,
    toolbar: !related,
  };
}

/**
 * The Vehicle and License Plate columns of a record that points at a
 * vehicle. With `search`, the Vehicle column is the table's search
 * column, reading what `search` returns plus the vehicle itself.
 */
export function vehicleColumns<T extends VehicleReference>(
  vehicles: VehicleLookup,
  search?: (row: T) => unknown[],
): ColumnDef<T>[] {
  const vehicleOf = (row: T) => (row.vehiclePublicId ? vehicles.get(row.vehiclePublicId) : undefined);
  return [
    {
      id: "vehicle",
      accessorFn: (row) => {
        const vehicle = vehicleOf(row);
        return vehicle ? formatVehicleHeadline(vehicle) : "";
      },
      cell: ({ getValue }) =>
        getValue<string>() ? <DataTablePrimaryText>{getValue<string>()}</DataTablePrimaryText> : <DataTablePlaceholder />,
      enableHiding: !search,
      meta: search
        ? {
            label: t("Vehicle"),
            variant: "text",
            placeholder: t("Search..."),
            search: (row) => [...search(row), ...vehicleSearchFields(vehicles, row)],
          }
        : { label: t("Vehicle") },
    },
    {
      id: "licensePlate",
      accessorFn: (row) => vehicleOf(row)?.licensePlate ?? "",
      cell: ({ getValue }) =>
        getValue<string>() ? <DataTableCodeText>{getValue<string>()}</DataTableCodeText> : <DataTablePlaceholder />,
      enableSorting: false,
      meta: { label: t("License Plate") },
    },
  ];
}
