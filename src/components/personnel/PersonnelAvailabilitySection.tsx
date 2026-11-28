import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { ColorInput } from "@/components/ui/color-input";
import { Field, FieldHint, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  CalendarClock,
  ChevronDown,
  Plus,
  Save,
  Trash2,
} from "@/components/ui/phosphor-icons";
import { SettingsEmptyState, SettingsSection } from "@/components/ui/settings-panel";
import { useToast } from "@/hooks/use-toast";
import {
  normalizeStaffWorkingHours,
  weeklyWorkingMinutes,
  type StaffWorkingHours,
} from "@/lib/appointment-scheduling";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import {
  updatePersonnel,
  type Personnel,
} from "@/lib/storage";

const WEEKDAYS = [
  ["1", "Monday", "Mon"],
  ["2", "Tuesday", "Tue"],
  ["3", "Wednesday", "Wed"],
  ["4", "Thursday", "Thu"],
  ["5", "Friday", "Fri"],
  ["6", "Saturday", "Sat"],
  ["7", "Sunday", "Sun"],
] as const;

type Props = {
  personnel: Personnel[];
};

export function PersonnelAvailabilitySection({
  personnel,
}: Props) {
  const { toast } = useToast();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [hours, setHours] = useState<StaffWorkingHours>(() =>
    normalizeStaffWorkingHours(),
  );
  const [color, setColor] = useState("#3b82f6");
  const [overrideDate, setOverrideDate] = useState("");
  const [overrideEnabled, setOverrideEnabled] = useState(true);
  const [overrideStart, setOverrideStart] = useState("09:00");
  const [overrideEnd, setOverrideEnd] = useState("17:00");
  const [saving, setSaving] = useState(false);

  const activePersonnel = useMemo(
    () => personnel.filter((person) => person.employmentStatus === "active"),
    [personnel],
  );
  const editing = activePersonnel.find((person) => person.id === expandedId);

  const toggle = (person: Personnel) => {
    if (expandedId === person.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(person.id);
    setHours(normalizeStaffWorkingHours(person.workingHours));
    setColor(person.calendarColor || "#3b82f6");
    setOverrideDate("");
  };

  const updateDay = (
    key: string,
    patch: Partial<StaffWorkingHours[string]>,
  ) => {
    setHours((current) => ({
      ...current,
      [key]: { ...current[key], ...patch },
    }));
  };

  const summary = (person: Personnel) => {
    const normalized = normalizeStaffWorkingHours(person.workingHours);
    const days = WEEKDAYS.filter(([key]) => normalized[key].enabled).map(
      ([, , short]) => t(short),
    );
    return days.length ? days.join(" · ") : t("Not working");
  };

  const addOverride = () => {
    if (!overrideDate) return;
    setHours((current) => ({
      ...current,
      [`date:${overrideDate}`]: {
        enabled: overrideEnabled,
        start: overrideStart,
        end: overrideEnd,
      },
    }));
    setOverrideDate("");
  };

  const save = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await updatePersonnel(editing.id, {
        workingHours: hours,
        weeklyHours: weeklyWorkingMinutes(hours) / 60,
        calendarColor: color,
      });
      toast({
        title: t("Availability saved"),
        description: t(
          "The staff calendar was updated.",
        ),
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
        "Set recurring working hours, breaks and personal schedule exceptions for each staff member.",
      )}
    >
      {activePersonnel.length === 0 ? (
        <SettingsEmptyState icon={CalendarClock}>
          {t("Add an active staff member to configure appointment availability.")}
        </SettingsEmptyState>
      ) : (
      <div className="korvin-staff-schedule-table">
        {activePersonnel.map((person) => {
            const open = expandedId === person.id;
            return (
              <div key={person.id} className="korvin-staff-schedule-row">
                <button
                  type="button"
                  className="korvin-staff-schedule-head"
                  aria-expanded={open}
                  onClick={() => toggle(person)}
                >
                  <span
                    className="korvin-schedule-dot"
                    style={{ "--staff-color": person.calendarColor || "#3b82f6" } as React.CSSProperties}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 text-left">
                    <strong>{person.preferredName || person.fullName}</strong>
                    <small>
                      {person.department || person.officialTitleLabelEn}
                    </small>
                  </span>
                  <span className="korvin-staff-schedule-summary">
                    {summary(person)}
                  </span>
                  <ChevronDown className="h-4 w-4" />
                </button>

                {open ? (
                  <div className="korvin-staff-schedule-editor">
                    <div>
                      <div className="korvin-staff-schedule-labels">
                        <span>{t("Day")}</span>
                        <span>{t("Start")}</span>
                        <span>{t("End")}</span>
                        <span>{t("Break start")}</span>
                        <span>{t("Break end")}</span>
                      </div>
                      {WEEKDAYS.map(([key, label]) => {
                        const day = hours[key];
                        return (
                          <div key={key} className="korvin-staff-schedule-day">
                            <label className="flex cursor-pointer items-center gap-2">
                              <Checkbox
                                checked={day.enabled}
                                onCheckedChange={(checked) =>
                                  updateDay(key, { enabled: checked === true })
                                }
                              />
                              <span className="text-[0.8125rem] font-medium">{t(label)}</span>
                            </label>
                            <Input
                              type="time"
                              value={day.start}
                              disabled={!day.enabled}
                              onChange={(event) =>
                                updateDay(key, { start: event.target.value })
                              }
                              aria-label={`${t(label)} ${t("Start")}`}
                            />
                            <Input
                              type="time"
                              value={day.end}
                              disabled={!day.enabled}
                              onChange={(event) =>
                                updateDay(key, { end: event.target.value })
                              }
                              aria-label={`${t(label)} ${t("End")}`}
                            />
                            <Input
                              type="time"
                              value={day.breakStart ?? ""}
                              disabled={!day.enabled}
                              onChange={(event) =>
                                updateDay(key, {
                                  breakStart: event.target.value || null,
                                })
                              }
                              aria-label={`${t(label)} ${t("Break start")}`}
                            />
                            <Input
                              type="time"
                              value={day.breakEnd ?? ""}
                              disabled={!day.enabled}
                              onChange={(event) =>
                                updateDay(key, {
                                  breakEnd: event.target.value || null,
                                })
                              }
                              aria-label={`${t(label)} ${t("Break end")}`}
                            />
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid gap-3">
                      <div className="space-y-1">
                        <h3 className="text-[0.8125rem] font-semibold">{t("Special staff schedule")}</h3>
                        <FieldHint>
                          {t(
                            "Override this person's regular hours or mark a personal day off.",
                          )}
                        </FieldHint>
                      </div>
                      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_8rem_8rem_auto] lg:items-center">
                        <DatePickerField
                          valueType="string"
                          value={overrideDate}
                          onChange={setOverrideDate}
                          placeholder={t("Pick a date")}
                        />
                        <label className="flex cursor-pointer items-center gap-2">
                          <Checkbox
                            checked={overrideEnabled}
                            onCheckedChange={(checked) =>
                              setOverrideEnabled(checked === true)
                            }
                          />
                          <span className="text-[0.8125rem]">{t("Working")}</span>
                        </label>
                        <Input
                          type="time"
                          value={overrideStart}
                          disabled={!overrideEnabled}
                          onChange={(event) =>
                            setOverrideStart(event.target.value)
                          }
                          aria-label={t("Start")}
                        />
                        <Input
                          type="time"
                          value={overrideEnd}
                          disabled={!overrideEnabled}
                          onChange={(event) => setOverrideEnd(event.target.value)}
                          aria-label={t("End")}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={addOverride}
                          disabled={!overrideDate}
                        >
                          <Plus />
                          {t("Add")}
                        </Button>
                      </div>
                      {Object.keys(hours).some((key) => key.startsWith("date:")) ? (
                      <ul className="divide-y divide-border rounded-md border border-border">
                        {Object.entries(hours)
                          .filter(([key]) => key.startsWith("date:"))
                          .map(([key, day]) => (
                            <li
                              key={key}
                              className="flex items-center justify-between gap-3 py-1 pl-3 pr-1 text-[0.8125rem]"
                            >
                              <span className="tabular-nums">
                                {formatDate(new Date(`${key.slice(5)}T12:00:00`), { dateStyle: "medium" })} · {day.enabled
                                  ? `${day.start}–${day.end}`
                                  : t("Day off")}
                              </span>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                onClick={() =>
                                  setHours((current) =>
                                    Object.fromEntries(
                                      Object.entries(current).filter(
                                        ([entryKey]) => entryKey !== key,
                                      ),
                                    ),
                                  )
                                }
                                aria-label={t("Remove special schedule")}
                              >
                                <Trash2 />
                              </Button>
                            </li>
                          ))}
                      </ul>
                      ) : null}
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
                      <Button type="button" onClick={() => void save()} loading={saving}>
                        <Save />
                        {t("Save staff schedule")}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
      </div>
      )}
    </SettingsSection>
  );
}
