import { useMemo } from "react";

import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import VehicleDialog from "@/components/vehicles/VehicleDialog";
import { formatVehicleHeadline } from "@/components/vehicles/vehicle-ui";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { VehicleOwnership, VehicleRecord } from "@/lib/vehicles-storage";

interface VehiclePickerArgs {
  value: string;
  /** Gets the picked id ("" for none) and its record. */
  onChange: (id: string, record?: VehicleRecord) => void;
  /** The vehicles to list; left out, the picker reads them itself. */
  records?: VehicleRecord[];
  /** Lists only this fleet (a rental's, a listing's), and a quick-added vehicle joins it. */
  ownership?: VehicleOwnership;
}

/** THE vehicle picker: every dialog that picks a vehicle lists, searches and quick-adds them alike. */
export function useVehiclePicker({ value, onChange, records, ownership }: VehiclePickerArgs): DomainPicker<VehicleRecord> {
  const { data } = useRpcQuery<VehicleRecord[]>(api.vehicles.listVehicles, {}, { enabled: records === undefined });
  const [merged, add] = useAddedRecords(records ?? data, (vehicle) => vehicle.publicId);
  const all = useMemo(
    // The current pick stays listed even when it has left the fleet (a sold car's old listing).
    () => (ownership ? merged.filter((vehicle) => vehicle.ownership === ownership || vehicle.publicId === value) : merged),
    [merged, ownership, value],
  );
  const options = useMemo(
    () =>
      all.map((vehicle) => ({
        value: vehicle.publicId,
        label: formatVehicleHeadline(vehicle) || vehicle.publicId,
        description: [vehicle.licensePlate, vehicle.vin].filter(Boolean).join(" · "),
        keywords: [vehicle.make, vehicle.model, vehicle.licensePlate, vehicle.vin, vehicle.year ? String(vehicle.year) : ""].filter(
          (entry): entry is string => Boolean(entry),
        ),
      })),
    [all],
  );
  return {
    records: all,
    picker: {
      options,
      value,
      onChange: (id) => onChange(id, all.find((vehicle) => vehicle.publicId === id)),
      placeholder: t("Pick a vehicle"),
      searchPlaceholder: t("Search vehicles"),
      emptyLabel: t("No vehicles found"),
    },
    quickAdd: {
      id: "vehicle",
      label: t("New vehicle"),
      icon: OPERATION_MODULE_ICONS.vehicles,
      render: ({ close }) => (
        <VehicleDialog
          open
          onClose={close}
          defaultOwnership={ownership}
          onSaved={(created) => {
            add(created);
            onChange(created.publicId, created);
          }}
        />
      ),
    },
  };
}
