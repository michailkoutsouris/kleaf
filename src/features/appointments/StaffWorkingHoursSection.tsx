import { useState } from "react";

import { staffDisplay } from "@/features/personnel/personnel-ui";
import { DEFAULT_STAFF_COLOR } from "@/shared/calendar";
import { Button } from "@/components/ui/button";
import { TimePickerField } from "@/components/ui/datetime-picker-field";
import { ColorInput } from "@/components/ui/color-input";
import { Field, FieldLabel } from "@/components/ui/field";
import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { SettingsSection } from "@/components/ui/settings-panel";
import { StaffRows } from "./StaffRows";
import { toastLinks } from "@/lib/toast-actions";
import { DEFAULT_OPENING_HOURS, readScheduleSettings, readWeek, type DayHours, type WeekdayKey } from "@/shared/schedule";
import { useSettings } from "@/context/BusinessContext";
import { weekdayName, weekdaysInOrder } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { currentLanguage } from "@/lib/preferences";
import { updatePersonnel, type Personnel } from "@/features/personnel/personnel-storage";
import { CheckboxRow } from "@/components/ui/list";
import { useSave } from "@/hooks/use-save";

const weekdayKey = (weekday: number) => String(weekday) as WeekdayKey;

type Props = {
  personnel: Personnel[];
};

export function StaffWorkingHoursSection({
  personnel,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { data: settings } = useSettings();
  // A day a staff member has not set follows the business's hours, as staffDay reads it.
  const businessWeek = readScheduleSettings({ data: settings }).hours;
  const weekOf = (person: Personnel) => readWeek(person.workingHours, businessWeek);
  const [hours, setHours] = useState<Record<WeekdayKey, DayHours>>(DEFAULT_OPENING_HOURS);
  const [color, setColor] = useState(DEFAULT_STAFF_COLOR);
  const { saving, save: runSave, conflictDialog } = useSave();

  const editing = personnel.find((person) => person.id === expandedId);

  const toggle = (person: Personnel) => {
    if (expandedId === person.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(person.id);
    setHours(weekOf(person));
    setColor(staffDisplay(person, currentLanguage()).color);
  };

  const updateDay = (key: WeekdayKey, patch: Partial<DayHours>) => {
    setHours((current) => ({
      ...current,
      [key]: { ...current[key], ...patch },
    }));
  };

  const summary = (person: Personnel) => {
    const week = weekOf(person);
    const days = weekdaysInOrder().filter((day) => week[weekdayKey(day)].open).map((day) => weekdayName(day, "short"));
    return days.length ? days.join(" · ") : t("Not working");
  };

  const save = async () => {
    if (!editing) return;
    await runSave(
      (atVersion) =>
        updatePersonnel(atVersion != null ? { ...editing, version: atVersion } : editing, {
          workingHours: hours,
          calendarColor: color,
        }),
      {
        title: t("Availability saved"),
        description: t("The staff calendar was updated."),
        actions: [toastLinks.personnel()],
        errorTitle: t("Couldn't save availability"),
        onSaved: () => setExpandedId(null),
        onReload: () => setExpandedId(null),
      },
    );
  };

  return (
    <SettingsSection
      title={t("Working hours")}
      description={t(
        "Set recurring working hours and breaks for each staff member.",
      )}
    >
      <StaffRows
        personnel={personnel}
        openId={expandedId}
        onToggle={toggle}
        summary={summary}
        editor={(person) => (
          <>
            <div>
              <div className="kleaf-staff-schedule-labels">
                <span>{t("Day")}</span>
                <span>{t("Start")}</span>
                <span>{t("End")}</span>
                <span>{t("Break start")}</span>
                <span>{t("Break end")}</span>
              </div>
              {weekdaysInOrder().map((weekday) => {
                const key = weekdayKey(weekday);
                const day = hours[key];
                const label = weekdayName(weekday);
                return (
                  <div key={key} className="kleaf-staff-schedule-day">
                    <CheckboxRow checked={day.open} onCheckedChange={(open) => updateDay(key, { open })}>
                      <span className="font-medium">{label}</span>
                    </CheckboxRow>
                    <TimePickerField
                      value={day.from}
                      disabled={!day.open}
                      onChange={(from) => updateDay(key, { from })}
                      aria-label={`${label} ${t("Start")}`}
                    />
                    <TimePickerField
                      value={day.to}
                      disabled={!day.open}
                      onChange={(to) => updateDay(key, { to })}
                      aria-label={`${label} ${t("End")}`}
                    />
                    <TimePickerField
                      value={day.breakFrom ?? ""}
                      disabled={!day.open}
                      clearable
                      placeholder="--:--"
                      onChange={(value) => updateDay(key, { breakFrom: value || null })}
                      aria-label={`${label} ${t("Break start")}`}
                    />
                    <TimePickerField
                      value={day.breakTo ?? ""}
                      disabled={!day.open}
                      clearable
                      placeholder="--:--"
                      onChange={(value) => updateDay(key, { breakTo: value || null })}
                      aria-label={`${label} ${t("Break end")}`}
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <Field className="w-auto">
                <FieldLabel htmlFor={`staff-color-${person.id}`}>
                  {t("Calendar color")}
                </FieldLabel>
                <ColorInput
                  id={`staff-color-${person.id}`}
                  value={color}
                  onChange={setColor}
                  className="w-44"
                />
              </Field>
              <Button type="button" onClick={() => void save()} loading={saving} loadingLabel={t("Saving…")}>
                <FloppyDiskIcon />
                {t("Save staff schedule")}
              </Button>
            </div>
          </>
        )}
      />
      {conflictDialog}
    </SettingsSection>
  );
}
