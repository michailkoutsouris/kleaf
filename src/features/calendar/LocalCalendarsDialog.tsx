import { useMemo, useState, type FormEvent, useId } from "react";
import { useDialogTarget } from "@/hooks/use-dialog-target";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { ColorDot } from "@/components/ui/color-dot";
import { ColorInput } from "@/components/ui/color-input";
import { Field, FieldError, FieldLabel, FieldToggle, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { CalendarIcon, PencilSimpleLineIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { AddRecordButton } from "@/components/ui/add-record-button";
import { EmptyState } from "@/components/ui/state";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { useRowDelete } from "@/hooks/use-row-delete";
import { Switch } from "@/components/ui/switch";
import {
  CALENDAR_SOURCE_IDS,
  CUSTOM_CALENDAR_COLOR,
  type CalendarSourceRecord,
} from "./calendar-events";
import { deleteCalendar, saveCalendar } from "./calendar-storage";
import { t } from "@/lib/i18n";
import { dialogWording, RECORD_WORDING } from "@/lib/record-wording";
import { InsetList, ListRow } from "@/components/ui/list";
import { useSave } from "@/hooks/use-save";
import { useFormErrors } from "@/hooks/use-form-errors";
import { maxLengths } from "@/lib/validation";
import { calendarSourceSchema } from "./form-schemas";
import { recordSavedToast } from "@/lib/record-toasts";

const MAX = maxLengths(calendarSourceSchema);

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
  const calendarForm = useDialogTarget<CalendarSourceRecord>();
  const local = useMemo(() => calendars.filter((calendar) => !BUILT_IN.has(calendar.id)), [calendars]);
  const remove = useRowDelete(local, (calendar, options) => deleteCalendar(calendar.id, options), {
    kind: "calendar_source",
    rowId: (calendar) => calendar.id,
    name: (calendar) => calendar.title,
  });

  return (
    <>
      <FormDialogShell
        open={open && !calendarForm.open && !remove.pending}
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
                    <IconActionButton aria-label={t(RECORD_WORDING.calendar_source.edit)} onClick={() => calendarForm.openEdit(calendar)}>
                      <PencilSimpleLineIcon />
                    </IconActionButton>
                    <IconActionButton tone="danger" aria-label={t(RECORD_WORDING.calendar_source.delete)} onClick={() => remove.ask(calendar)}>
                      <TrashIcon />
                    </IconActionButton>
                  </>
                }
              />
            ))}
          </InsetList>
        )}
        <FormDialogFooter cancel="Close">
          <AddRecordButton kind="calendar_source" type="submit" onClick={calendarForm.openNew} />
        </FormDialogFooter>
      </FormDialogShell>

      <CalendarFormDialog
        calendar={calendarForm.record ?? null}
        open={calendarForm.open}
        onClose={calendarForm.close}
      />

      <DeleteConfirmDialog {...remove.dialogProps} title={t(RECORD_WORDING.calendar_source.delete)} />
    </>
  );
}

/** THE calendar form: the calendars list's add/edit, and the event dialog's "New calendar" sidecar. */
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
  const [title, setTitle] = useState("");
  const [color, setColor] = useState(CUSTOM_CALENDAR_COLOR);
  const [defaultVisible, setDefaultVisible] = useState(true);
  const { saving: busy, save, conflictDialog } = useSave();
  const form = useFormErrors<"title">();
  const titleError = form.errors.title;

  useFormFill(open, [calendar], () => {
    form.reset();
    setTitle(calendar?.title ?? "");
    setColor(calendar?.color ?? CUSTOM_CALENDAR_COLOR);
    setDefaultVisible(calendar?.defaultVisible ?? true);
  });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = form.check(calendarSourceSchema, { title });
    if (!parsed) return;
    await save(
      async (atVersion) => {
        const saved = await saveCalendar({
          ...(calendar ? { id: calendar.id, expectedVersion: atVersion ?? calendar.version } : {}),
          title: parsed.title!,
          color,
          defaultVisible,
        });
        recordSavedToast("calendar_source", { isNew: !calendar, name: saved.title });
        return saved;
      },
      {
        silent: true,
        errorTitle: t("Couldn't save calendar"),
        onSaved: (saved) => {
          onSaved?.(saved);
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  return (
    <>
    <FormDialogShell
      open={open}
      onClose={onClose}
      fields={form.fields}
      title={dialogWording("calendar_source", !calendar).title}
      size="md"
    >
      <div>
        <div className="grid gap-4">
          <Field name="title">
            <FieldLabel htmlFor={`${uid}-local-calendar-title`} required>
              {t("Calendar name")}
            </FieldLabel>
            <Input
              id={`${uid}-local-calendar-title`}
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                form.clear("title");
              }}
              maxLength={MAX.title}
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
        <FormDialogFooter cancel="Cancel" busy={busy}>
          <SaveButton isNew={!calendar} onClick={submit} loading={busy}>
            {dialogWording("calendar_source", !calendar).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
}
