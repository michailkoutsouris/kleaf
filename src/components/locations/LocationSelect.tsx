import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SelectEmptyState } from "@/components/ui/select-empty-state";
import { MapPinIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { t } from "@/lib/i18n";
import type { LocationRecord } from "@/lib/locations-storage";
import { LocationDialog } from "./LocationDialog";

interface LocationSelectProps {
  value: string;
  onChange: (locationId: string) => void;
  /** Mandatory by default — renders the required asterisk. */
  required?: boolean;
  label?: string;
  id?: string;
  disabled?: boolean;
  /** Inline "+" quick-add. Turn OFF in dialogs that expose the "New location"
   *  sidecar action instead (one canonical add path per dialog). */
  showQuickAdd?: boolean;
  /** A location that can't be chosen here (a transfer's own source): left out of the list and never pre-selected. */
  excludeId?: string;
}

/**
 * The mandatory location picker used by every entity dialog. Lists the
 * locations, pre-selects the default location when empty, and offers
 * quick-add (inline here, or via the host dialog's sidecar) so a user is never
 * stuck on an empty org.
 */
export function LocationSelect({
  value,
  onChange,
  required = true,
  label,
  id = "location-select",
  disabled,
  showQuickAdd = true,
  excludeId,
}: LocationSelectProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const { data } = useRpcQuery<LocationRecord[]>(api.locations.listLocations);
  const locationList = useMemo(
    () => (data ?? []).filter((location) => location.publicId !== excludeId),
    [data, excludeId],
  );

  // Pre-select the business file's default location (the server marks exactly
  // one). Runs until the parent holds a value, then stays inert.
  const defaultId = locationList.find((location) => location.isDefault)?.publicId;
  useEffect(() => {
    if (value || !defaultId) return;
    onChange(defaultId);
  }, [value, defaultId, onChange]);

  return (
    <Field>
      <FieldLabel htmlFor={id}>
        {label ?? t("Location")}{" "}
        {required ? <span className="kleaf-dialog-required">*</span> : null}
      </FieldLabel>
      <div className="flex items-center gap-2">
        <Select
          value={value || undefined}
          onValueChange={onChange}
          disabled={disabled}
        >
          <SelectTrigger id={id} className="flex-1">
            <SelectValue placeholder={t("Select location")} />
          </SelectTrigger>
          <SelectContent>
            {locationList.length === 0 ? (
              <SelectEmptyState
                icon={<MapPinIcon />}
                title={t("No locations yet")}
                description={t(
                  "Create your first location with the New location button.",
                )}
              />
            ) : (
              locationList.map((location) => (
                <SelectItem key={location.publicId} value={location.publicId}>
                  {location.name}
                  {location.code ? ` · ${location.code}` : ""}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
        {showQuickAdd ? (
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("New location")}
            title={t("New location")}
            onClick={() => setCreateOpen(true)}
            disabled={disabled}
          >
            <PlusIcon className="h-4 w-4" />
          </Button>
        ) : null}
      </div>
      {showQuickAdd ? (
        <LocationDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onSaved={(saved) => onChange(saved.publicId)}
        />
      ) : null}
    </Field>
  );
}
