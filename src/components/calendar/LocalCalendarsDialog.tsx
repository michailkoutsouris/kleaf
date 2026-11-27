import { useEffect, useState, type FormEvent } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Edit, Loader2, Plus, Save, Trash2, X } from "@/components/ui/phosphor-icons";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  CALENDAR_SOURCE_IDS,
  CUSTOM_CALENDAR_COLOR,
  type CalendarSourceRecord,
} from "@/lib/calendar-events";
import { deleteCalendar, saveCalendar } from "@/lib/calendar-storage";
import { t } from "@/lib/i18n";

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
      toast({ title: t("Calendar deleted"), description: deleting.title });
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
      <Dialog open={open && !editing && !deleting} onOpenChange={(next) => !next && onClose()}>
        <FormDialogShell
          title={t("Local calendars")}
          description={t("Add, edit or delete your own calendars.")}
          contentClassName="sm:max-w-xl"
          allowDismiss
        >
          {local.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("No local calendars yet.")}</p>
          ) : (
            <ul className="space-y-2">
              {local.map((calendar) => (
                <li
                  key={calendar.id}
                  className="flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2 text-sm"
                >
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: calendar.color }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{calendar.title}</span>
                  <Button type="button" variant="ghost" size="icon" aria-label={t("Edit calendar")} onClick={() => setEditing(calendar)}>
                    <Edit className="h-4 w-4" />
                  </Button>
                  <Button type="button" variant="ghost" size="icon" aria-label={t("Delete calendar")} onClick={() => setDeleting(calendar)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <FormDialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                <X className="h-4 w-4" />
                {t("Close")}
              </Button>
            </DialogClose>
            <Button type="button" onClick={() => setEditing("new")}>
              <Plus className="h-4 w-4" />
              {t("Add calendar")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>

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

function CalendarFormDialog({
  calendar,
  open,
  onClose,
}: {
  calendar: CalendarSourceRecord | null;
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [color, setColor] = useState(CUSTOM_CALENDAR_COLOR);
  const [defaultVisible, setDefaultVisible] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(calendar?.title ?? "");
    setColor(calendar?.color ?? CUSTOM_CALENDAR_COLOR);
    setDefaultVisible(calendar?.defaultVisible ?? true);
  }, [calendar, open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const saved = await saveCalendar({
        ...(calendar ? { id: calendar.id, expectedVersion: calendar.version } : {}),
        title: title.trim(),
        color,
        defaultVisible,
      });
      toast({ title: t("Calendar saved"), description: saved.title });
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
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell
        title={calendar ? t("Edit calendar") : t("Add calendar")}
        contentClassName="sm:max-w-md"
      >
        <form className="space-y-4" onSubmit={submit}>
          <Field>
            <FieldLabel htmlFor="local-calendar-title">
              {t("Calendar name")} <span className="korvin-dialog-required">*</span>
            </FieldLabel>
            <Input
              id="local-calendar-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
              maxLength={80}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="local-calendar-color">{t("Calendar color")}</FieldLabel>
            <div className="flex items-center gap-3">
              <Input
                id="local-calendar-color"
                type="color"
                value={color}
                onChange={(event) => setColor(event.target.value)}
                className="h-10 w-16 p-1"
              />
              <Input
                value={color}
                aria-label={t("Calendar color")}
                onChange={(event) => setColor(event.target.value)}
              />
            </div>
          </Field>
          <Field className="flex items-center justify-between space-x-2">
            <FieldLabel htmlFor="local-calendar-visible" className="cursor-pointer">
              {t("Show by default")}
            </FieldLabel>
            <Switch id="local-calendar-visible" checked={defaultVisible} onCheckedChange={setDefaultVisible} />
          </Field>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={busy || !title.trim()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : calendar ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {calendar ? t("Save") : t("Add calendar")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
