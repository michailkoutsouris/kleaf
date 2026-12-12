import { useMemo } from "react";

import { EntityPicker } from "@/components/ui/entity-picker";
import type { PickerFieldProps } from "@/components/ui/field";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { t } from "@/lib/i18n";

interface TaxGroupPickerProps extends PickerFieldProps {
  id: string;
  /** A tax group id, or "" for the inherited one (shown as `inheritLabel`). */
  value: string;
  onChange: (value: string) => void;
  /** Offers "" first, under this label: the group that applies when the record names none. */
  inheritLabel?: string;
  disabled?: boolean;
}

/** Picks one of the business file's tax groups (Settings > Tax groups). */
export function TaxGroupPicker({ inheritLabel, ...props }: TaxGroupPickerProps) {
  const { settings, wording } = useTaxSettings();
  const options = useMemo(
    () => (settings.taxGroups ?? []).map((group) => ({ value: group.id, label: wording(group.label) || group.id })),
    [settings.taxGroups, wording],
  );
  return (
    <EntityPicker
      {...props}
      options={options}
      clearable={inheritLabel !== undefined}
      noneLabel={inheritLabel}
      placeholder={inheritLabel ?? t("Tax group")}
      searchPlaceholder={t("Search")}
      emptyLabel={t("No matches")}
    />
  );
}
