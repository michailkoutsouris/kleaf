// The internal schedule's rules: how start times are generated inside each
// staff member's working hours. The time zone they are in is set in Settings
// (BusinessTimeZoneSettingsCard), its one home.
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel, FieldRow } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/input";
import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import type { ScheduleSettings } from "./appointment-scheduling";
import { saveScheduleSettings } from "@/features/settings/settings-storage";
import { t } from "@/lib/i18n";
import { useSettings } from "@/context/BusinessContext";
import { useSave } from "@/hooks/use-save";
import { DEFAULT_SLOT_MINUTES, SCHEDULE_LIMITS } from "@/shared/schedule";
import { ANCHOR_MODE, BACK_TO_BACK_MODE, DURATION_MODE } from "./appointment-ui";

type Rules = Pick<ScheduleSettings, "slotMinutes" | "anchorMode" | "bufferMinutes" | "backToBack" | "durationMode">;

export function ScheduleSettingsCard() {
  const { data } = useSettings();
  const [rules, setRules] = useState<Rules | null>(null);
  // What the business file holds, to tell whether there is anything to save.
  const [saved, setSaved] = useState<Rules | null>(null);
  const { saving, save, conflictDialog } = useSave();

  useEffect(() => {
    if (data?.schedule && !rules) {
      const { slotMinutes, anchorMode, bufferMinutes, backToBack, durationMode } = data.schedule;
      const loaded = { slotMinutes, anchorMode, bufferMinutes, backToBack, durationMode };
      setRules(loaded);
      setSaved(loaded);
    }
  }, [data, rules]);

  if (!rules) return null;
  const patch = (next: Partial<Rules>) => setRules({ ...rules, ...next });
  const changed = JSON.stringify(rules) !== JSON.stringify(saved);

  const onSave = async () => {
    await save((atVersion) => saveScheduleSettings(rules, atVersion), {
      description: t("The schedule rules were updated."),
      onSaved: () => setSaved(rules),
      onReload: () => setRules(null),
    });
  };

  return (
    <SettingsSection
      title={t("Appointment start times")}
      description={t("Define how available start times are generated inside each staff member's working hours.")}
      actions={
        <Button type="button" onClick={() => void onSave()} loading={saving} loadingLabel={t("Saving…")} disabled={!changed}>
          <FloppyDiskIcon />
          {t("Save schedule settings")}
        </Button>
      }
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Start-time grid")}
          description={t(
            "Choose the interval and whether the grid follows the clock or starts with the staff member's shift.",
          )}
          stacked
        >
          <FieldRow>
            <Field>
              <FieldLabel htmlFor="schedule-slot">{t("Slot length (min)")}</FieldLabel>
              <NumberInput
                id="schedule-slot"
                {...SCHEDULE_LIMITS.slotMinutes}
                value={rules.slotMinutes}
                onChange={(event) => patch({ slotMinutes: Number(event.target.value) || DEFAULT_SLOT_MINUTES })}
              />
            </Field>
            <Field>
              <FieldLabel>{t("Slot grid anchor")}</FieldLabel>
              <Select value={rules.anchorMode} onValueChange={(anchorMode) => patch({ anchorMode: anchorMode as Rules["anchorMode"] })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={ANCHOR_MODE.options()} />
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>
        </SettingsRow>
        <SettingsRow
          title={t("Spacing between appointments")}
          description={t(
            "Keep preparation time around bookings and decide whether appointments may start immediately after one another.",
          )}
          stacked
        >
          <FieldRow>
            <Field>
              <FieldLabel htmlFor="schedule-buffer">{t("Buffer between bookings (min)")}</FieldLabel>
              <NumberInput
                id="schedule-buffer"
                {...SCHEDULE_LIMITS.bufferMinutes}
                value={rules.bufferMinutes}
                onChange={(event) => patch({ bufferMinutes: Number(event.target.value) || 0 })}
              />
            </Field>
            <Field>
              <FieldLabel>{t("Back-to-back bookings")}</FieldLabel>
              <Select value={rules.backToBack} onValueChange={(backToBack) => patch({ backToBack: backToBack as Rules["backToBack"] })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={BACK_TO_BACK_MODE.options()} />
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>
        </SettingsRow>
        <SettingsRow
          title={t("Service duration")}
          description={t("Use each service's exact duration or round it up to the next slot interval.")}
        >
          <Select value={rules.durationMode} onValueChange={(durationMode) => patch({ durationMode: durationMode as Rules["durationMode"] })}>
            <SelectTrigger className="w-56" aria-label={t("Service duration")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectOptions options={DURATION_MODE.options()} />
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsPanel>
      {conflictDialog}
    </SettingsSection>
  );
}
