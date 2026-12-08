import { useRef, useState, type FormEvent, useId } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { ColorDot } from "@/components/ui/color-dot";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { ColorInput } from "@/components/ui/color-input";
import { Field, FieldError, FieldLabel, FieldToggle, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { CalendarIcon, PencilSimpleLineIcon, PlusIcon, FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { EmptyState } from "@/components/ui/state";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  CALENDAR_SOURCE_IDS,
  CUSTOM_CALENDAR_COLOR,
  type CalendarSourceRecord,
} from "@/lib/calendar-events";
import { deleteCalendar, saveCalendar } from "@/lib/calendar-storage";
import { t } from "@/lib/i18n";
import { InsetList, ListRow } from "@/components/ui/list";

const BUILT_IN = new Set<string>(CALENDAR_SOURCE_IDS);

/** The owner's own calendars, beside the built-in ones: add, edit (title, colour, default visibility) and delete. */
export function LocalCalendarsDialog({
  open,
  calendars,
  onClose,
}: {
  open: boolean;
  calendars: CalendarSourceRecord[];
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState<CalendarSourceRecord | "new" | null>(null);
  const [deleting, setDeleting] = useState<CalendarSourceRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const local = calendars.filter((calendar) => !BUILT_IN.has(calendar.id));

  const confirmDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    try {
      await deleteCalendar(deleting.id);
      toast({ title: t("Calendar deleted"), description: deleting.title, actions: [toastLinks.history()] });
      setDeleting(null);
    } catch (error) {
      toast({
        title: t("Couldn't delete calendar"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <FormDialogShell
        open={open && !editing && !deleting}
        onClose={onClose}
        title={t("Local calendars")}
        size="xl"
        allowDismiss
      >
        {local.length === 0 ? (
          <EmptyState
            density="compact"
            icon={<CalendarIcon />}
            title={t("No local calendars yet.")}
            description={t("Add, edit or delete your own calendars.")}
          />
        ) : (
          <InsetList>
            {local.map((calendar) => (
              <ListRow
                key={calendar.id}
                leading={<ColorDot color={calendar.color} />}
                title={calendar.title}
                trailing={
                  <>
                    <Button type="button" variant="ghost" size="icon" aria-label={t("Edit calendar")} onClick={() => setEditing(calendar)}>
                      <PencilSimpleLineIcon />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" aria-label={t("Delete calendar")} onClick={() => setDeleting(calendar)}>
                      <TrashIcon />
                    </Button>
                  </>
                }
              />
            ))}
          </InsetList>
        )}
        <FormDialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              <XIcon />
              {t("Close")}
            </Button>
          </DialogClose>
          <Button type="submit" onClick={() => setEditing("new")}>
            <PlusIcon />
            {t("Add calendar")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>

      <CalendarFormDialog
        calendar={editing === "new" ? null : editing}
        open={editing !== null}
        onClose={() => setEditing(null)}
      />

      <DeleteConfirmDialog
        open={deleting !== null}
        title={t("Delete calendar")}
        description={t("You can undo this from History.")}
        itemName={deleting?.title}
        entityType="calendar_source"
        entityId={deleting?.id}
        isLoading={isDeleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      />
    </>
  );
}

/** THE calendar form: the calendars list's add/edit, and the event dialog's "New Calendar" sidecar. */
export function CalendarFormDialog({
  calendar,
  open,
  onClose,
  onSaved,
}: {
  calendar: CalendarSourceRecord | null;
  open: boolean;
  onClose: () => void;
  onSaved?: (calendar: CalendarSourceRecord) => void;
}) {
  const uid = useId();
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [color, setColor] = useState(CUSTOM_CALENDAR_COLOR);
  const [defaultVisible, setDefaultVisible] = useState(true);
  const [busy, setBusy] = useState(false);
  const [titleError, setTitleError] = useState<string>();
  const titleRef = useRef<HTMLInputElement>(null);

  useFormFill(open, [calendar], () => {
    setTitleError(undefined);
    setTitle(calendar?.title ?? "");
    setColor(calendar?.color ?? CUSTOM_CALENDAR_COLOR);
    setDefaultVisible(calendar?.defaultVisible ?? true);
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) {
      setTitleError(t("Calendar name is required."));
      titleRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const saved = await saveCalendar({
        ...(calendar ? { id: calendar.id, expectedVersion: calendar.version } : {}),
        title: title.trim(),
        color,
        defaultVisible,
      });
      toast({ title: t("Calendar saved"), description: saved.title, actions: [toastLinks.calendar()] });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save calendar"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialogShell
      open={open}
      onClose={onClose}
      title={calendar ? t("Edit calendar") : t("Add calendar")}
      size="md"
    >
      <div>
        <div className="grid gap-4">
          <Field>
            <FieldLabel htmlFor={`${uid}-local-calendar-title`} required>
              {t("Calendar name")}
            </FieldLabel>
            <Input
              ref={titleRef}
              id={`${uid}-local-calendar-title`}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                if (titleError) setTitleError(undefined);
              }}
              maxLength={80}
              aria-required="true"
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? `${uid}-local-calendar-title-error` : undefined}
            />
            {titleError ? <FieldError id={`${uid}-local-calendar-title-error`}>{titleError}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${uid}-local-calendar-color`}>{t("Calendar color")}</FieldLabel>
            <ColorInput id={`${uid}-local-calendar-color`} value={color} onChange={setColor} />
          </Field>
          <FieldToggle
            label={t("Show by default")}
            description={t("Its events show when the calendar page opens.")}
            htmlFor={`${uid}-local-calendar-visible`}
          >
            <Switch id={`${uid}-local-calendar-visible`} checked={defaultVisible} onCheckedChange={setDefaultVisible} />
          </FieldToggle>
        </div>
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button onClick={submit} type="submit" loading={busy}>
            {calendar ? <FloppyDiskIcon /> : <PlusIcon />}
            {calendar ? t("Save") : t("Add calendar")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
}
