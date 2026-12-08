import { useRef, useState, useId } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { useLocationPicker } from "@/components/locations/location-picker";
import { useStaffPicker } from "@/components/personnel/staff-picker";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { type SidecarAction } from "@/components/ui/dialog-sidecar";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldLabel, FieldSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  deleteServiceAppointment,
  saveServiceAppointment,
  type ServiceAppointmentRecord,
} from "@/lib/appointments-storage";
import { parseDateTimeValue, toDateTimeValue } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { Personnel } from "@/lib/storage";

type Props = {
  open: boolean;
  onClose: () => void;
  closure?: ServiceAppointmentRecord;
  personnel: Personnel[];
  initialStart?: Date;
  initialEnd?: Date;
  initialPersonnelId?: string;
  initialLocationId?: string;
};

export default function ClosureDialog({
  open,
  onClose,
  closure,
  personnel,
  initialStart,
  initialEnd,
  initialPersonnelId,
  initialLocationId,
}: Props) {
  const uid = useId();
  const fields = useFieldRegistry();
  const { toast } = useToast();
  const [personnelId, setPersonnelId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [startAt, setStartAt] = useState<Date>();
  const [endAt, setEndAt] = useState<Date>();
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"staff" | "location" | "start" | "end", string>>>({});
  const clearError = (key: keyof typeof errors) =>
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));


  useFormFill(open, [closure?.publicId, initialStart], () => {
    const start = parseDateTimeValue(closure?.scheduledStart) ?? initialStart;
    const personId =
      closure?.personnelPublicId ?? initialPersonnelId ?? personnel[0]?.id ?? "";
    const person = personnel.find((candidate) => candidate.id === personId);
    setPersonnelId(personId);
    setLocationId(
      closure?.locationId ?? initialLocationId ?? person?.locationId ?? "",
    );
    setStartAt(start);
    setEndAt(
      parseDateTimeValue(closure?.scheduledEnd) ??
        initialEnd ??
        (start ? new Date(start.getTime() + 30 * 60_000) : undefined),
    );
    setNotes(closure?.notes ?? "");
    setDeleteOpen(false);
    setErrors({});
  });

  // A closure sits where its staff member works.
  const staff = useStaffPicker({
    value: personnelId,
    onChange: (id, person) => {
      setPersonnelId(id);
      clearError("staff");
      if (person?.locationId) setLocationId(person.locationId);
    },
    records: personnel,
  });
  const location = useLocationPicker({
    value: locationId,
    onChange: (id) => {
      setLocationId(id);
      clearError("location");
    },
  });

  const submit = async () => {
    const refused = {
      staff: personnelId ? undefined : t("Choose a staff member before saving the closure."),
      // An empty location takes the staff member's, else the business default, on the server.
      location: locationId || location.defaultId ? undefined : t("Select location"),
      start: startAt ? undefined : t("Pick a start and end time for the closure."),
      end: !endAt
        ? t("Pick a start and end time for the closure.")
        : startAt && endAt.getTime() <= startAt.getTime()
          ? t("End time must be after start time")
          : undefined,
    };
    setErrors(refused);
    const firstRefused = (["staff", "location", "start", "end"] as const).find((key) => refused[key]);
    if (firstRefused || !startAt || !endAt) {
      fields.focus(firstRefused);
      return;
    }

    setSubmitting(true);
    try {
      const durationMinutes = Math.max(
        5,
        Math.round((endAt.getTime() - startAt.getTime()) / 60_000),
      );
      await saveServiceAppointment(
        {
          personnelId,
          serviceId: null,
          customerId: null,
          customerName: t("Closure"),
          durationMinutes,
          totalPrice: 0,
          source: "closure",
          scheduledStart: toDateTimeValue(startAt),
          scheduledEnd: toDateTimeValue(endAt),
          status: "confirmed",
          appointmentType: "service",
          notes: notes.trim() || undefined,
          locationId,
        },
        { id: closure?.publicId },
      );
      toast({
        title: t("Changes saved"),
        description: closure
          ? t("The closure was updated.")
          : t("The closure was added to the schedule."),
          actions: [toastLinks.appointments()],
      });
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : String(error),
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
      await deleteServiceAppointment(closure.publicId, {
        expectedVersion: closure.version,
      });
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

  const sidecarActions: SidecarAction[] = [staff.quickAdd, location.quickAdd];

  return (
    <>
      <FormDialogShell fields={fields}
        open={open && !deleteOpen}
        onClose={onClose}
        quickAdd={sidecarActions}
        title={closure ? t("Edit closure") : t("Add closure")}
        size="3xl"
      >
        <div>
          <FieldSection title={t("Closure")}>
            <div className="grid gap-4 grid-cols-2">
              <EntityPicker {...staff.picker} name="staff" label={t("Staff member")} required error={errors.staff} />
              <EntityPicker {...location.picker} name="location" label={t("Location")} required error={errors.location} />
            </div>
          </FieldSection>

          <FieldSection title={t("When")}>
            <div className="grid gap-4 grid-cols-2">
              <DateTimePickerField
                name="start"
                label={t("Start Time")}
                required
                error={errors.start}
                value={startAt ? toDateTimeValue(startAt) : ""}
                onChange={(value) => {
                  setStartAt(parseDateTimeValue(value));
                  clearError("start");
                }}
              />
              <DateTimePickerField
                name="end"
                label={t("End Time")}
                required
                error={errors.end}
                value={endAt ? toDateTimeValue(endAt) : ""}
                onChange={(value) => {
                  setEndAt(parseDateTimeValue(value));
                  clearError("end");
                }}
              />
            </div>
            <Field>
              <FieldLabel htmlFor={`${uid}-appointment-closure-notes`}>{t("Notes")}</FieldLabel>
              <Textarea
                id={`${uid}-appointment-closure-notes`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                maxLength={2000}
                placeholder={t("Optional closure notes")}
              />
            </Field>
          </FieldSection>

          <FormDialogFooter>
            {closure ? (
              <Button
                type="button"
                variant="danger"
                className="mr-auto"
                onClick={() => setDeleteOpen(true)}
              >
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
