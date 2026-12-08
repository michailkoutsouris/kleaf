import { useMemo } from "react";

import { LocationDialog } from "@/components/locations/LocationDialog";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import type { LocationRecord } from "@/lib/locations-storage";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

/** How a location reads in a list: its name, then its code. */
export const locationLabel = (location: Pick<LocationRecord, "name" | "code">) =>
  location.code ? `${location.name} · ${location.code}` : location.name;

interface LocationPickerArgs {
  value: string;
  /** Gets the picked id ("" for none) and its record. */
  onChange: (id: string, record?: LocationRecord) => void;
  /** A location that can't be chosen here (a transfer's own source): left out, and never the default shown. */
  excludeId?: string;
}

/**
 * THE location picker, for the location every record must have. With nothing
 * picked it shows the business file's default location as its placeholder but
 * writes nothing: the server takes the default (or the vehicle's or the staff
 * member's location) for an empty value. `defaultId` is that default, for a
 * form that must send an explicit location.
 */
export function useLocationPicker({ value, onChange, excludeId }: LocationPickerArgs): DomainPicker<LocationRecord> & {
  defaultId: string | undefined;
} {
  const { data } = useRpcQuery<LocationRecord[]>(api.locations.listLocations);
  const [merged, add] = useAddedRecords(data, (location) => location.publicId);
  const all = useMemo(() => merged.filter((location) => location.publicId !== excludeId), [merged, excludeId]);
  const fallback = all.find((location) => location.isDefault);
  const options = useMemo(() => all.map((location) => ({ value: location.publicId, label: locationLabel(location) })), [all]);
  return {
    records: all,
    defaultId: fallback?.publicId,
    picker: {
      options,
      value,
      onChange: (id) => onChange(id, all.find((location) => location.publicId === id)),
      placeholder: fallback ? locationLabel(fallback) : t("Select location"),
      searchPlaceholder: t("Search..."),
      emptyLabel: all.length ? t("No matches") : t("No locations yet"),
    },
    quickAdd: {
      id: "location",
      label: t("New location"),
      icon: OPERATION_MODULE_ICONS.locations,
      render: ({ close }) => (
        <LocationDialog
          open
          onClose={close}
          onSaved={(created) => {
            add(created);
            onChange(created.publicId, created);
          }}
        />
      ),
    },
  };
}
