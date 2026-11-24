import { useEffect, useMemo, useState } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Dialog } from "@/components/ui/dialog";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { PauseCircle, Save, Trash2, X } from "@/components/ui/phosphor-icons";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import {
  deleteServiceAppointment,
  saveServiceAppointment,
  type ServiceAppointmentRecord,
} from "@/lib/appointments-storage";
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

function parseDateTime(value?: string): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function toLocalDateTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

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
  const { toast } = useToast();
  const [personnelId, setPersonnelId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [startAt, setStartAt] = useState<Date>();
  const [endAt, setEndAt] = useState<Date>();
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const personnelOptions = useMemo(
    () =>
      personnel
        .filter((person) => person.employmentStatus === "active")
        .map((person) => ({
          value: person.id,
          label: person.preferredName || person.fullName,
          description: person.department ?? person.officialTitleLabelEn,
          keywords: [person.fullName, person.department ?? ""],
          leftAdornment: (
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: person.calendarColor || "#3b82f6" }}
              aria-hidden="true"
            />
          ),
        })),
    [personnel],
  );

  useEffect(() => {
    if (!open) return;
    const start = parseDateTime(closure?.scheduledStart) ?? initialStart;
    const personId =
      closure?.personnelPublicId ?? initialPersonnelId ?? personnel[0]?.id ?? "";
    const person = personnel.find((candidate) => candidate.id === personId);
    setPersonnelId(personId);
    setLocationId(
      closure?.locationId ?? initialLocationId ?? person?.locationId ?? "",
    );
    setStartAt(start);
    setEndAt(
      parseDateTime(closure?.scheduledEnd) ??
        initialEnd ??
        (start ? new Date(start.getTime() + 30 * 60_000) : undefined),
    );
    setNotes(closure?.notes ?? "");
    setDeleteOpen(false);
  }, [
    closure,
    initialEnd,
    initialLocationId,
    initialPersonnelId,
    initialStart,
    open,
    personnel,
  ]);

  const changePersonnel = (nextId: string | undefined) => {
    const next = nextId ?? "";
    setPersonnelId(next);
    const personLocation = personnel.find((person) => person.id === next)?.locationId;
    if (personLocation) setLocationId(personLocation);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!personnelId || !locationId || !startAt || !endAt) {
      toast({
        title: t("Couldn't save changes"),
        description: !personnelId
          ? t("Choose a staff member before saving the closure.")
          : !locationId
            ? t("Select location")
            : t("Pick a start and end time for the closure."),
        variant: "destructive",
      });
      return;
    }
    if (endAt.getTime() <= startAt.getTime()) {
      toast({
        title: t("Couldn't save changes"),
        description: t("End time must be after start time"),
        variant: "destructive",
      });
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
          scheduledStart: toLocalDateTime(startAt),
          scheduledEnd: toLocalDateTime(endAt),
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

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
        <FormDialogShell
          title={closure ? t("Edit closure") : t("Add closure")}
          titleIcon={<PauseCircle />}
          contentClassName="max-w-2xl"
        >
          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="grid gap-4 py-2 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Staff member")}</FieldLabel>
                <EntityPicker
                  options={personnelOptions}
                  value={personnelId || undefined}
                  onChange={changePersonnel}
                  placeholder={t("Pick a staff member")}
                  searchPlaceholder={t("Search personnel")}
                  emptyLabel={t("No personnel found")}
                  allowClear={false}
                />
              </Field>
              <LocationSelect
                value={locationId}
                onChange={setLocationId}
                showQuickAdd
              />
              <DateTimePickerField
                label={t("Start Time")}
                required
                value={startAt}
                onChange={setStartAt}
                placeholder={t("Pick date & time")}
              />
              <DateTimePickerField
                label={t("End Time")}
                required
                value={endAt}
                onChange={setEndAt}
                placeholder={t("Pick date & time")}
              />
              <Field className="md:col-span-2">
                <FieldLabel htmlFor="appointment-closure-notes">
                  {t("Notes")}
                </FieldLabel>
                <Textarea
                  id="appointment-closure-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder={t("Optional closure notes")}
                />
              </Field>
            </div>

            <FormDialogFooter>
              {closure ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="mr-auto text-destructive hover:text-destructive"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 />
                  {t("Delete")}
                </Button>
              ) : null}
              <Button type="button" variant="outline" onClick={onClose}>
                <X />
                {t("Cancel")}
              </Button>
              <Button type="submit" disabled={submitting}>
                <Save />
                {submitting ? t("Saving...") : t("Save")}
              </Button>
            </FormDialogFooter>
          </form>
        </FormDialogShell>
      </Dialog>

      <DeleteConfirmDialog
        open={deleteOpen}
        onCancel={() => setDeleteOpen(false)}
        title={t("Delete closure?")}
        description={t("This action cannot be undone.")}
        itemName={notes || t("Closure")}
        onConfirm={() => void remove()}
        isLoading={deleting}
      />
    </>
  );
}
