import { useId, useState } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { STAFF_AVAILABILITY_KIND } from "@/components/appointments/appointment-ui";
import { staffDisplay } from "@/features/personnel/personnel-ui";
import { useStaffPicker } from "@/features/personnel/staff-picker";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { DateTimePickerField, TimePickerField } from "@/components/ui/datetime-picker-field";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldLabel, FieldRow, FieldSection, FieldToggle, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { InsetList, ListRow } from "@/components/ui/list";
import { FloppyDiskIcon, TrashIcon, UsersThreeIcon, XIcon } from "@/components/ui/phosphor-icons";
import { RecurrenceFields, recurrenceError, type RecurrenceDraft } from "@/components/ui/recurrence-fields";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, parseDateTimeValue, RECORD_DATE_TIME, toDateTimeValue, toDateValue } from "@/lib/formats";
import { t, useLanguage } from "@/lib/i18n";
import type { Personnel } from "@/features/personnel/personnel-storage";
import {
  deleteStaffAvailability,
  listOverlappingAppointments,
  saveStaffAvailability,
  type OverlappingAppointment,
  type StaffAvailabilityRecord,
} from "@/lib/staff-availability-storage";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { normalizeRecurrence } from "@/shared/recurrence";
import { businessDayHours, readScheduleSettings, type StaffAvailability } from "@/shared/schedule";
import { useSettings } from "@/context/BusinessContext";
import { errorToast } from "@/lib/errors";
import { closureSchema, maxLengths } from "@/lib/validation";

type Props = {
  open: boolean;
  onClose: () => void;
  closure?: StaffAvailabilityRecord;
  personnel: Personnel[];
  /** Where a new entry starts: the stretch dragged on the schedule. */
  initial?: { start?: Date; end?: Date; personnelId?: string };
};

const timeOf = (date: Date) => toDateTimeValue(date).slice(11);

const MAX = maxLengths(closureSchema);

type ErrorKey = "personnelIds" | "start" | "end" | "repeatUntil";

// The staff list's "Everyone" row: never a staff member's id.
const EVERYONE = "everyone";

/** THE editor of an availability entry for some staff or everyone: time off (once or repeating) or special hours. */
export default function ClosureDialog({ open, onClose, closure, personnel, initial }: Props) {
  const uid = useId();
  const form = useFormErrors<ErrorKey>();
  const { fields, errors } = form;
  const { data: settings } = useSettings();
  const language = useLanguage();
  /** The picked staff ids, or [EVERYONE]. */
  const [staffIds, setStaffIds] = useState<string[]>([]);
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
  /** The appointments the time off would fall on, listed before it is saved. */
  const [overlaps, setOverlaps] = useState<OverlappingAppointment[] | null>(null);

  useFormFill(open, [closure?.id, initial?.start], () => {
    const start = initial?.start;
    const end = initial?.end ?? start;
    // A new entry starts as the business's hours that day.
    const open = businessDayHours(readScheduleSettings({ data: settings }), start ? toDateValue(start) : toDateValue(new Date()));
    setStaffIds(closure ? (closure.everyone ? [EVERYONE] : closure.personnelIds) : initial?.personnelId ? [initial.personnelId] : []);
    setKind(closure?.kind ?? "off");
    setAllDay(closure?.allDay ?? false);
    setStartDate(closure?.startDate ?? (start ? toDateValue(start) : toDateValue(new Date())));
    setEndDate(closure?.endDate ?? (end ? toDateValue(end) : toDateValue(new Date())));
    setStartTime(closure ? closure.startTime ?? "" : start ? timeOf(start) : open.from);
    setEndTime(closure ? closure.endTime ?? "" : end ? timeOf(end) : open.to);
    setRecurrence(closure?.recurrence ?? null);
    setNotes(closure?.notes ?? "");
    setDeleteOpen(false);
    setOverlaps(null);
    form.reset();
  });

  const pickStaff = (values: string[]) => {
    // Everyone stands alone: picking it clears the staff, picking a staff member clears it.
    setStaffIds(values.includes(EVERYONE) && !staffIds.includes(EVERYONE) ? [EVERYONE] : values.filter((value) => value !== EVERYONE));
    form.clear("personnelIds");
  };
  const staff = useStaffPicker({
    value: staffIds,
    // A quick-added staff member joins the picked.
    onChange: (id) => pickStaff([...staffIds.filter((value) => value !== EVERYONE), id]),
    records: personnel,
  });
  // A deleted staff member stays on a shared entry (undoing the delete brings
  // them back) but is neither shown nor picked; saving keeps them on it.
  const onFile = (id: string) => id === EVERYONE || staff.records.some((record) => record.id === id);
  const shownStaffIds = staffIds.filter(onFile);
  const staffOptions = [{ value: EVERYONE, label: t("Everyone"), leftAdornment: <UsersThreeIcon /> }, ...staff.picker.options];
  const nameOf = (id: string | null) => {
    const person = id ? staff.records.find((record) => record.id === id) : undefined;
    return person ? staffDisplay(person, language).name : null;
  };

  const timeOff = kind === "off";
  const shownAllDay = timeOff && allDay;
  // Time off once may run over several days; a repeat, or special hours, is one day at a time.
  const spans = timeOff && !recurrence;

  const submit = async () => {
    const data = form.check(
      closureSchema,
      { personnelIds: shownStaffIds, startDate, endDate: spans ? endDate : startDate, startTime, endTime, allDay: shownAllDay, notes },
      { also: { repeatUntil: recurrenceError(recurrence) } },
    );
    if (!data) return;
    const everyone = data.personnelIds.includes(EVERYONE);
    const entry = {
      personnelIds: everyone ? [] : [...(closure?.personnelIds.filter((id) => !onFile(id)) ?? []), ...data.personnelIds],
      everyone,
      kind,
      startDate: data.startDate,
      endDate: data.endDate,
      allDay: data.allDay,
      startTime: data.allDay ? null : data.startTime,
      endTime: data.allDay ? null : data.endTime,
      recurrence: normalizeRecurrence(recurrence) ?? null,
      notes: data.notes || null,
    };

    setSubmitting(true);
    try {
      // Time off over booked appointments is allowed: the owner sees which ones first.
      if (overlaps === null && kind === "off") {
        const found = await listOverlappingAppointments(entry);
        if (found.length > 0) {
          setOverlaps(found);
          return;
        }
      }
      await saveStaffAvailability({ id: closure?.id, version: closure?.version, ...entry });
      toast({
        title: t("Changes saved"),
        description: closure ? t("The closure was updated.") : t("The closure was added to the schedule."),
        actions: [toastLinks.appointments()],
      });
      setOverlaps(null);
      onClose();
    } catch (error) {
      errorToast(t("Couldn't save changes"), error);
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
      errorToast(t("Couldn't delete closure"), error);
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
        form.clear("start");
        form.clear("end");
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
          form.clear("start");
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
          form.clear("end");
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
          form.clear("start");
        }}
      />
      {shownAllDay ? null : (
        <>
          <TimePickerField id={`${uid}-start`} label={t("Start")} value={startTime} onChange={setStartTime} />
          <TimePickerField
            id={`${uid}-end`}
            name="end"
            label={t("End")}
            error={errors.end}
            value={endTime}
            onChange={(value) => {
              setEndTime(value);
              form.clear("end");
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
        open={open && !deleteOpen && overlaps === null}
        onClose={onClose}
        quickAdd={[staff.quickAdd]}
        title={closure ? t("Edit closure") : t("Add closure")}
        size="3xl"
      >
        <div>
          <FieldSection title={t("Closure")}>
            <FieldRow>
              <EntityPicker
                {...staff.picker}
                multiple
                options={staffOptions}
                value={shownStaffIds}
                onChange={pickStaff}
                placeholder={t("Pick staff members")}
                name="personnelIds"
                label={t("Staff members")}
                required
                error={errors.personnelIds}
              />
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
                form.clear("repeatUntil");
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
                maxLength={MAX.notes}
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

      <ConfirmDialog
        open={open && overlaps !== null}
        onClose={() => setOverlaps(null)}
        title={t("Appointments during this closure")}
        description={t("These appointments fall within the closure and stay booked when you save it. Move or cancel them if needed.")}
        confirmLabel={t("Hold to save")}
        confirmIcon={<FloppyDiskIcon />}
        onConfirm={() => void submit()}
        loading={submitting}
      >
        <InsetList>
          {(overlaps ?? []).map((appointment) => (
            <ListRow
              key={appointment.id}
              title={appointment.customerName || t("Walk-in")}
              description={[
                formatDate(parseDateTimeValue(appointment.scheduledStart), RECORD_DATE_TIME),
                nameOf(appointment.personnelId),
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
        </InsetList>
      </ConfirmDialog>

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
