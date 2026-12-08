import { useMemo, useRef, useState } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { DEFAULT_STAFF_COLOR } from "@/components/calendar/calendar-shared";
import { ColorDot } from "@/components/ui/color-dot";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { DialogSidecarHost, type SidecarAction } from "@/components/ui/dialog-sidecar";
import { LocationDialog } from "@/components/locations/LocationDialog";
import PersonnelDialog from "@/components/personnel/PersonnelDialog";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { EntityPicker } from "@/components/ui/entity-picker";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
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
  const [extraPersonnel, setExtraPersonnel] = useState<Personnel[]>([]);
  const allPersonnel = useMemo(
    () => [...personnel, ...extraPersonnel.filter((extra) => !personnel.some((person) => person.id === extra.id))],
    [personnel, extraPersonnel],
  );
  const [startAt, setStartAt] = useState<Date>();
  const [endAt, setEndAt] = useState<Date>();
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"staff" | "location" | "start" | "end", string>>>({});
  const bodyRef = useRef<HTMLDivElement>(null);
  const clearError = (key: keyof typeof errors) =>
    setErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));

  const personnelOptions = useMemo(
    () =>
      allPersonnel
        .filter((person) => person.employmentStatus === "active")
        .map((person) => ({
          value: person.id,
          label: person.preferredName || person.fullName,
          description: person.department ?? person.officialTitleLabelEn,
          keywords: [person.fullName, person.department ?? ""],
          leftAdornment: (
            <ColorDot color={person.calendarColor || DEFAULT_STAFF_COLOR} className="size-2.5" />
          ),
        })),
    [allPersonnel],
  );

  // Filled while rendering, keyed on the record, so nothing of the last closure opened is left behind.
  const [filledFor, setFilledFor] = useState<{ open: boolean; id?: string; start?: Date }>({ open: false });
  if (filledFor.open !== open || filledFor.id !== closure?.publicId || filledFor.start !== initialStart) {
    setFilledFor({ open, id: closure?.publicId, start: initialStart });
    if (open) {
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
      setErrors({});
    }
  }

  const changePersonnel = (nextId: string | undefined) => {
    const next = nextId ?? "";
    setPersonnelId(next);
    clearError("staff");
    const personLocation = allPersonnel.find((person) => person.id === next)?.locationId;
    if (personLocation) setLocationId(personLocation);
  };

  const submit = async () => {
    const refused = {
      staff: personnelId ? undefined : t("Choose a staff member before saving the closure."),
      location: locationId ? undefined : t("Select location"),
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
      bodyRef.current?.querySelector<HTMLElement>(`[data-field="${firstRefused}"] button`)?.focus();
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

  const sidecarActions: SidecarAction[] = [
    {
      id: "personnel",
      label: t("New staff member"),
      icon: OPERATION_MODULE_ICONS.personnel,
      render: ({ close }) => (
        <PersonnelDialog
          open
          onClose={close}
          onSaved={(person) => {
            setExtraPersonnel((prev) => [...prev, person]);
            setPersonnelId(person.id);
            clearError("staff");
            if (person.locationId) setLocationId(person.locationId);
          }}
        />
      ),
    },
    {
      id: "location",
      label: t("New location"),
      icon: OPERATION_MODULE_ICONS.locations,
      render: ({ close }) => (
        <LocationDialog
          open
          onClose={close}
          onSaved={(created) => {
            setLocationId(created.publicId);
            clearError("location");
            close();
          }}
        />
      ),
    },
  ];

  return (
    <>
      <DialogSidecarHost open={open && !deleteOpen} onOpenChange={(next) => !next && onClose()} actions={sidecarActions}>
        <FormDialogShell
          title={closure ? t("Edit closure") : t("Add closure")}
          contentClassName="max-w-3xl"
        >
          {/* A div, not a form: the location list loads after the dialog opens (AGENTS.md, "Dialogs"). */}
          <div ref={bodyRef}>
            <FieldSection title={t("Closure")}>
              <div className="grid gap-4 md:grid-cols-2">
                <Field data-field="staff" data-field-invalid={errors.staff ? "true" : undefined}>
                  <FieldLabel>
                    {t("Staff member")} <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  <EntityPicker
                    options={personnelOptions}
                    value={personnelId || undefined}
                    onChange={changePersonnel}
                    placeholder={t("Pick a staff member")}
                    searchPlaceholder={t("Search personnel")}
                    emptyLabel={t("No personnel found")}
                    allowClear={false}
                  />
                  {errors.staff ? <FieldError>{errors.staff}</FieldError> : null}
                </Field>
                <div data-field="location" data-field-invalid={errors.location ? "true" : undefined} className="grid gap-1.5">
                  <LocationSelect
                    value={locationId}
                    onChange={(value) => {
                      setLocationId(value);
                      clearError("location");
                    }}
                    showQuickAdd
                  />
                  {errors.location ? <FieldError>{errors.location}</FieldError> : null}
                </div>
              </div>
            </FieldSection>

            <FieldSection title={t("When")}>
              <div className="grid gap-4 md:grid-cols-2">
                <div data-field="start" data-field-invalid={errors.start ? "true" : undefined} className="grid gap-1.5">
                  <DateTimePickerField
                    label={t("Start Time")}
                    required
                    value={startAt}
                    onChange={(value) => {
                      setStartAt(value);
                      clearError("start");
                    }}
                    placeholder={t("Pick date & time")}
                  />
                  {errors.start ? <FieldError>{errors.start}</FieldError> : null}
                </div>
                <div data-field="end" data-field-invalid={errors.end ? "true" : undefined} className="grid gap-1.5">
                  <DateTimePickerField
                    label={t("End Time")}
                    required
                    value={endAt}
                    onChange={(value) => {
                      setEndAt(value);
                      clearError("end");
                    }}
                    placeholder={t("Pick date & time")}
                  />
                  {errors.end ? <FieldError>{errors.end}</FieldError> : null}
                </div>
              </div>
              <Field>
                <FieldLabel htmlFor="appointment-closure-notes">{t("Notes")}</FieldLabel>
                <Textarea
                  id="appointment-closure-notes"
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
                  variant="ghost"
                  className="mr-auto text-destructive hover:text-destructive"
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
              <Button type="button" onClick={() => void submit()} loading={submitting}>
                <FloppyDiskIcon />
                {t("Save")}
              </Button>
            </FormDialogFooter>
          </div>
        </FormDialogShell>
      </DialogSidecarHost>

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
