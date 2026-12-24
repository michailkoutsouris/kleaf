import { useId } from "react";

import { DatePickerField } from "@/components/ui/date-picker-field";
import { Field, FieldLabel, FieldRow } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { weekdayName, weekdaysInOrder } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { isoWeekday, RECURRENCE_LIMITS, type RecurrenceFrequency, type RecurrenceRule } from "@/shared/recurrence";
import { RECURRENCE_FREQUENCIES } from "@/shared/vocabularies";

/** How often something repeats: Daily, Weekly, Monthly, Yearly. */
const RECURRENCE_FREQUENCY = defineVocabulary(RECURRENCE_FREQUENCIES.entries);

const EVERY_KEYS: Record<RecurrenceFrequency, string> = {
  daily: "Every {{count}} days",
  weekly: "Every {{count}} weeks",
  monthly: "Every {{count}} months",
  yearly: "Every {{count}} years",
};

/** Short human description of a repeat rule ("Monthly", "Every 3 months"). */
export const recurrenceLabel = (rule: RecurrenceRule): string =>
  rule.interval <= 1 ? RECURRENCE_FREQUENCY.label(rule.frequency) : t(EVERY_KEYS[rule.frequency], { count: rule.interval });

/**
 * A repeat as a form holds it: `until: ""` is "ends on a date" before the date
 * is picked. Send it through normalizeRecurrence (src/shared/recurrence.ts),
 * which drops that and clamps the numbers to the shared limits.
 */
export type RecurrenceDraft = RecurrenceRule | null;

/** What a form refuses about a repeat, as the field's error: an end date not picked yet. */
export const recurrenceError = (draft: RecurrenceDraft): string | undefined =>
  draft?.until === "" ? t("Repeat end date is required.") : undefined;

type EndMode = "never" | "on" | "after";
const endModeOf = (draft: RecurrenceRule): EndMode =>
  draft.until !== undefined ? "on" : draft.count !== undefined ? "after" : "never";

/**
 * THE repeat editor of a calendar event, staff availability entry, recurring
 * expense or recurring sale: how often, every how many, on which weekdays (for a weekly repeat,
 * unless `weekdays={false}`) and when it ends. `name` is the end date's field
 * in the form's field registry.
 */
export function RecurrenceFields({
  value,
  onChange,
  firstDate,
  weekdays = true,
  required = false,
  error,
  name = "repeatUntil",
}: {
  value: RecurrenceDraft;
  onChange: (next: RecurrenceDraft) => void;
  /** The first date ("YYYY-MM-DD"): a weekly repeat falls on its weekday until others are picked. */
  firstDate?: string;
  weekdays?: boolean;
  /** True when the record always repeats (recurring expenses and sales): hides "Does not repeat". */
  required?: boolean;
  error?: string;
  name?: string;
}) {
  const uid = useId();
  const firstWeekday = firstDate ? isoWeekday(firstDate) : undefined;
  const pickedWeekdays = value?.weekdays?.length ? value.weekdays : firstWeekday ? [firstWeekday] : [];
  const setEndMode = (mode: EndMode) => {
    if (!value) return;
    const { until: _until, count: _count, ...rest } = value;
    onChange(mode === "on" ? { ...rest, until: "" } : mode === "after" ? { ...rest, count: RECURRENCE_LIMITS.count.initial } : rest);
  };

  return (
    <>
      <FieldRow>
        <Field>
          <FieldLabel htmlFor={`${uid}-frequency`}>{t("Repeats")}</FieldLabel>
          <Select
            value={value?.frequency ?? ""}
            none={required ? undefined : t("Does not repeat")}
            onValueChange={(frequency) =>
              onChange(frequency ? { interval: 1, ...value, frequency: frequency as RecurrenceFrequency } : null)
            }
          >
            <SelectTrigger id={`${uid}-frequency`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectOptions options={RECURRENCE_FREQUENCY.options()} />
            </SelectContent>
          </Select>
        </Field>
        {value ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-interval`}>{t("Repeat every")}</FieldLabel>
            <NumberInput
              id={`${uid}-interval`}
              min={RECURRENCE_LIMITS.interval.min}
              max={RECURRENCE_LIMITS.interval.max}
              value={value.interval}
              onChange={(event) => onChange({ ...value, interval: Number(event.target.value) || RECURRENCE_LIMITS.interval.min })}
            />
          </Field>
        ) : null}
      </FieldRow>

      {value && weekdays && value.frequency === "weekly" ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Repeats")}>
          {weekdaysInOrder().map((day) => (
            <Toggle
              key={day}
              size="sm"
              variant="outline"
              pressed={pickedWeekdays.includes(day)}
              onPressedChange={(pressed) => {
                const next = pressed ? [...pickedWeekdays, day] : pickedWeekdays.filter((picked) => picked !== day);
                onChange({ ...value, weekdays: next.length ? next.sort() : undefined });
              }}
            >
              {weekdayName(day, "short")}
            </Toggle>
          ))}
        </div>
      ) : null}

      {value ? (
        <FieldRow>
          <Field>
            <FieldLabel htmlFor={`${uid}-ends`}>{t("Ends")}</FieldLabel>
            <Select value={endModeOf(value)} onValueChange={(mode) => setEndMode(mode as EndMode)}>
              <SelectTrigger id={`${uid}-ends`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="never">{t("Never")}</SelectItem>
                <SelectItem value="on">{t("On date")}</SelectItem>
                <SelectItem value="after">{t("After occurrences")}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {value.until !== undefined ? (
            <DatePickerField
              name={name}
              label={t("Repeat until")}
              required
              error={error}
              value={value.until}
              onChange={(until) => onChange({ ...value, until })}
            />
          ) : value.count !== undefined ? (
            <Field>
              <FieldLabel htmlFor={`${uid}-count`}>{t("Occurrences")}</FieldLabel>
              <NumberInput
                id={`${uid}-count`}
                min={RECURRENCE_LIMITS.count.min}
                max={RECURRENCE_LIMITS.count.max}
                value={value.count}
                onChange={(event) => onChange({ ...value, count: Number(event.target.value) || RECURRENCE_LIMITS.count.min })}
              />
            </Field>
          ) : null}
        </FieldRow>
      ) : null}
    </>
  );
}
