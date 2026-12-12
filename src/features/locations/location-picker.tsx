import { useMemo } from "react";

import { LocationDialog } from "./LocationDialog";
import { useAddedRecords, type DomainPicker } from "@/components/ui/entity-picker";
import { t } from "@/lib/i18n";
import type { LocationRecord } from "./locations-storage";
import { MODULES } from "@/lib/modules";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

export const locationLabel = (location: Pick<LocationRecord, "name" | "code">) =>
  location.code ? `${location.name} · ${location.code}` : location.name;

interface LocationPickerArgs {
  value: string;
  /** Gets the picked id ("" for none) and its record. */
  onChange: (id: string, record?: LocationRecord) => void;
  /** A location that can't be chosen here (a transfer's own source): left out, and never the default shown. */
  excludeId?: string;
  /**
   * The locations the service falls back to for an empty value, in its order (resolveLocation's
   * `inherited`): a repair order's vehicle's, an appointment's staff member's then vehicle's.
   */
  inherited?: ReadonlyArray<string | null | undefined>;
}

/**
 * THE location picker, for the location every record must have. With nothing
 * picked it shows, as its placeholder, the location the service will take for
 * an empty value (the first `inherited` one, else the business file's
 * default) but writes nothing. `defaultId` is that location, for a form that
 * must send an explicit one or check that there is one.
 */
export function useLocationPicker({ value, onChange, excludeId, inherited = [] }: LocationPickerArgs): DomainPicker<LocationRecord> & {
  defaultId: string | undefined;
} {
  const { data } = useRpcQuery(api.locations.listLocations);
  const [merged, add] = useAddedRecords(data, (location) => location.publicId);
  const all = useMemo(() => merged.filter((location) => location.publicId !== excludeId), [merged, excludeId]);
  const inheritedId = inherited.find((id) => id);
  const fallback = inheritedId
    ? all.find((location) => location.publicId === inheritedId)
    : all.find((location) => location.isDefault);
  const options = useMemo(() => all.map((location) => ({ value: location.publicId, label: locationLabel(location) })), [all]);
  return {
    records: all,
    defaultId: fallback?.publicId,
    picker: {
      options,
      value,
      onChange: (id) => onChange(id, all.find((location) => location.publicId === id)),
      placeholder: fallback ? locationLabel(fallback) : t("Select location"),
      searchPlaceholder: t("Search"),
      emptyLabel: all.length ? t("No matches") : t("No locations yet"),
    },
    quickAdd: {
      id: "location",
      label: t("New location"),
      icon: MODULES.locations.icon,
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
