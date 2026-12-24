import { useMemo, useState, useId } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { DataTableRowActions } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DateNavigator } from "@/components/ui/date-navigator";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { TimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldHint, FieldLabel, FieldRow, FieldWarning } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { EntityPicker } from "@/components/ui/entity-picker";
import { isActiveStaff, useStaffPicker } from "./staff-picker";
import { Input, NumberInput } from "@/components/ui/input";
import { ClockIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { SettingsPanel } from "@/components/ui/settings-panel";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/state";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { WEEKDAY_DAY, addLocalDays, businessToday, businessTodayDate, formatDate, formatDuration, formatNumber, startOfLocalWeek, toDateValue } from "@/lib/formats";
import { businessDayHours, readScheduleSettings, SHIFT_BREAK_MINUTES } from "@/shared/schedule";
import { t, useLanguage } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { clashList } from "@/lib/double-bookings";
import { addDays } from "@/shared/business-dates";
import { shiftClashes } from "@/shared/double-bookings";
import { deleteShift, saveShift, type ShiftRecord } from "./shifts-storage";
import type { Personnel } from "./personnel-storage";
import { InsetList } from "@/components/ui/list";
import { Figure } from "@/components/ui/figure";
import { useSave } from "@/hooks/use-save";
import { NOTES_MAX } from "@/shared/field-limits";
import { useFormErrors } from "@/hooks/use-form-errors";
import { recordSavedToast } from "@/lib/record-toasts";
import { useRowDelete } from "@/hooks/use-row-delete";
import { RECORD_WORDING, dialogWording } from "@/lib/record-wording";


/** The week containing `anchor`, starting on the format locale's first day. */
function weekOf(anchor: Date): { from: string; to: string } {
  const first = startOfLocalWeek(anchor);
  return { from: toDateValue(first), to: toDateValue(addLocalDays(first, 6)) };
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

/** Worked shifts per week with per-person totals; the accountant export's hours CSV reads them. */
const day = (value: string) => formatDate(new Date(`${value}T12:00:00`), WEEKDAY_DAY);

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
  const [anchor, setAnchor] = useState(() => businessTodayDate(timeZone));
  const range = weekOf(anchor);
  const { data, isPending, error, refetch } = useRpcQuery(api.shifts.listShifts, {
    from: range.from,
    to: range.to,
  });
  const shifts = useMemo(() => data ?? [], [data]);
  const totalHours = useMemo(
    () => Math.round(shifts.reduce((s, r) => s + r.hours, 0) * 100) / 100,
    [shifts],
  );

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const { saving: busy, save, conflictDialog } = useSave();
  const shiftDelete = useRowDelete(shifts, (shift: ShiftRecord, options) => deleteShift(shift.id, options), {
    kind: "work_shift",
    rowId: (shift) => shift.id,
    name: (shift) => `${shift.personName ?? shift.personnelId} · ${day(shift.date)}`,
  });
  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const form = useFormErrors<"person" | "date">();
  const { errors } = form;
  const staff = useStaffPicker({
    value: dialog?.personnelId ?? "",
    onChange: (id) => {
      setDialog((d) => (d ? { ...d, personnelId: id } : d));
      form.clear("person");
    },
  });

  // Not read while it saves: the shift just saved would show as a clash with itself. A night shift reaches into the next day.
  const { data: near } = useRpcQuery(
    api.shifts.listShifts,
    { from: dialog?.date ? addDays(dialog.date, -1) : "", to: dialog?.date ? addDays(dialog.date, 1) : "", personnelId: dialog?.personnelId },
    { enabled: Boolean(dialog?.date && dialog.personnelId) && !busy },
  );
  const clashes = dialog ? shiftClashes(dialog, near ?? []) : [];
  const clash = clashes.length > 0 ? `${uid}-shift-clash` : undefined;

  const shiftWeek = (delta: number) => {
    const next = new Date(anchor);
    next.setDate(anchor.getDate() + delta * 7);
    setAnchor(next);
  };

  const openAdd = () => {
    form.reset();
    const date = businessToday(timeZone);
    // A new shift takes the business's opening hours that day.
    const open = businessDayHours(readScheduleSettings({ data: settings }), date);
    setDialog({
      personnelId: personnel.find(isActiveStaff)?.id ?? "",
      date,
      startTime: open.from,
      endTime: open.to,
      breakMinutes: String(SHIFT_BREAK_MINUTES.default),
      notes: "",
    });
  };

  const onSave = async () => {
    if (!dialog) return;
    const refused = form.refuse({
      person: dialog.personnelId ? undefined : t("Select person"),
      date: dialog.date ? undefined : t("Pick a date"),
    });
    if (refused) return;
    const current = dialog;
    await save(
      async (atVersion) => {
        await saveShift({
          id: current.id,
          expectedVersion: atVersion ?? current.version,
          personnelId: current.personnelId,
          date: current.date,
          startTime: current.startTime,
          endTime: current.endTime,
          breakMinutes: Number(current.breakMinutes) || 0,
          notes: current.notes.trim() || undefined,
        });
        recordSavedToast("work_shift", { isNew: !current.id });
      },
      {
        silent: true,
        errorTitle: t("Couldn't save the shift"),
        onSaved: () => setDialog(null),
        onReload: () => setDialog(null),
      },
    );
  };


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
              {t(RECORD_WORDING.work_shift.add)}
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
                    {shift.breakMinutes ? ` (−${formatDuration(shift.breakMinutes, "short")})` : ""}
                  </span>
                  <Figure className="w-14 text-right text-figure">{hours(shift.hours)}</Figure>
                  <DataTableRowActions>
                    <IconActionButton
                      type="button"
                      onClick={() => {
                        form.reset();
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
                      aria-label={t(RECORD_WORDING.work_shift.edit)}
                    >
                      <PencilIcon />
                    </IconActionButton>
                    <IconActionButton
                      type="button"
                      tone="danger"
                      onClick={() => shiftDelete.ask(shift)}
                      aria-label={t(RECORD_WORDING.work_shift.delete)}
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
            fields={form.fields}
            onClose={() => setDialog(null)}
            title={dialogWording("work_shift", !dialog.id).title}
          >
            <div className="grid gap-4">
              <FieldRow>
                <EntityPicker
                  {...staff.picker}
                  id={`${uid}-shift-person`}
                  name="person"
                  label={t("Person")}
                  required
                  error={errors.person}
                />
                <DatePickerField
                  id={`${uid}-shift-date`}
                  name="date"
                  label={t("Date")}
                  required
                  error={errors.date}
                  value={dialog.date}
                  onChange={(date) => {
                    setDialog((d) => (d ? { ...d, date } : d));
                    form.clear("date");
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
                  aria-describedby={clash}
                />
                <TimePickerField
                  id={`${uid}-shift-end`}
                  label={t("End")}
                  value={dialog.endTime}
                  onChange={(endTime) => setDialog((d) => (d ? { ...d, endTime } : d))}
                  aria-describedby={clash}
                />
                <Field>
                  <FieldLabel htmlFor={`${uid}-shift-break`}>{t("Break (min)")}</FieldLabel>
                  <NumberInput
                    id={`${uid}-shift-break`}
                    min={0}
                    max={SHIFT_BREAK_MINUTES.max}
                    value={dialog.breakMinutes}
                    onChange={(e) => setDialog((d) => (d ? { ...d, breakMinutes: e.target.value } : d))}
                    aria-describedby={`${uid}-shift-hours-hint`}
                  />
                </Field>
              </FieldRow>
              <FieldHint id={`${uid}-shift-hours-hint`}>
                {t("Worked hours are computed from start/end minus the break.")}
              </FieldHint>
              {clash ? (
                <FieldWarning id={clash} role="status">
                  {t("{{person}} already has a shift at that time: {{shifts}}.", {
                    person: clashes[0].personName ?? clashes[0].personnelId,
                    shifts: clashList(clashes, (one) => `${day(one.date)}, ${one.startTime}–${one.endTime}`),
                  })}
                </FieldWarning>
              ) : null}
              <Field>
                <FieldLabel htmlFor={`${uid}-shift-notes`}>{t("Notes")}</FieldLabel>
                <Input
                  id={`${uid}-shift-notes`}
                  value={dialog.notes}
                  onChange={(e) => setDialog((d) => (d ? { ...d, notes: e.target.value } : d))}
                  maxLength={NOTES_MAX}
                />
              </Field>
            </div>
            <FormDialogFooter cancel="Cancel" busy={busy}>
              <SaveButton isNew={!dialog.id} onClick={() => void onSave()} loading={busy}>
                {dialogWording("work_shift", !dialog.id).save}
              </SaveButton>
            </FormDialogFooter>
          </FormDialogShell>
        ) : null}

      <DeleteConfirmDialog title={t(RECORD_WORDING.work_shift.delete)} {...shiftDelete.dialogProps} />
      {conflictDialog}
    </section>
  );
}
