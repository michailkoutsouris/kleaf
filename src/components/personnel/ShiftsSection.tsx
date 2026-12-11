import { useMemo, useState, useId } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { DataTableRowActions } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DateNavigator } from "@/components/ui/date-navigator";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { TimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldHint, FieldLabel, FieldRow } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { EntityPicker } from "@/components/ui/entity-picker";
import { isActiveStaff, useStaffPicker } from "@/components/personnel/staff-picker";
import { Input, NumberInput } from "@/components/ui/input";
import { ClockIcon, PencilIcon, PlusIcon, FloppyDiskIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { SettingsPanel } from "@/components/ui/settings-panel";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/state";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { businessToday, formatDate, formatNumber, toDateValue, weekStartsOn } from "@/lib/formats";
import { businessDayHours, readScheduleSettings } from "@/shared/schedule";
import { t, useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { deleteShift, saveShift, type ShiftRecord } from "@/lib/shifts-storage";
import type { Personnel } from "@/lib/personnel-storage";
import { InsetList } from "@/components/ui/list";
import { Figure } from "@/components/ui/figure";


/** The week containing `anchor`, starting on the format locale's first day. */
function weekOf(anchor: Date): { from: string; to: string } {
  const first = new Date(anchor);
  first.setDate(anchor.getDate() - ((anchor.getDay() - weekStartsOn() + 7) % 7));
  const last = new Date(first);
  last.setDate(first.getDate() + 6);
  return { from: toDateValue(first), to: toDateValue(last) };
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
  const { timeZone } = useBusiness();
  const { data: settings } = useSettings();
  const uid = useId();
  // The unit is a word, so it follows the interface language, as Settings > Idle period does.
  const language = useLanguage();
  const hours = (value: number) => formatNumber(value, { style: "unit", unit: "hour", unitDisplay: "narrow" }, language);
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
  const staff = useStaffPicker({
    value: dialog?.personnelId ?? "",
    onChange: (id) => {
      setDialog((d) => (d ? { ...d, personnelId: id } : d));
      setErrors((current) => ({ ...current, person: undefined }));
    },
    records: personnel,
  });

  const shiftWeek = (delta: number) => {
    const next = new Date(anchor);
    next.setDate(anchor.getDate() + delta * 7);
    setAnchor(next);
  };

  const openAdd = () => {
    setErrors({});
    const date = businessToday(timeZone);
    // A new shift takes the business's opening hours that day.
    const open = businessDayHours(readScheduleSettings({ data: settings }), date);
    setDialog({
      personnelId: personnel.find(isActiveStaff)?.id ?? "",
      date,
      startTime: open.from,
      endTime: open.to,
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
            <DateNavigator date={anchor} label={`${day(range.from)} – ${day(range.to)}`} onStep={shiftWeek} onDateChange={setAnchor} />
            <Button type="button" variant="outline" onClick={openAdd}>
              <PlusIcon />
              {t("Add shift")}
            </Button>
          </>
        }
      />

      <SettingsPanel>
        {isPending && data === undefined ? (
          <LinesSkeleton count={3} />
        ) : error && data === undefined ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : shifts.length === 0 ? (
          <EmptyState
            density="compact"
            icon={<ClockIcon />}
            title={t("No shifts this week.")}
          />
        ) : (
          <>
            <InsetList bare>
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
                  <Figure className="w-14 text-right text-figure">{hours(shift.hours)}</Figure>
                  <DataTableRowActions>
                    <IconActionButton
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
                      <PencilIcon />
                    </IconActionButton>
                    <IconActionButton
                      type="button"
                      tone="danger"
                      onClick={() => setDeleting(shift)}
                      aria-label={t("Delete shift")}
                    >
                      <TrashIcon />
                    </IconActionButton>
                  </DataTableRowActions>
                </li>
              ))}
            </InsetList>
            <p className="flex justify-between border-t border-border bg-fill-sunken px-4 py-2 text-control font-medium">
              <span>{t("Week total")}</span>
              <Figure>{hours(totalHours)}</Figure>
            </p>
          </>
        )}
      </SettingsPanel>

      {dialog ? (
          <FormDialogShell
            open
            quickAdd={[staff.quickAdd]}
            onClose={() => setDialog(null)}
            title={dialog.id ? t("Edit shift") : t("Add shift")}
          >
            <div className="grid gap-4">
              <FieldRow>
                <EntityPicker
                  {...staff.picker}
                  id={`${uid}-shift-person`}
                  label={t("Person")}
                  required
                  error={errors.person}
                />
                <DatePickerField
                  id={`${uid}-shift-date`}
                  label={t("Date")}
                  required
                  error={errors.date}
                  value={dialog.date}
                  onChange={(date) => {
                    setDialog((d) => (d ? { ...d, date } : d));
                    setErrors((current) => ({ ...current, date: undefined }));
                  }}
                  displayFormat={{ dateStyle: "medium" }}
                />
              </FieldRow>
              <FieldRow columns={3}>
                <TimePickerField
                  id={`${uid}-shift-start`}
                  label={t("Start")}
                  value={dialog.startTime}
                  onChange={(startTime) => setDialog((d) => (d ? { ...d, startTime } : d))}
                />
                <TimePickerField
                  id={`${uid}-shift-end`}
                  label={t("End")}
                  value={dialog.endTime}
                  onChange={(endTime) => setDialog((d) => (d ? { ...d, endTime } : d))}
                />
                <Field>
                  <FieldLabel htmlFor={`${uid}-shift-break`}>{t("Break (min)")}</FieldLabel>
                  <NumberInput
                    id={`${uid}-shift-break`}
                    min={0}
                    max={720}
                    value={dialog.breakMinutes}
                    onChange={(e) => setDialog((d) => (d ? { ...d, breakMinutes: e.target.value } : d))}
                    aria-describedby={`${uid}-shift-hours-hint`}
                  />
                </Field>
              </FieldRow>
              <FieldHint id={`${uid}-shift-hours-hint`}>
                {t("Worked hours are computed from start/end minus the break.")}
              </FieldHint>
              <Field>
                <FieldLabel htmlFor={`${uid}-shift-notes`}>{t("Notes")}</FieldLabel>
                <Input
                  id={`${uid}-shift-notes`}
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
              <Button type="submit" onClick={() => void onSave()} loading={busy}>
                {dialog.id ? <FloppyDiskIcon /> : <PlusIcon />}
                {dialog.id ? t("Update shift") : t("Add shift")}
              </Button>
            </FormDialogFooter>
          </FormDialogShell>
        ) : null}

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
