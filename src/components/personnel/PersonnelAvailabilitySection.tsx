import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  ChevronDown,
  Plus,
  Save,
  Trash2,
} from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { useToast } from "@/hooks/use-toast";
import {
  normalizeStaffWorkingHours,
  weeklyWorkingMinutes,
  type StaffWorkingHours,
} from "@/lib/appointment-scheduling";
import { t } from "@/lib/i18n";
import {
  updatePersonnel,
  type Personnel,
} from "@/lib/storage";
import { cn } from "@/lib/utils";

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
  canEdit: boolean;
};

export function PersonnelAvailabilitySection({
  personnel,
  canEdit,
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
          "The staff calendar and public booking availability were updated.",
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
    <section className="space-y-4 section-change">
      <SectionHeader
        title={t("Working hours")}
        description={t(
          "Set recurring working hours, breaks and personal schedule exceptions for each staff member.",
        )}
      />

      <div className="korvin-staff-schedule-table">
        {activePersonnel.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">
            {t("Add an active staff member to configure appointment availability.")}
          </div>
        ) : (
          activePersonnel.map((person) => {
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
                    className="korvin-staff-schedule-color"
                    style={{
                      backgroundColor: person.calendarColor || "#3b82f6",
                    }}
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
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 transition-transform",
                      open && "rotate-180",
                    )}
                  />
                </button>

                {open ? (
                  <div className="korvin-staff-schedule-editor">
                    <div className="space-y-2">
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
                          <div
                            key={key}
                            className={cn(
                              "korvin-staff-schedule-day",
                              day.enabled && "is-active",
                            )}
                          >
                            <label className="flex items-center gap-2 text-sm font-medium">
                              <Checkbox
                                checked={day.enabled}
                                disabled={!canEdit}
                                onCheckedChange={(checked) =>
                                  updateDay(key, { enabled: checked === true })
                                }
                              />
                              {t(label)}
                            </label>
                            <Input
                              type="time"
                              value={day.start}
                              disabled={!canEdit || !day.enabled}
                              onChange={(event) =>
                                updateDay(key, { start: event.target.value })
                              }
                              aria-label={`${t(label)} ${t("Start")}`}
                            />
                            <Input
                              type="time"
                              value={day.end}
                              disabled={!canEdit || !day.enabled}
                              onChange={(event) =>
                                updateDay(key, { end: event.target.value })
                              }
                              aria-label={`${t(label)} ${t("End")}`}
                            />
                            <Input
                              type="time"
                              value={day.breakStart ?? ""}
                              disabled={!canEdit || !day.enabled}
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
                              disabled={!canEdit || !day.enabled}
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

                    <div className="korvin-staff-schedule-section">
                      <div>
                        <p className="font-medium">{t("Special staff schedule")}</p>
                        <p className="text-xs text-muted-foreground">
                          {t(
                            "Override this person's regular hours or mark a personal day off.",
                          )}
                        </p>
                      </div>
                      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_8rem_8rem_auto] lg:items-center">
                        <DatePickerField
                          valueType="string"
                          value={overrideDate}
                          onChange={setOverrideDate}
                          placeholder={t("Pick a date")}
                        />
                        <label className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={overrideEnabled}
                            onCheckedChange={(checked) =>
                              setOverrideEnabled(checked === true)
                            }
                          />
                          {t("Working")}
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
                      <div className="grid gap-2 md:grid-cols-2">
                        {Object.entries(hours)
                          .filter(([key]) => key.startsWith("date:"))
                          .map(([key, day]) => (
                            <div
                              key={key}
                              className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm"
                            >
                              <span>
                                {key.slice(5)} · {day.enabled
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
                            </div>
                          ))}
                      </div>
                    </div>

                    <div className="korvin-staff-schedule-section">
                      <div className="max-w-xs space-y-2">
                        <FieldLabel htmlFor={`staff-color-${person.id}`}>
                          {t("Calendar color")}
                        </FieldLabel>
                        <Input
                          id={`staff-color-${person.id}`}
                          type="color"
                          value={color}
                          disabled={!canEdit}
                          onChange={(event) => setColor(event.target.value)}
                          className="h-10 w-full"
                        />
                      </div>
                    </div>

                    {canEdit ? (
                      <Button
                        type="button"
                        className="w-full"
                        onClick={() => void save()}
                        disabled={saving}
                      >
                        <Save />
                        {saving ? t("Saving...") : t("Save staff schedule")}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
