import { useRef, useState, useId } from "react";

import {
  sourceTitle,
  toDateInputValue,
  type EventDialogPreset,
} from "@/components/calendar/calendar-shared";
import { Button } from "@/components/ui/button";
import { CalendarFormDialog } from "@/components/calendar/LocalCalendarsDialog";
import { ColorInput } from "@/components/ui/color-input";
import { useAddedRecords } from "@/components/ui/entity-picker";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, FieldToggle, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input, NumberInput } from "@/components/ui/input";
import { CalendarIcon, PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RecurrenceFields, recurrenceError } from "@/components/ui/recurrence-fields";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  CUSTOM_CALENDAR_COLOR,
  getEventPublicId,
  type CalendarEventFormValues,
  type CalendarEventRecord,
  type CalendarSourceId,
  type CalendarSourceRecord,
} from "@/lib/calendar-events";
import { saveCalendarEvent } from "@/lib/calendar-storage";
import { t } from "@/lib/i18n";
import { parseDateTimeValue, toDateTimeValue } from "@/lib/formats";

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

/** A moment the form holds as an ISO string, for the date-and-time picker. */
// Timed events store a UTC instant; the picker works in local wall time.
function localValueOf(instant: string | undefined) {
  const date = instant ? new Date(instant) : undefined;
  return date && !Number.isNaN(date.getTime()) ? toDateTimeValue(date) : "";
}

function instantOf(value: string) {
  return parseDateTimeValue(value)?.toISOString() ?? "";
}

type Errors = Partial<Record<"title" | "startAt" | "repeatUntil", string>>;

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
  const uid = useId();
  const fields = useFieldRegistry();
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
  const [isSaving, setIsSaving] = useState(false);
  // A calendar made from the sidecar is listed (and picked) before the list refreshes.
  const [allCalendars, addCalendar] = useAddedRecords(calendars, (calendar) => calendar.id);
  const [errors, setErrors] = useState<Errors>({});

  useFormFill(open, [event, preset], () => {
    setValues(getFormValues(event, preset, resolvedDefaultCalendarId));
    setErrors({});
  });

  const updateValue = <K extends keyof CalendarEventFormValues>(
    key: K,
    value: CalendarEventFormValues[K],
  ) => {
    setValues((current) => ({ ...current, [key]: value }));
    if (key in errors) setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const handleSubmit = async () => {
    const startAt = values.startAt;
    const endAt = values.endAt || undefined;
    const refused: Errors = {
      title: values.title.trim() ? undefined : t("Title is required."),
      startAt: startAt ? undefined : t("Start date is required."),
      repeatUntil: recurrenceError(values.recurrence),
    };
    setErrors(refused);
    const firstRefused = (["title", "startAt", "repeatUntil"] as const).find(
      (key) => refused[key],
    );
    if (firstRefused) {
      fields.focus(firstRefused);
      return;
    }
    setIsSaving(true);
    try {
      await saveCalendarEvent({
        ...values,
        title: values.title.trim(),
        calendarId: values.calendarId ?? resolvedDefaultCalendarId,
        description: values.description?.trim() || undefined,
        location: values.location?.trim() || undefined,
        startAt,
        endAt,
        allDay: values.allDay,
        color: values.color || CUSTOM_CALENDAR_COLOR,
      });
      toast({
        title: event ? t("Event updated") : t("Event created"),
        description: event
          ? t("The event has been updated.")
          : t("The event has been added to your calendar."),
          actions: [toastLinks.calendar()],
      });
      onSaved?.();
      onClose();
    } catch (error) {
      console.error("Failed to save calendar event", error);
      toast({
        title: t("Couldn't save event"),
        description: t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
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
        ? new Date(`${current.startAt}T09:00:00`)
        : new Date();
      const end = current.endAt
        ? new Date(`${current.endAt}T10:00:00`)
        : new Date(start.getTime() + 60 * 60 * 1000);
      return {
        ...current,
        allDay: false,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      };
    });
  };

  return (
    <FormDialogShell fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={[
        {
          id: "calendar",
          label: t("New Calendar"),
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
      title={event ? t("Edit Event") : t("Add Event")}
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
              aria-required="true"
              aria-invalid={errors.title ? true : undefined}
              aria-describedby={errors.title ? `${uid}-calendar-event-title-error` : undefined}
            />
            {errors.title ? (
              <FieldError id={`${uid}-calendar-event-title-error`}>{errors.title}</FieldError>
            ) : null}
          </Field>

          <Field>
            <FieldLabel>{t("Calendar")}</FieldLabel>
            <Select
              value={values.calendarId ?? resolvedDefaultCalendarId}
              onValueChange={(value) => updateValue("calendarId", value as CalendarSourceId)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {allCalendars.map((calendar) => (
                  <SelectItem key={calendar.id} value={calendar.id}>
                    {sourceTitle(calendar)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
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
                placeholder={t("Pick date & time")}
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
                placeholder={t("Pick date & time")}
              />
            )}
          </FieldRow>

          <RecurrenceFields
            value={values.recurrence}
            onChange={(recurrence) => updateValue("recurrence", recurrence)}
            firstDate={values.startAt.slice(0, 10)}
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
              placeholder={t("Event details")}
            />
          </Field>
        </FieldSection>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button type="submit" onClick={() => void handleSubmit()} loading={isSaving} loadingLabel={t("Saving…")}>
            {event ? <FloppyDiskIcon /> : <PlusIcon />}
            {event ? t("Update Event") : t("Add Event")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
}
