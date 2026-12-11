import { useState } from "react";

import { DEFAULT_STAFF_COLOR, staffDisplay } from "@/components/personnel/personnel-ui";
import { Button } from "@/components/ui/button";
import { TimePickerField } from "@/components/ui/datetime-picker-field";
import { ColorInput } from "@/components/ui/color-input";
import { Field, FieldLabel } from "@/components/ui/field";
import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { SettingsSection } from "@/components/ui/settings-panel";
import { StaffRows } from "@/components/appointments/StaffRows";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  normalizeStaffWorkingHours,
  weeklyWorkingMinutes,
  type StaffWorkingHours,
} from "@/lib/appointment-scheduling";
import { weekdayName, weekdaysInOrder } from "@/lib/formats";
import { getLanguage, t } from "@/lib/i18n";
import { updatePersonnel, type Personnel } from "@/lib/personnel-storage";
import { CheckboxRow } from "@/components/ui/list";

type Props = {
  personnel: Personnel[];
};

export function StaffWorkingHoursSection({
  personnel,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [hours, setHours] = useState<StaffWorkingHours>(() =>
    normalizeStaffWorkingHours(),
  );
  const [color, setColor] = useState(DEFAULT_STAFF_COLOR);
  const [saving, setSaving] = useState(false);

  const editing = personnel.find((person) => person.id === expandedId);

  const toggle = (person: Personnel) => {
    if (expandedId === person.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(person.id);
    setHours(normalizeStaffWorkingHours(person.workingHours));
    setColor(staffDisplay(person, getLanguage()).color);
  };

  const updateDay = (
    key: number,
    patch: Partial<StaffWorkingHours[string]>,
  ) => {
    setHours((current) => ({
      ...current,
      [key]: { ...current[key], ...patch },
    }));
  };

  const summary = (person: Personnel) => {
    const normalized = normalizeStaffWorkingHours(person.workingHours);
    const days = weekdaysInOrder().filter((day) => normalized[day].enabled).map((day) => weekdayName(day, "short"));
    return days.length ? days.join(" · ") : t("Not working");
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await updatePersonnel(editing, {
        workingHours: hours,
        weeklyHours: weeklyWorkingMinutes(hours) / 60,
        calendarColor: color,
      });
      toast({
        title: t("Availability saved"),
        description: t(
          "The staff calendar was updated.",
        ),
        actions: [toastLinks.personnel()],
      });
      setExpandedId(null);
    } catch (error) {
      toast({
        title: t("Couldn't save availability"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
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
              {weekdaysInOrder().map((key) => {
                const day = hours[key];
                const label = weekdayName(key);
                return (
                  <div key={key} className="kleaf-staff-schedule-day">
                    <CheckboxRow checked={day.enabled} onCheckedChange={(enabled) => updateDay(key, { enabled })}>
                      <span className="font-medium">{label}</span>
                    </CheckboxRow>
                    <TimePickerField
                      value={day.start}
                      disabled={!day.enabled}
                      onChange={(start) => updateDay(key, { start })}
                      aria-label={`${label} ${t("Start")}`}
                    />
                    <TimePickerField
                      value={day.end}
                      disabled={!day.enabled}
                      onChange={(end) => updateDay(key, { end })}
                      aria-label={`${label} ${t("End")}`}
                    />
                    <TimePickerField
                      value={day.breakStart ?? ""}
                      disabled={!day.enabled}
                      clearable
                      placeholder="--:--"
                      onChange={(value) => updateDay(key, { breakStart: value || null })}
                      aria-label={`${label} ${t("Break start")}`}
                    />
                    <TimePickerField
                      value={day.breakEnd ?? ""}
                      disabled={!day.enabled}
                      clearable
                      placeholder="--:--"
                      onChange={(value) => updateDay(key, { breakEnd: value || null })}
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
    </SettingsSection>
  );
}
