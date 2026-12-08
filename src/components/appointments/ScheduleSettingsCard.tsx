// The internal schedule's rules: how start times are generated inside each
// staff member's working hours (slot length, anchoring, buffer, back-to-back
// rule, duration rounding) and the one business time zone they are in. Saved
// in one dispatch call (settings.updateScheduleSettings).
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { useToast } from "@/hooks/use-toast";
import type { ScheduleSettings } from "@/lib/appointment-scheduling";
import { saveScheduleSettings } from "@/lib/appointments-storage";
import { setBusinessTimeZone, timeZoneNames } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

type Rules = Pick<ScheduleSettings, "slotMinutes" | "anchorMode" | "bufferMinutes" | "backToBack" | "durationMode"> & {
  timeZone: string;
};

export function ScheduleSettingsCard() {
  const { toast } = useToast();
  const { data } = useRpcQuery<{ schedule?: ScheduleSettings; timeZone?: string }>(api.settings.getSettings, {});
  const [rules, setRules] = useState<Rules | null>(null);
  // What the business file holds, to tell whether there is anything to save.
  const [saved, setSaved] = useState<Rules | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data?.schedule && data.timeZone && !rules) {
      const { slotMinutes, anchorMode, bufferMinutes, backToBack, durationMode } = data.schedule;
      const loaded = { slotMinutes, anchorMode, bufferMinutes, backToBack, durationMode, timeZone: data.timeZone };
      setRules(loaded);
      setSaved(loaded);
    }
  }, [data, rules]);

  const zones = useMemo(
    () => [...new Set([...(rules ? [rules.timeZone] : []), ...timeZoneNames()])].sort(),
    [rules?.timeZone],
  );

  if (!rules) return null;
  const patch = (next: Partial<Rules>) => setRules({ ...rules, ...next });
  const changed = JSON.stringify(rules) !== JSON.stringify(saved);

  const onSave = async () => {
    setSaving(true);
    try {
      const stored = await saveScheduleSettings(rules);
      setBusinessTimeZone(stored.timeZone);
      setSaved(rules);
      toast({ title: t("Changes saved"), description: t("The schedule rules were updated.") });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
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
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="schedule-slot">{t("Slot length (min)")}</FieldLabel>
              <Input
                id="schedule-slot"
                type="number"
                min={5}
                max={240}
                step={5}
                value={rules.slotMinutes}
                onChange={(event) => patch({ slotMinutes: Number(event.target.value) || 30 })}
              />
            </Field>
            <Field>
              <FieldLabel>{t("Slot grid anchor")}</FieldLabel>
              <Select value={rules.anchorMode} onValueChange={(anchorMode) => patch({ anchorMode: anchorMode as Rules["anchorMode"] })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="clock">{t("Clock")}</SelectItem>
                  <SelectItem value="open">{t("Staff shift start")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </SettingsRow>
        <SettingsRow
          title={t("Spacing between appointments")}
          description={t(
            "Keep preparation time around bookings and decide whether appointments may start immediately after one another.",
          )}
          stacked
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="schedule-buffer">{t("Buffer between bookings (min)")}</FieldLabel>
              <Input
                id="schedule-buffer"
                type="number"
                min={0}
                max={120}
                step={5}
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
                  <SelectItem value="off">{t("Avoid")}</SelectItem>
                  <SelectItem value="on">{t("Allow")}</SelectItem>
                  <SelectItem value="only">{t("Only back-to-back")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </SettingsRow>
        <SettingsRow
          title={t("Service duration")}
          description={t("Use each service's exact duration or round it up to the next slot interval.")}
        >
          <Select value={rules.durationMode} onValueChange={(durationMode) => patch({ durationMode: durationMode as Rules["durationMode"] })}>
            <SelectTrigger className="w-full sm:w-56" aria-label={t("Service duration")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="exact">{t("Exact duration")}</SelectItem>
              <SelectItem value="round">{t("Round up to slot")}</SelectItem>
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow
          title={t("Time zone")}
          description={t("Schedules, today and reporting periods follow the business time zone.")}
        >
          <Select value={rules.timeZone} onValueChange={(timeZone) => patch({ timeZone })}>
            <SelectTrigger className="w-full sm:w-56" aria-label={t("Time zone")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {zones.map((zone) => (
                <SelectItem key={zone} value={zone}>
                  {zone}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}
