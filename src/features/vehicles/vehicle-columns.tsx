import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";

import {
  DataTableCodeText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import { t } from "@/lib/i18n";
import type { VehicleRecord } from "./vehicles-storage";

import { vehicleHeadline } from "@/shared/vehicle-label";
import { SEARCH_FIELDS } from "@/shared/search";
import { FIELD_LABELS } from "@/shared/field-labels";

type VehicleLookup = ReadonlyMap<string, VehicleRecord>;
interface VehicleReference {
  vehicleId?: string | null;
}

/** Vehicles by publicId, for the tables whose records point at one. */
export function useVehicleLookup(vehicles: VehicleRecord[]): VehicleLookup {
  return useMemo(() => new Map(vehicles.map((vehicle) => [vehicle.publicId, vehicle])), [vehicles]);
}

/** What a record's search reads of its vehicle: the vehicle's own search fields. */
export function vehicleSearchFields(vehicles: VehicleLookup, row: VehicleReference): unknown[] {
  const vehicle = row.vehicleId ? vehicles.get(row.vehicleId) : undefined;
  return vehicle ? SEARCH_FIELDS.vehicle(vehicle) : [];
}

/** The columns that name a record's vehicle: a vehicle's own page hides them (relatedListPreset). */
export const VEHICLE_COLUMNS = ["vehicle", "licensePlate"] as const;

/**
 * The Vehicle and License Plate columns of a record that points at a
 * vehicle. With `search`, the Vehicle column is the table's search
 * column, reading what `search.fields` returns plus the vehicle itself,
 * under the record kind's `search.placeholder`.
 */
export function vehicleColumns<T extends VehicleReference>(
  vehicles: VehicleLookup,
  search?: {
    fields: (row: T) => unknown[];
    phones?: (row: T) => Array<string | null | undefined>;
    placeholder: string;
  },
): ColumnDef<T>[] {
  const vehicleOf = (row: T) => (row.vehicleId ? vehicles.get(row.vehicleId) : undefined);
  return [
    {
      id: "vehicle",
      accessorFn: (row) => {
        const vehicle = vehicleOf(row);
        return vehicle ? vehicleHeadline(vehicle) : "";
      },
      cell: ({ getValue }) =>
        getValue<string>() ? <DataTablePrimaryText>{getValue<string>()}</DataTablePrimaryText> : <DataTablePlaceholder />,
      enableHiding: !search,
      meta: search
        ? {
            label: t("Vehicle"),
            variant: "text",
            placeholder: search.placeholder,
            search: (row) => [...search.fields(row), ...vehicleSearchFields(vehicles, row)],
            searchPhones: search.phones,
          }
        : { label: t("Vehicle") },
    },
    {
      id: "licensePlate",
      accessorFn: (row) => vehicleOf(row)?.licensePlate ?? "",
      cell: ({ getValue }) =>
        getValue<string>() ? <DataTableCodeText>{getValue<string>()}</DataTableCodeText> : <DataTablePlaceholder />,
      enableSorting: false,
      meta: { label: t(FIELD_LABELS.licensePlate) },
    },
  ];
}
