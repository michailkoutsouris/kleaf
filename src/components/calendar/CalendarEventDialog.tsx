import { useRef, useState } from "react";

import {
  DEFAULT_CALENDAR_COLOR,
  DEFAULT_EVENT_COLOR,
  sourceTitle,
  toDateInputValue,
  type EventDialogPreset,
} from "@/components/calendar/calendar-shared";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { ColorInput } from "@/components/ui/color-input";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel, FieldSection, FieldToggle } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { CalendarIcon, PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  getEventPublicId,
  type CalendarEventFormValues,
  type CalendarEventRecord,
  type CalendarRecurrenceFrequency,
  type CalendarRecurrenceRule,
  type CalendarSourceId,
  type CalendarSourceRecord,
} from "@/lib/calendar-events";
import { saveCalendarEvent } from "@/lib/calendar-storage";
import { t } from "@/lib/i18n";

const REPEAT_FREQUENCY_OPTIONS: Array<{
  value: CalendarRecurrenceFrequency | "none";
  label: string;
}> = [
  { value: "none", label: "Does not repeat" },
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "yearly", label: "Yearly" },
];

const REPEAT_END_OPTIONS = [
  { value: "never", label: "Never" },
  { value: "on", label: "On date" },
  { value: "after", label: "After occurrences" },
] as const;

function getRecurrenceFields(recurrence?: CalendarRecurrenceRule) {
  return {
    repeatFrequency: recurrence?.frequency ?? "none",
    repeatInterval: recurrence?.interval ?? 1,
    repeatEndMode: recurrence?.until ? "on" : recurrence?.count ? "after" : "never",
    repeatUntil: recurrence?.until ?? "",
    repeatCount: recurrence?.count ?? 10,
    recurrence,
  } satisfies Pick<
    CalendarEventFormValues,
    | "repeatFrequency"
    | "repeatInterval"
    | "repeatEndMode"
    | "repeatUntil"
    | "repeatCount"
    | "recurrence"
  >;
}

function buildRecurrenceRule(
  values: CalendarEventFormValues,
): CalendarRecurrenceRule | undefined {
  if (!values.repeatFrequency || values.repeatFrequency === "none") {
    return undefined;
  }

  const recurrence: CalendarRecurrenceRule = {
    frequency: values.repeatFrequency,
    interval: Math.min(
      365,
      Math.max(1, Math.floor(Number(values.repeatInterval) || 1)),
    ),
  };

  if (values.repeatEndMode === "on" && values.repeatUntil) {
    recurrence.until = values.repeatUntil;
  }
  if (values.repeatEndMode === "after") {
    recurrence.count = Math.min(
      500,
      Math.max(1, Math.floor(Number(values.repeatCount) || 1)),
    );
  }

  return recurrence;
}

function getFormValues(
  event?: CalendarEventRecord,
  preset?: EventDialogPreset,
  defaultCalendarId: CalendarSourceId = "custom",
): CalendarEventFormValues {
  if (event) {
    const recurrenceFields = getRecurrenceFields(event.recurrence);
    return {
      id: getEventPublicId(event),
      calendarId: event.calendarId,
      title: event.title,
      description: event.description ?? "",
      location: event.location ?? "",
      startAt: event.recurrenceMasterStart ?? event.start,
      endAt: event.recurrenceMasterEnd ?? event.end ?? "",
      allDay: event.allDay,
      color: event.color ?? DEFAULT_EVENT_COLOR,
      notes: "",
      ...recurrenceFields,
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
    color: DEFAULT_EVENT_COLOR,
    notes: "",
    newCalendarTitle: "",
    newCalendarColor: DEFAULT_CALENDAR_COLOR,
    ...getRecurrenceFields(),
  };
}

/** A moment the form holds as an ISO string, for the date-and-time picker. */
function toDate(value: string | undefined) {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

type Errors = Partial<Record<"title" | "startAt" | "newCalendarTitle" | "repeatUntil", string>>;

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
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const formRef = useRef<HTMLDivElement>(null);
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
  const [isCreatingCalendar, setIsCreatingCalendar] = useState(false);
  const [errors, setErrors] = useState<Errors>({});

  // Filled while rendering, so every field mounts with the event's own value.
  const [filledFor, setFilledFor] = useState<{
    open: boolean;
    event?: CalendarEventRecord;
    preset?: EventDialogPreset;
  }>({ open: false });
  if (filledFor.open !== open || filledFor.event !== event || filledFor.preset !== preset) {
    setFilledFor({ open, event, preset });
    if (open) {
      setValues(getFormValues(event, preset, resolvedDefaultCalendarId));
      setIsCreatingCalendar(false);
      setErrors({});
    }
  }

  const repeats = Boolean(values.repeatFrequency && values.repeatFrequency !== "none");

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
    const newCalendarTitle = values.newCalendarTitle?.trim() ?? "";
    const refused: Errors = {
      title: values.title.trim() ? undefined : t("Title is required."),
      newCalendarTitle:
        isCreatingCalendar && !newCalendarTitle ? t("Calendar name is required.") : undefined,
      startAt: startAt ? undefined : t("Start date is required."),
      repeatUntil:
        repeats && values.repeatEndMode === "on" && !values.repeatUntil
          ? t("Repeat end date is required.")
          : undefined,
    };
    setErrors(refused);
    const firstRefused = (["title", "newCalendarTitle", "startAt", "repeatUntil"] as const).find(
      (key) => refused[key],
    );
    if (firstRefused) {
      formRef.current
        ?.querySelector<HTMLElement>(`[data-field="${firstRefused}"] :is(input, button)`)
        ?.focus();
      return;
    }
    const recurrence = buildRecurrenceRule(values);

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
        color: values.color || DEFAULT_EVENT_COLOR,
        recurrence,
        newCalendarTitle: isCreatingCalendar ? newCalendarTitle : undefined,
        newCalendarColor: isCreatingCalendar
          ? values.newCalendarColor || DEFAULT_CALENDAR_COLOR
          : undefined,
      });
      toast({
        title: event ? t("Event updated") : t("Event created"),
        description: event
          ? t("The event has been updated.")
          : t("The event has been added to your calendar."),
          actions: [toastLinks.calendar()],
      });
      onSaved();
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
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell
        title={event ? t("Edit Event") : t("Add Event")}
        contentClassName="max-w-3xl"
      >
        {/* A div, not a form: the calendar select's options arrive with the page's data (AGENTS.md, "Dialogs"). */}
        <div ref={formRef}>
          <FieldSection title={t("Event")}>
            <Field data-field="title">
              <FieldLabel htmlFor="calendar-event-title">
                {t("Title")} <span className="kleaf-dialog-required">*</span>
              </FieldLabel>
              <Input
                id="calendar-event-title"
                value={values.title}
                onChange={(inputEvent) => updateValue("title", inputEvent.target.value)}
                placeholder={t("Event title")}
                aria-required="true"
                aria-invalid={errors.title ? true : undefined}
                aria-describedby={errors.title ? "calendar-event-title-error" : undefined}
              />
              {errors.title ? (
                <FieldError id="calendar-event-title-error">{errors.title}</FieldError>
              ) : null}
            </Field>

            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
              <Field>
                <FieldLabel>{t("Calendar")}</FieldLabel>
                <Select
                  value={values.calendarId ?? resolvedDefaultCalendarId}
                  onValueChange={(value) => updateValue("calendarId", value as CalendarSourceId)}
                  disabled={isCreatingCalendar}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {calendars.map((calendar) => (
                      <SelectItem key={calendar.id} value={calendar.id}>
                        {sourceTitle(calendar)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Toggle
                variant="outline"
                pressed={isCreatingCalendar}
                onPressedChange={setIsCreatingCalendar}
              >
                <CalendarIcon />
                {t("New Calendar")}
              </Toggle>
            </div>

            {isCreatingCalendar ? (
              <div className="grid gap-4 md:grid-cols-2">
                <Field data-field="newCalendarTitle">
                  <FieldLabel htmlFor="calendar-event-new-calendar">
                    {t("Calendar name")} <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  <Input
                    id="calendar-event-new-calendar"
                    value={values.newCalendarTitle ?? ""}
                    onChange={(inputEvent) => updateValue("newCalendarTitle", inputEvent.target.value)}
                    placeholder={t("New Calendar")}
                    aria-required="true"
                    aria-invalid={errors.newCalendarTitle ? true : undefined}
                    aria-describedby={errors.newCalendarTitle ? "calendar-event-new-calendar-error" : undefined}
                  />
                  {errors.newCalendarTitle ? (
                    <FieldError id="calendar-event-new-calendar-error">{errors.newCalendarTitle}</FieldError>
                  ) : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="calendar-event-new-calendar-color">{t("Calendar color")}</FieldLabel>
                  <ColorInput
                    id="calendar-event-new-calendar-color"
                    value={values.newCalendarColor ?? DEFAULT_CALENDAR_COLOR}
                    onChange={(color) => updateValue("newCalendarColor", color)}
                  />
                </Field>
              </div>
            ) : null}
          </FieldSection>

          <FieldSection title={t("When")}>
            <FieldToggle label={t("All-day event")} htmlFor="calendar-all-day">
              <Switch id="calendar-all-day" checked={values.allDay} onCheckedChange={setAllDay} />
            </FieldToggle>

            <div className="grid gap-4 md:grid-cols-2">
              <div
                data-field="startAt"
                data-field-invalid={errors.startAt ? "true" : undefined}
                className="grid gap-1.5"
              >
                {values.allDay ? (
                  <DatePickerField
                    label={t("Start")}
                    required
                    valueType="string"
                    value={values.startAt}
                    onChange={(date) => updateValue("startAt", date)}
                  />
                ) : (
                  <DateTimePickerField
                    label={t("Start")}
                    required
                    value={toDate(values.startAt)}
                    onChange={(date) => updateValue("startAt", date ? date.toISOString() : "")}
                    placeholder={t("Pick date & time")}
                  />
                )}
                {errors.startAt ? <FieldError>{errors.startAt}</FieldError> : null}
              </div>
              {values.allDay ? (
                <DatePickerField
                  label={t("End")}
                  valueType="string"
                  value={values.endAt ?? ""}
                  onChange={(date) => updateValue("endAt", date)}
                />
              ) : (
                <DateTimePickerField
                  label={t("End")}
                  value={toDate(values.endAt)}
                  onChange={(date) => updateValue("endAt", date ? date.toISOString() : "")}
                  placeholder={t("Pick date & time")}
                />
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Repeats")}</FieldLabel>
                <Select
                  value={values.repeatFrequency ?? "none"}
                  onValueChange={(value) =>
                    setValues((current) => ({
                      ...current,
                      repeatFrequency: value as CalendarRecurrenceFrequency | "none",
                      repeatInterval: current.repeatInterval ?? 1,
                      repeatEndMode: current.repeatEndMode ?? "never",
                      repeatUntil: current.repeatUntil ?? "",
                      repeatCount: current.repeatCount ?? 10,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REPEAT_FREQUENCY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {t(option.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {repeats ? (
                <Field>
                  <FieldLabel htmlFor="calendar-repeat-interval">{t("Repeat every")}</FieldLabel>
                  <Input
                    id="calendar-repeat-interval"
                    type="number"
                    min={1}
                    max={365}
                    value={values.repeatInterval ?? 1}
                    onChange={(inputEvent) =>
                      updateValue("repeatInterval", Number(inputEvent.target.value) || 1)
                    }
                  />
                </Field>
              ) : null}
            </div>

            {repeats ? (
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>{t("Ends")}</FieldLabel>
                  <Select
                    value={values.repeatEndMode ?? "never"}
                    onValueChange={(value) =>
                      updateValue("repeatEndMode", value as CalendarEventFormValues["repeatEndMode"])
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {REPEAT_END_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {t(option.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                {values.repeatEndMode === "on" ? (
                  <div
                    data-field="repeatUntil"
                    data-field-invalid={errors.repeatUntil ? "true" : undefined}
                    className="grid gap-1.5"
                  >
                    <DatePickerField
                      label={t("Repeat until")}
                      required
                      valueType="string"
                      value={values.repeatUntil ?? ""}
                      onChange={(date) => updateValue("repeatUntil", date)}
                    />
                    {errors.repeatUntil ? <FieldError>{errors.repeatUntil}</FieldError> : null}
                  </div>
                ) : values.repeatEndMode === "after" ? (
                  <Field>
                    <FieldLabel htmlFor="calendar-repeat-count">{t("Occurrences")}</FieldLabel>
                    <Input
                      id="calendar-repeat-count"
                      type="number"
                      min={1}
                      max={500}
                      value={values.repeatCount ?? 10}
                      onChange={(inputEvent) =>
                        updateValue("repeatCount", Number(inputEvent.target.value) || 1)
                      }
                    />
                  </Field>
                ) : null}
              </div>
            ) : null}
          </FieldSection>

          <FieldSection title={t("Details")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="calendar-event-location">{t("Location")}</FieldLabel>
                <Input
                  id="calendar-event-location"
                  value={values.location ?? ""}
                  onChange={(inputEvent) => updateValue("location", inputEvent.target.value)}
                  placeholder={t("Location")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="calendar-event-color">{t("Color")}</FieldLabel>
                <ColorInput
                  id="calendar-event-color"
                  value={values.color ?? DEFAULT_EVENT_COLOR}
                  onChange={(color) => updateValue("color", color)}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="calendar-event-description">{t("Description")}</FieldLabel>
              <Textarea
                id="calendar-event-description"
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
            <Button type="button" onClick={() => void handleSubmit()} loading={isSaving} loadingLabel={t("Saving…")}>
              {event ? <FloppyDiskIcon /> : <PlusIcon />}
              {event ? t("Update Event") : t("Add Event")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </Dialog>
  );
}
