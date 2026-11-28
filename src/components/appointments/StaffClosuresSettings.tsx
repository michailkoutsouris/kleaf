import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateRangePicker, type DateRangeValue } from "@/components/ui/date-range-picker";
import { Field, FieldError, FieldLabel, FieldSection, FieldToggle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Plus, Save, Trash2 } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsPanel, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  type StaffClosureRecurrence,
  type StaffClosureRule,
} from "@/lib/appointment-scheduling";
import { saveScheduleSettings } from "@/lib/appointments-storage";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api as rpcApi } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Personnel } from "@/lib/storage";

type ScheduleSettingsResponse = {
  schedule?: { staffClosures?: StaffClosureRule[] };
};

type Props = {
  personnel: Personnel[];
};

const WEEKDAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
] as const;

export function StaffClosuresSettings({ personnel }: Props) {
  const { toast } = useToast();
  const { data } = useRpcQuery<ScheduleSettingsResponse>(
    rpcApi.settings.getSettings,
    {},
  );
  const [rules, setRules] = useState<StaffClosureRule[]>([]);
  const [range, setRange] = useState<DateRangeValue>({});
  const [staffIds, setStaffIds] = useState<string[]>([]);
  const [allDay, setAllDay] = useState(true);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [recurrence, setRecurrence] =
    useState<StaffClosureRecurrence>("none");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);
  // Shown under a field once Add closure is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"staff" | "range" | "end", string>>>({});

  useEffect(() => {
    if (data?.schedule?.staffClosures) {
      setRules(data.schedule.staffClosures);
    }
  }, [data?.schedule?.staffClosures]);

  const activePersonnel = useMemo(
    () => personnel.filter((person) => person.employmentStatus === "active"),
    [personnel],
  );
  const nameById = useMemo(
    () =>
      new Map(
        personnel.map((person) => [
          person.id,
          person.preferredName || person.fullName,
        ]),
      ),
    [personnel],
  );

  const addRule = () => {
    const refused = {
      staff: staffIds.length === 0 ? t("Choose at least one staff member and a date range.") : undefined,
      range: !range.from || !range.to ? t("Choose at least one staff member and a date range.") : undefined,
      end: !allDay && end <= start ? t("End time must be after start time") : undefined,
    };
    setErrors(refused);
    if (refused.staff || refused.range || refused.end) return;
    const recurrenceWeekdays =
      recurrence === "weekly"
        ? weekdays.length
          ? weekdays
          : [new Date(`${range.from}T12:00:00`).getDay() || 7]
        : undefined;
    setRules((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        staffIds,
        dateFrom: range.from!,
        dateTo: range.to!,
        allDay,
        start,
        end,
        recurrence,
        weekdays: recurrenceWeekdays,
        label: label.trim() || undefined,
      },
    ]);
    setRange({});
    setStaffIds([]);
    setLabel("");
    setWeekdays([]);
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveScheduleSettings({ staffClosures: rules });
      toast({
        title: t("Staff closures saved"),
        description: t("The selected staff schedules were updated."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save staff closures"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const changed = JSON.stringify(rules) !== JSON.stringify(data?.schedule?.staffClosures ?? []);

  return (
    <SettingsSection
      title={t("Staff closures")}
      description={t(
        "Block one or more staff members for a date span, a partial day or a recurring pattern.",
      )}
      actions={
        <Button type="button" onClick={() => void save()} loading={saving} disabled={!changed}>
          <Save />
          {t("Save staff closures")}
        </Button>
      }
    >
      <SettingsPanel>
        {rules.length === 0 ? (
          <p className="px-4 py-4 text-[0.8125rem] text-muted-foreground sm:px-5">
            {t("No staff closures configured.")}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rules.map((rule) => (
              <li key={rule.id} className="flex items-center gap-3 py-2 pl-4 pr-2 sm:pl-5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[0.8125rem] font-medium">
                    {rule.staffIds.map((id) => nameById.get(id) || id).join(", ")}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatDate(new Date(`${rule.dateFrom}T12:00:00`), { dateStyle: "medium" })} –{" "}
                    {formatDate(new Date(`${rule.dateTo}T12:00:00`), { dateStyle: "medium" })} · {t(
                      rule.recurrence === "weekly"
                        ? "Weekly"
                        : rule.recurrence === "monthly"
                          ? "Monthly"
                          : "No recurrence",
                    )} · {rule.allDay ? t("All day") : `${rule.start}–${rule.end}`}
                    {rule.label ? ` · ${rule.label}` : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    setRules((current) => current.filter((item) => item.id !== rule.id))
                  }
                  aria-label={t("Remove closure")}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-border px-4 sm:px-5">
          <FieldSection title={t("Add closure")}>
            <Field data-field-invalid={errors.staff ? "true" : undefined}>
              <FieldLabel>
                {t("Staff members")} <span className="korvin-dialog-required">*</span>
              </FieldLabel>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {activePersonnel.map((person) => (
                  <label key={person.id} className="flex min-h-7 cursor-pointer items-center gap-2 text-[0.8125rem]">
                    <Checkbox
                      checked={staffIds.includes(person.id)}
                      onCheckedChange={(checked) => {
                        setErrors((current) => ({ ...current, staff: undefined }));
                        setStaffIds((current) =>
                          checked === true
                            ? [...new Set([...current, person.id])]
                            : current.filter((id) => id !== person.id),
                        );
                      }}
                    />
                    <span className="truncate">{person.preferredName || person.fullName}</span>
                  </label>
                ))}
              </div>
              {errors.staff ? <FieldError>{errors.staff}</FieldError> : null}
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field data-field-invalid={errors.range ? "true" : undefined}>
                <FieldLabel>
                  {t("Date range")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <DateRangePicker
                  value={range}
                  onChange={(next) => {
                    setRange(next);
                    setErrors((current) => ({ ...current, range: undefined }));
                  }}
                  placeholder={t("Pick a date range")}
                  className="w-full"
                />
                {errors.range ? <FieldError>{errors.range}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel>{t("Recurrence")}</FieldLabel>
                <Select
                  value={recurrence}
                  onValueChange={(value) => setRecurrence(value as StaffClosureRecurrence)}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("No recurrence")}</SelectItem>
                    <SelectItem value="weekly">{t("Weekly")}</SelectItem>
                    <SelectItem value="monthly">{t("Monthly")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            {recurrence === "weekly" ? (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Recurrence")}>
                {WEEKDAYS.map(([day, dayLabel]) => (
                  <Button
                    key={day}
                    type="button"
                    size="sm"
                    variant={weekdays.includes(day) ? "secondary" : "outline"}
                    aria-pressed={weekdays.includes(day)}
                    onClick={() =>
                      setWeekdays((current) =>
                        current.includes(day)
                          ? current.filter((value) => value !== day)
                          : [...current, day],
                      )
                    }
                  >
                    {t(dayLabel)}
                  </Button>
                ))}
              </div>
            ) : null}
            <FieldToggle label={t("All day")} htmlFor="staff-closure-all-day">
              <Switch id="staff-closure-all-day" checked={allDay} onCheckedChange={setAllDay} />
            </FieldToggle>
            {allDay ? null : (
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="staff-closure-start">{t("Start")}</FieldLabel>
                  <Input
                    id="staff-closure-start"
                    type="time"
                    value={start}
                    onChange={(event) => setStart(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="staff-closure-end">{t("End")}</FieldLabel>
                  <Input
                    id="staff-closure-end"
                    type="time"
                    value={end}
                    onChange={(event) => {
                      setEnd(event.target.value);
                      setErrors((current) => ({ ...current, end: undefined }));
                    }}
                    aria-invalid={errors.end ? true : undefined}
                    aria-describedby={errors.end ? "staff-closure-end-error" : undefined}
                  />
                  {errors.end ? <FieldError id="staff-closure-end-error">{errors.end}</FieldError> : null}
                </Field>
              </div>
            )}
            <Field>
              <FieldLabel htmlFor="staff-closure-label">{t("Notes")}</FieldLabel>
              <Input
                id="staff-closure-label"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder={t("Optional closure label")}
                maxLength={200}
              />
            </Field>
            <div className="flex justify-end">
              <Button type="button" variant="outline" onClick={addRule}>
                <Plus />
                {t("Add closure")}
              </Button>
            </div>
          </FieldSection>
        </div>
      </SettingsPanel>
    </SettingsSection>
  );
}
