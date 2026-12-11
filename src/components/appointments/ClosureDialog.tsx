import { useId, useState } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { STAFF_AVAILABILITY_KIND } from "@/components/appointments/appointment-ui";
import { useStaffPicker } from "@/components/personnel/staff-picker";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { DateTimePickerField, TimePickerField } from "@/components/ui/datetime-picker-field";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldLabel, FieldRow, FieldSection, FieldToggle, NOTES_MAX, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { RecurrenceFields, recurrenceError, type RecurrenceDraft } from "@/components/ui/recurrence-fields";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toDateTimeValue, toDateValue } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { Personnel } from "@/lib/personnel-storage";
import {
  deleteStaffAvailability,
  saveStaffAvailability,
  type StaffAvailabilityRecord,
} from "@/lib/staff-availability-storage";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { normalizeRecurrence } from "@/shared/recurrence";
import { businessDayHours, readScheduleSettings, type StaffAvailability } from "@/shared/schedule";
import { useSettings } from "@/context/BusinessContext";

type Props = {
  open: boolean;
  onClose: () => void;
  closure?: StaffAvailabilityRecord;
  personnel: Personnel[];
  /** Where a new entry starts: the stretch dragged on the schedule. */
  initial?: { start?: Date; end?: Date; personnelId?: string };
};

const timeOf = (date: Date) => toDateTimeValue(date).slice(11);

type ErrorKey = "staff" | "start" | "end" | "repeatUntil";

/** THE editor of a staff member's availability entry: time off (once or repeating) or special hours. */
export default function ClosureDialog({ open, onClose, closure, personnel, initial }: Props) {
  const uid = useId();
  const fields = useFieldRegistry();
  const { data: settings } = useSettings();
  const [personnelId, setPersonnelId] = useState("");
  const [kind, setKind] = useState<StaffAvailability["kind"]>("off");
  const [allDay, setAllDay] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [recurrence, setRecurrence] = useState<RecurrenceDraft>(null);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<ErrorKey, string>>>({});
  const clearError = (key: ErrorKey) => setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

  useFormFill(open, [closure?.id, initial?.start], () => {
    const start = initial?.start;
    const end = initial?.end ?? start;
    // A new entry starts as the business's hours that day.
    const open = businessDayHours(readScheduleSettings({ data: settings }), start ? toDateValue(start) : toDateValue(new Date()));
    setPersonnelId(closure?.personnelId ?? initial?.personnelId ?? "");
    setKind(closure?.kind ?? "off");
    setAllDay(closure?.allDay ?? false);
    setStartDate(closure?.startDate ?? (start ? toDateValue(start) : toDateValue(new Date())));
    setEndDate(closure?.endDate ?? (end ? toDateValue(end) : toDateValue(new Date())));
    setStartTime(closure ? closure.startTime ?? "" : start ? timeOf(start) : open.from);
    setEndTime(closure ? closure.endTime ?? "" : end ? timeOf(end) : open.to);
    setRecurrence(closure?.recurrence ?? null);
    setNotes(closure?.notes ?? "");
    setDeleteOpen(false);
    setErrors({});
  });

  const staff = useStaffPicker({
    value: personnelId,
    onChange: (id) => {
      setPersonnelId(id);
      clearError("staff");
    },
    records: personnel,
  });

  const timeOff = kind === "off";
  const shownAllDay = timeOff && allDay;
  // Time off once may run over several days; a repeat, or special hours, is one day at a time.
  const spans = timeOff && !recurrence;

  const submit = async () => {
    const end = spans ? endDate : startDate;
    const endsBeforeStart = end < startDate || (!shownAllDay && end === startDate && endTime <= startTime);
    const refused: Partial<Record<ErrorKey, string>> = {
      staff: personnelId ? undefined : t("Choose a staff member before saving the closure."),
      start: startDate && (shownAllDay || startTime) ? undefined : t("Pick a start and end time for the closure."),
      end: !shownAllDay && !endTime ? t("Pick a start and end time for the closure.") : endsBeforeStart ? t("End time must be after start time") : undefined,
      repeatUntil: recurrenceError(recurrence),
    };
    setErrors(refused);
    const firstRefused = (["staff", "start", "end", "repeatUntil"] as const).find((key) => refused[key]);
    if (firstRefused) {
      fields.focus(firstRefused);
      return;
    }

    setSubmitting(true);
    try {
      await saveStaffAvailability({
        id: closure?.id,
        version: closure?.version,
        personnelId,
        kind,
        startDate,
        endDate: end,
        allDay: shownAllDay,
        startTime: shownAllDay ? null : startTime,
        endTime: shownAllDay ? null : endTime,
        recurrence: normalizeRecurrence(recurrence) ?? null,
        notes: notes.trim() || null,
      });
      toast({
        title: t("Changes saved"),
        description: closure ? t("The closure was updated.") : t("The closure was added to the schedule."),
        actions: [toastLinks.appointments()],
      });
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? t(error.message) : String(error),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const remove = async () => {
    if (!closure) return;
    setDeleting(true);
    try {
      await deleteStaffAvailability(closure.id, closure.version);
      toast({
        title: t("Closure deleted"),
        description: t("The closure was removed from the schedule."),
        actions: [toastLinks.history()],
      });
      setDeleteOpen(false);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't delete closure"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
    }
  };

  const whenFields = spans && shownAllDay ? (
    <DateRangePicker
      name="start"
      label={t("Date range")}
      required
      error={errors.start ?? errors.end}
      value={{ from: startDate, to: endDate }}
      onChange={(range) => {
        setStartDate(range.from ?? "");
        setEndDate(range.to ?? range.from ?? "");
        clearError("start");
        clearError("end");
      }}
    />
  ) : spans ? (
    <FieldRow>
      <DateTimePickerField
        name="start"
        label={t("Start Time")}
        required
        error={errors.start}
        value={startDate && startTime ? `${startDate}T${startTime}` : ""}
        onChange={(value) => {
          setStartDate(value.slice(0, 10));
          setStartTime(value.slice(11, 16));
          clearError("start");
        }}
      />
      <DateTimePickerField
        name="end"
        label={t("End Time")}
        required
        error={errors.end}
        value={endDate && endTime ? `${endDate}T${endTime}` : ""}
        onChange={(value) => {
          setEndDate(value.slice(0, 10));
          setEndTime(value.slice(11, 16));
          clearError("end");
        }}
      />
    </FieldRow>
  ) : (
    <FieldRow>
      <DatePickerField
        name="start"
        label={t("Date")}
        required
        error={errors.start}
        value={startDate}
        onChange={(value) => {
          setStartDate(value);
          clearError("start");
        }}
      />
      {shownAllDay ? null : (
        <>
          <TimePickerField id={`${uid}-start`} label={t("Start")} value={startTime} onChange={setStartTime} />
          <TimePickerField
            id={`${uid}-end`}
            label={t("End")}
            error={errors.end}
            value={endTime}
            onChange={(value) => {
              setEndTime(value);
              clearError("end");
            }}
          />
        </>
      )}
    </FieldRow>
  );

  return (
    <>
      <FormDialogShell
        fields={fields}
        open={open && !deleteOpen}
        onClose={onClose}
        quickAdd={[staff.quickAdd]}
        title={closure ? t("Edit closure") : t("Add closure")}
        size="3xl"
      >
        <div>
          <FieldSection title={t("Closure")}>
            <FieldRow>
              <EntityPicker {...staff.picker} name="staff" label={t("Staff member")} required error={errors.staff} />
              <Field>
                <FieldLabel htmlFor={`${uid}-kind`}>{t("Type")}</FieldLabel>
                <Select value={kind} onValueChange={(value) => setKind(value as StaffAvailability["kind"])}>
                  <SelectTrigger id={`${uid}-kind`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectOptions options={STAFF_AVAILABILITY_KIND.options()} />
                  </SelectContent>
                </Select>
              </Field>
            </FieldRow>
          </FieldSection>

          <FieldSection title={t("When")}>
            {timeOff ? (
              <FieldToggle label={t("All day")} htmlFor={`${uid}-all-day`}>
                <Switch id={`${uid}-all-day`} checked={allDay} onCheckedChange={setAllDay} />
              </FieldToggle>
            ) : null}
            {whenFields}
            <RecurrenceFields
              value={recurrence}
              onChange={(next) => {
                setRecurrence(next);
                clearError("repeatUntil");
              }}
              firstDate={startDate}
              weekdays
              error={errors.repeatUntil}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-notes`}>{t("Notes")}</FieldLabel>
              <Textarea
                id={`${uid}-notes`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                maxLength={NOTES_MAX}
                placeholder={t("Optional closure notes")}
              />
            </Field>
          </FieldSection>

          <FormDialogFooter>
            {closure ? (
              <Button type="button" variant="danger" className="mr-auto" onClick={() => setDeleteOpen(true)}>
                <TrashIcon />
                {t("Delete")}
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="submit" onClick={() => void submit()} loading={submitting}>
              <FloppyDiskIcon />
              {t("Save")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>

      <DeleteConfirmDialog
        open={deleteOpen}
        onCancel={() => setDeleteOpen(false)}
        title={t("Delete closure?")}
        itemName={notes || t("Closure")}
        onConfirm={() => void remove()}
        isLoading={deleting}
      />
    </>
  );
}
