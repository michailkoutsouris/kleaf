import { useMemo, useState } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { DataTableIconActionButton, DataTableRowActions } from "@/components/ui/data-table-actions";
import { DataTableErrorState } from "@/components/ui/data-table-state";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { TimePickerField } from "@/components/ui/datetime-picker-field";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldHint, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { CaretLeftIcon, CaretRightIcon, ClockIcon, PencilIcon, PlusIcon, FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionHeader } from "@/components/ui/section-header";
import { SettingsPanel } from "@/components/ui/settings-panel";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { deleteShift, saveShift, type ShiftRecord } from "@/lib/shifts-storage";
import type { Personnel } from "@/lib/storage";

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Monday-start week containing `anchor`. */
function weekOf(anchor: Date): { from: string; to: string } {
  const day = (anchor.getDay() + 6) % 7; // Mon=0
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() - day);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { from: iso(monday), to: iso(sunday) };
}

interface DialogState {
  id?: string;
  version?: number;
  personnelId: string;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: string;
  notes: string;
}

/** Personnel hours capture (Tier 2, ΕΡΓΑΝΗ-ready): worked shifts per week with
 *  per-person totals; feeds the accountant export's hours CSV. */
export function ShiftsSection({
  personnel,
}: {
  personnel: Personnel[];
}) {
  const { toast } = useToast();
  const [anchor, setAnchor] = useState(() => new Date());
  const range = weekOf(anchor);
  const { data, isPending, error, refetch } = useRpcQuery<ShiftRecord[]>(api.shifts.listShifts, {
    from: range.from,
    to: range.to,
  });
  const shifts = useMemo(() => data ?? [], [data]);
  const totalHours = useMemo(
    () => Math.round(shifts.reduce((s, r) => s + r.hours, 0) * 100) / 100,
    [shifts],
  );

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ShiftRecord | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"person" | "date" | "end", string>>>({});
  const activePeople = personnel.filter((p) => p.employmentStatus !== "offboarded");

  const shiftWeek = (delta: number) => {
    const next = new Date(anchor);
    next.setDate(anchor.getDate() + delta * 7);
    setAnchor(next);
  };

  const openAdd = () => {
    setErrors({});
    setDialog({
      personnelId: activePeople[0]?.id ?? "",
      date: iso(new Date()),
      startTime: "09:00",
      endTime: "17:00",
      breakMinutes: "30",
      notes: "",
    });
  };

  const onSave = async () => {
    if (!dialog) return;
    const refused = {
      person: dialog.personnelId ? undefined : t("Select person"),
      date: dialog.date ? undefined : t("Pick a date"),
    };
    setErrors(refused);
    if (refused.person || refused.date) return;
    setBusy(true);
    try {
      await saveShift({
        id: dialog.id,
        version: dialog.version,
        personnelId: dialog.personnelId,
        date: dialog.date,
        startTime: dialog.startTime,
        endTime: dialog.endTime,
        breakMinutes: Number(dialog.breakMinutes) || 0,
        notes: dialog.notes.trim() || undefined,
      });
      toast({ title: t("Shift saved"), actions: [toastLinks.personnel()] });
      setDialog(null);
    } catch (err) {
      toast({
        title: t("Couldn't save the shift"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const onDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleteShift(deleting.id);
      toast({ title: t("Shift deleted"), actions: [toastLinks.history()] });
      setDeleting(null);
    } catch (err) {
      toast({
        title: t("Couldn't delete the shift"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setDeleteBusy(false);
    }
  };

  const day = (value: string) => formatDate(new Date(`${value}T12:00:00`), { weekday: "short", day: "numeric", month: "short" });

  return (
    <section className="space-y-4">
      <SectionHeader
        className="pt-1"
        description={t("Shifts per person — exported to your accountant with the monthly package.")}
        actions={
          <>
            <div className="flex items-center gap-1">
              <Button type="button" variant="ghost" size="icon" onClick={() => shiftWeek(-1)} aria-label={t("Previous week")}>
                <CaretLeftIcon />
              </Button>
              {/* The week's label opens a calendar: pick any day to jump to its week. */}
              <DatePickerField
                value={anchor}
                onChange={(next) => next && setAnchor(next)}
                className="w-auto min-w-0"
                buttonVariant="ghost"
                triggerContent={`${day(range.from)} – ${day(range.to)}`}
                triggerClassName="w-auto min-w-[11rem] justify-center px-2 text-control font-medium tabular-nums"
              />
              <Button type="button" variant="ghost" size="icon" onClick={() => shiftWeek(1)} aria-label={t("Next week")}>
                <CaretRightIcon />
              </Button>
            </div>
            <Button type="button" variant="outline" onClick={openAdd}>
              <PlusIcon />
              {t("Add shift")}
            </Button>
          </>
        }
      />

      <SettingsPanel>
        {isPending && data === undefined ? (
          <SkeletonRegion className="grid gap-3 p-4">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/5" />
          </SkeletonRegion>
        ) : error && data === undefined ? (
          <DataTableErrorState onRetry={() => void refetch()} />
        ) : shifts.length === 0 ? (
          <EmptyState
            density="compact"
            icon={<ClockIcon />}
            title={t("No shifts this week.")}
          />
        ) : (
          <>
            <ul className="divide-y divide-border">
              {shifts.map((shift) => (
                <li key={shift.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1 pl-4 pr-2 text-control">
                  <span className="w-28 text-muted-foreground">{day(shift.date)}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {shift.personName ?? shift.personnelId}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {shift.startTime}–{shift.endTime}
                    {shift.breakMinutes ? ` (−${shift.breakMinutes}′)` : ""}
                  </span>
                  <span className="w-14 text-right font-mono text-[0.78rem] tabular-nums">{shift.hours}{t("h")}</span>
                  <DataTableRowActions>
                    <DataTableIconActionButton
                      type="button"
                      onClick={() => {
                        setErrors({});
                        setDialog({
                          id: shift.id,
                          version: shift.version,
                          personnelId: shift.personnelId,
                          date: shift.date,
                          startTime: shift.startTime,
                          endTime: shift.endTime,
                          breakMinutes: String(shift.breakMinutes ?? 0),
                          notes: shift.notes ?? "",
                        });
                      }}
                      aria-label={t("Edit shift")}
                    >
                      <PencilIcon className="h-4 w-4" />
                    </DataTableIconActionButton>
                    <DataTableIconActionButton
                      type="button"
                      tone="danger"
                      onClick={() => setDeleting(shift)}
                      aria-label={t("Delete shift")}
                    >
                      <TrashIcon className="h-4 w-4" />
                    </DataTableIconActionButton>
                  </DataTableRowActions>
                </li>
              ))}
            </ul>
            <p className="flex justify-between border-t border-border bg-fill-sunken px-4 py-2 text-control font-medium">
              <span>{t("Week total")}</span>
              <span className="font-mono tabular-nums">{totalHours}{t("h")}</span>
            </p>
          </>
        )}
      </SettingsPanel>

      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        {dialog ? (
          <FormDialogShell
            title={dialog.id ? t("Edit shift") : t("Add shift")}
            contentClassName="sm:max-w-lg"
          >
            <div className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-field-invalid={errors.person ? "true" : undefined}>
                  <FieldLabel htmlFor="shift-person">
                    {t("Person")} <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  <Select
                    value={dialog.personnelId || undefined}
                    onValueChange={(v) => {
                      setDialog((d) => (d ? { ...d, personnelId: v } : d));
                      setErrors((current) => ({ ...current, person: undefined }));
                    }}
                  >
                    <SelectTrigger id="shift-person">
                      <SelectValue placeholder={t("Select person")} />
                    </SelectTrigger>
                    <SelectContent>
                      {activePeople.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.fullName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.person ? <FieldError>{errors.person}</FieldError> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="shift-date">
                    {t("Date")} <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  <DatePickerField
                    id="shift-date"
                    valueType="string"
                    value={dialog.date}
                    onChange={(date) => {
                      setDialog((d) => (d ? { ...d, date } : d));
                      setErrors((current) => ({ ...current, date: undefined }));
                    }}
                    displayFormat={{ dateStyle: "medium" }}
                    invalid={Boolean(errors.date)}
                    describedBy={errors.date ? "shift-date-error" : undefined}
                  />
                  {errors.date ? <FieldError id="shift-date-error">{errors.date}</FieldError> : null}
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="shift-start">{t("Start")}</FieldLabel>
                  <TimePickerField
                    id="shift-start"
                    value={dialog.startTime}
                    onChange={(startTime) => setDialog((d) => (d ? { ...d, startTime } : d))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="shift-end">{t("End")}</FieldLabel>
                  <TimePickerField
                    id="shift-end"
                    value={dialog.endTime}
                    onChange={(endTime) => setDialog((d) => (d ? { ...d, endTime } : d))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="shift-break">{t("Break (min)")}</FieldLabel>
                  <Input
                    id="shift-break"
                    type="number"
                    min={0}
                    max={720}
                    value={dialog.breakMinutes}
                    onChange={(e) => setDialog((d) => (d ? { ...d, breakMinutes: e.target.value } : d))}
                    aria-describedby="shift-hours-hint"
                  />
                </Field>
              </div>
              <FieldHint id="shift-hours-hint">
                {t("Worked hours are computed from start/end minus the break.")}
              </FieldHint>
              <Field>
                <FieldLabel htmlFor="shift-notes">{t("Notes")}</FieldLabel>
                <Input
                  id="shift-notes"
                  value={dialog.notes}
                  onChange={(e) => setDialog((d) => (d ? { ...d, notes: e.target.value } : d))}
                />
              </Field>
            </div>
            <FormDialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)} disabled={busy}>
                <XIcon />
                {t("Cancel")}
              </Button>
              <Button type="button" onClick={() => void onSave()} loading={busy}>
                {dialog.id ? <FloppyDiskIcon /> : <PlusIcon />}
                {dialog.id ? t("Update shift") : t("Add shift")}
              </Button>
            </FormDialogFooter>
          </FormDialogShell>
        ) : null}
      </Dialog>

      <DeleteConfirmDialog
        open={deleting !== null}
        title={t("Delete shift")}
        description={t("You can undo this from History.")}
        itemName={deleting ? `${deleting.personName ?? deleting.personnelId} · ${day(deleting.date)}` : undefined}
        isLoading={deleteBusy}
        onConfirm={() => void onDelete()}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}
