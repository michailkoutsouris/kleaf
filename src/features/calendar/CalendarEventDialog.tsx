import { useState, useId } from "react";

import {
  sourceTitle,
  toDateInputValue,
  type EventDialogPreset,
} from "./calendar-shared";
import { CalendarFormDialog } from "./LocalCalendarsDialog";
import { ColorInput } from "@/components/ui/color-input";
import { EntityPicker, useAddedRecords } from "@/components/ui/entity-picker";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, FieldToggle, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { CalendarIcon } from "@/components/ui/phosphor-icons";
import { RecurrenceFields, recurrenceError } from "@/components/ui/recurrence-fields";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  CUSTOM_CALENDAR_COLOR,
  getEventPublicId,
  type CalendarEventFormValues,
  type CalendarEventRecord,
  type CalendarSourceId,
  type CalendarSourceRecord,
} from "./calendar-events";
import { saveCalendarEvent } from "./calendar-storage";
import { t } from "@/lib/i18n";
import { useBusiness } from "@/context/BusinessContext";
import { dateInTimeZone, isCalendarDate } from "@/shared/business-dates";
import { parseDateTimeValue, toDateTimeValue } from "@/lib/formats";
import { useSave } from "@/hooks/use-save";
import { maxLengths } from "@/lib/validation";
import { calendarEventSchema } from "./form-schemas";
import { DEFAULT_EVENT_MS, DEFAULT_EVENT_START } from "@/shared/calendar";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

function getFormValues(
  event?: CalendarEventRecord,
  preset?: EventDialogPreset,
  defaultCalendarId: CalendarSourceId = "custom",
): CalendarEventFormValues {
  if (event) {
    return {
      id: getEventPublicId(event),
      expectedVersion: event.version,
      calendarId: event.calendarId,
      title: event.title,
      description: event.description ?? "",
      location: event.location ?? "",
      startAt: event.recurrenceMasterStart ?? event.start,
      endAt: event.recurrenceMasterEnd ?? event.end ?? "",
      allDay: event.allDay,
      color: event.color ?? CUSTOM_CALENDAR_COLOR,
      notes: "",
      recurrence: event.recurrence ?? null,
    };
  }

  const allDay = preset?.allDay ?? false;
  const startAt = allDay
    ? toDateInputValue(preset?.start ?? new Date())
    : (preset?.start ?? new Date()).toISOString();
  const endAt = preset?.end
    ? allDay
      ? toDateInputValue(preset.end)
      : preset.end.toISOString()
    : "";

  return {
    calendarId: preset?.calendarId ?? defaultCalendarId,
    title: "",
    description: "",
    location: "",
    startAt,
    endAt,
    allDay,
    color: CUSTOM_CALENDAR_COLOR,
    notes: "",
    recurrence: null,
  };
}

// Timed events store a UTC instant; the picker works in local wall time.
function localValueOf(instant: string | undefined) {
  const date = instant ? new Date(instant) : undefined;
  return date && !Number.isNaN(date.getTime()) ? toDateTimeValue(date) : "";
}

function instantOf(value: string) {
  return parseDateTimeValue(value)?.toISOString() ?? "";
}

const MAX = maxLengths(calendarEventSchema);

/** Add or edit one of the owner's own events, or a repeating series of them. */
export function CalendarEventDialog({
  open,
  event,
  preset,
  calendars,
  defaultCalendarId,
  onClose,
  onSaved,
}: {
  open: boolean;
  event?: CalendarEventRecord;
  preset?: EventDialogPreset;
  calendars: CalendarSourceRecord[];
  defaultCalendarId?: CalendarSourceId;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const { timeZone } = useBusiness();
  const uid = useId();
  const form = useFormErrors<string>();
  const { fields, errors } = form;
  const resolvedDefaultCalendarId =
    event?.calendarId ??
    preset?.calendarId ??
    defaultCalendarId ??
    calendars.find((calendar) => calendar.id === "custom")?.id ??
    calendars[0]?.id ??
    "custom";
  const [values, setValues] = useState<CalendarEventFormValues>(() =>
    getFormValues(event, preset, resolvedDefaultCalendarId),
  );
  const { saving: isSaving, save, conflictDialog } = useSave();
  // A calendar made from the sidecar is listed (and picked) before the list refreshes.
  const [allCalendars, addCalendar] = useAddedRecords(calendars, (calendar) => calendar.id);

  useFormFill(open, [event, preset], () => {
    setValues(getFormValues(event, preset, resolvedDefaultCalendarId));
    form.reset();
  });

  const updateValue = <K extends keyof CalendarEventFormValues>(
    key: K,
    value: CalendarEventFormValues[K],
  ) => {
    setValues((current) => ({ ...current, [key]: value }));
    form.clear(key);
  };

  const handleSubmit = async () => {
    const data = form.check(
      calendarEventSchema,
      { title: values.title, startAt: values.startAt },
      { also: { repeatUntil: recurrenceError(values.recurrence ?? null) } },
    );
    if (!data) return;
    const { startAt } = data;
    const endAt = values.endAt || undefined;
    await save(
      async (atVersion) => {
        await saveCalendarEvent({
          ...values,
          expectedVersion: atVersion ?? values.expectedVersion,
          title: data.title,
          calendarId: values.calendarId ?? resolvedDefaultCalendarId,
          description: values.description?.trim() || undefined,
          location: values.location?.trim() || undefined,
          startAt,
          endAt,
          allDay: values.allDay,
          color: values.color || CUSTOM_CALENDAR_COLOR,
        });
        recordSavedToast("calendar_event", { isNew: !event, name: data.title });
      },
      {
        silent: true,
        errorTitle: t("Couldn't save event"),
        onSaved: () => {
          onSaved?.();
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  const setAllDay = (checked: boolean) => {
    setValues((current) => {
      if (checked) {
        return {
          ...current,
          allDay: true,
          startAt: toDateInputValue(current.startAt),
          endAt: current.endAt ? toDateInputValue(current.endAt) : "",
        };
      }
      const start = current.startAt
        ? new Date(`${current.startAt}T${DEFAULT_EVENT_START}`)
        : new Date();
      const end = current.endAt
        ? new Date(new Date(`${current.endAt}T${DEFAULT_EVENT_START}`).getTime() + DEFAULT_EVENT_MS)
        : new Date(start.getTime() + DEFAULT_EVENT_MS);
      return {
        ...current,
        allDay: false,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      };
    });
  };

  return (
    <>
    <FormDialogShell fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={[
        {
          id: "calendar",
          label: t("New calendar"),
          icon: CalendarIcon,
          render: ({ close }) => (
            <CalendarFormDialog
              open
              calendar={null}
              onClose={close}
              onSaved={(created) => {
                addCalendar(created);
                updateValue("calendarId", created.id);
              }}
            />
          ),
        },
      ]}
      title={dialogWording("calendar_event", !event).title}
      size="3xl"
    >
      <div>
        <FieldSection title={t("Event")}>
          <Field name="title">
            <FieldLabel htmlFor={`${uid}-calendar-event-title`} required>
              {t("Title")}
            </FieldLabel>
            <Input
              id={`${uid}-calendar-event-title`}
              value={values.title}
              onChange={(inputEvent) => updateValue("title", inputEvent.target.value)}
              placeholder={t("Event title")}
              maxLength={MAX.title}
              aria-required="true"
              aria-invalid={errors.title ? true : undefined}
              aria-describedby={errors.title ? `${uid}-calendar-event-title-error` : undefined}
            />
            {errors.title ? (
              <FieldError id={`${uid}-calendar-event-title-error`}>{errors.title}</FieldError>
            ) : null}
          </Field>

          <EntityPicker
            id={`${uid}-calendar`}
            label={t("Calendar")}
            options={allCalendars.map((calendar) => ({ value: calendar.id, label: sourceTitle(calendar) }))}
            value={values.calendarId ?? resolvedDefaultCalendarId}
            onChange={(value) => updateValue("calendarId", value as CalendarSourceId)}
          />
        </FieldSection>

        <FieldSection title={t("When")}>
          <FieldToggle label={t("All-day event")} htmlFor={`${uid}-calendar-all-day`}>
            <Switch id={`${uid}-calendar-all-day`} checked={values.allDay} onCheckedChange={setAllDay} />
          </FieldToggle>

          <FieldRow>
            {values.allDay ? (
              <DatePickerField
                name="startAt"
                label={t("Start")}
                required
                error={errors.startAt}
                value={values.startAt}
                onChange={(date) => updateValue("startAt", date)}
              />
            ) : (
              <DateTimePickerField
                name="startAt"
                label={t("Start")}
                required
                error={errors.startAt}
                value={localValueOf(values.startAt)}
                onChange={(value) => updateValue("startAt", instantOf(value))}
              />
            )}
            {values.allDay ? (
              <DatePickerField
                label={t("End")}
                clearable
                value={values.endAt ?? ""}
                onChange={(date) => updateValue("endAt", date)}
              />
            ) : (
              <DateTimePickerField
                label={t("End")}
                clearable
                value={localValueOf(values.endAt)}
                onChange={(value) => updateValue("endAt", instantOf(value))}
              />
            )}
          </FieldRow>

          <RecurrenceFields
            value={values.recurrence ?? null}
            onChange={(recurrence) => {
              updateValue("recurrence", recurrence);
              form.clear("repeatUntil");
            }}
            firstDate={
              values.allDay || isCalendarDate(values.startAt)
                ? values.startAt.slice(0, 10)
                : Number.isNaN(Date.parse(values.startAt))
                  ? ""
                  : dateInTimeZone(timeZone, new Date(values.startAt))
            }
            error={errors.repeatUntil}
          />
        </FieldSection>

        <FieldSection title={t("Details")}>
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-calendar-event-location`}>{t("Location")}</FieldLabel>
              <Input
                id={`${uid}-calendar-event-location`}
                value={values.location ?? ""}
                onChange={(inputEvent) => updateValue("location", inputEvent.target.value)}
                placeholder={t("Location")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-calendar-event-color`}>{t("Color")}</FieldLabel>
              <ColorInput
                id={`${uid}-calendar-event-color`}
                value={values.color ?? CUSTOM_CALENDAR_COLOR}
                onChange={(color) => updateValue("color", color)}
              />
            </Field>
          </FieldRow>
          <Field>
            <FieldLabel htmlFor={`${uid}-calendar-event-description`}>{t("Description")}</FieldLabel>
            <Textarea
              id={`${uid}-calendar-event-description`}
              value={values.description ?? ""}
              onChange={(inputEvent) => updateValue("description", inputEvent.target.value)}
              rows={3}
              maxLength={MAX.description}
              placeholder={t("Event details")}
            />
          </Field>
        </FieldSection>

        <FormDialogFooter cancel="Cancel" busy={isSaving}>
          <SaveButton isNew={!event} onClick={() => void handleSubmit()} loading={isSaving}>
            {dialogWording("calendar_event", !event).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
}
