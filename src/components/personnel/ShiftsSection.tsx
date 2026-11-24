import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { ChevronLeft, ChevronRight, Clock, Pencil, Plus, Save, Trash2, X } from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";
import type { Personnel } from "@/lib/storage";

interface ShiftRecord {
  id: string;
  personnelId: string;
  personName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  hours: number;
  notes: string | null;
}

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
  canEdit,
}: {
  personnel: Personnel[];
  canEdit: boolean;
}) {
  const { toast } = useToast();
  const [anchor, setAnchor] = useState(() => new Date());
  const range = weekOf(anchor);
  const { data } = useRpcQuery<ShiftRecord[]>(api.shifts.listShifts, {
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
  const activePeople = personnel.filter((p) => p.employmentStatus !== "offboarded");

  const shiftWeek = (delta: number) => {
    const next = new Date(anchor);
    next.setDate(anchor.getDate() + delta * 7);
    setAnchor(next);
  };

  const onSave = async () => {
    if (!dialog) return;
    setBusy(true);
    try {
      await rpcMutation(rpcApi.shifts.upsertShift, {
        id: dialog.id,
        personnelId: dialog.personnelId,
        date: dialog.date,
        startTime: dialog.startTime,
        endTime: dialog.endTime,
        breakMinutes: Number(dialog.breakMinutes) || 0,
        notes: dialog.notes.trim() || undefined,
        clientMutationId: createClientMutationId(),
      });
      invalidateRpc([rpcApi.shifts.listShifts]);
      toast({ title: t("Shift saved") });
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

  const onDelete = async (shift: ShiftRecord) => {
    try {
      await rpcMutation(rpcApi.shifts.deleteShift, {
        id: shift.id,
        clientMutationId: createClientMutationId(),
      });
      invalidateRpc([rpcApi.shifts.listShifts]);
      toast({ title: t("Shift deleted") });
    } catch (err) {
      toast({
        title: t("Couldn't delete the shift"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5" />
            {t("Worked hours")}
          </CardTitle>
          <CardDescription className="font-body">
            {t("Shifts per person — exported to your accountant with the monthly package.")}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <DataTableIconActionButton type="button" onClick={() => shiftWeek(-1)} aria-label={t("Previous week")}>
            <ChevronLeft className="h-4 w-4" />
          </DataTableIconActionButton>
          <span className="text-sm tabular-nums text-muted-foreground">
            {range.from} — {range.to}
          </span>
          <DataTableIconActionButton type="button" onClick={() => shiftWeek(1)} aria-label={t("Next week")}>
            <ChevronRight className="h-4 w-4" />
          </DataTableIconActionButton>
          {canEdit ? (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setDialog({
                  personnelId: activePeople[0]?.id ?? "",
                  date: iso(new Date()),
                  startTime: "09:00",
                  endTime: "17:00",
                  breakMinutes: "30",
                  notes: "",
                })
              }
            >
              <Plus className="mr-1 h-4 w-4" />
              {t("Add shift")}
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {shifts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No shifts this week.")}</p>
        ) : (
          <>
            <ul className="divide-y">
              {shifts.map((shift) => (
                <li key={shift.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                  <span className="w-24 tabular-nums text-muted-foreground">{shift.date}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {shift.personName ?? shift.personnelId}
                  </span>
                  <span className="tabular-nums">
                    {shift.startTime}–{shift.endTime}
                    {shift.breakMinutes ? ` (−${shift.breakMinutes}′)` : ""}
                  </span>
                  <span className="w-14 text-right font-mono tabular-nums">{shift.hours}{t("h")}</span>
                  {canEdit ? (
                    <span className="flex items-center gap-1">
                      <DataTableIconActionButton
                        type="button"
                        onClick={() =>
                          setDialog({
                            id: shift.id,
                            personnelId: shift.personnelId,
                            date: shift.date,
                            startTime: shift.startTime,
                            endTime: shift.endTime,
                            breakMinutes: String(shift.breakMinutes ?? 0),
                            notes: shift.notes ?? "",
                          })
                        }
                        aria-label={t("Edit shift")}
                      >
                        <Pencil className="h-4 w-4" />
                      </DataTableIconActionButton>
                      <DataTableIconActionButton
                        type="button"
                        tone="danger"
                        onClick={() => void onDelete(shift)}
                        aria-label={t("Delete shift")}
                      >
                        <Trash2 className="h-4 w-4" />
                      </DataTableIconActionButton>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-right text-sm font-medium">
              {t("Week total")}: <span className="font-mono tabular-nums">{totalHours}{t("h")}</span>
            </p>
          </>
        )}
      </CardContent>

      <Dialog open={dialog !== null} onOpenChange={(open) => { if (!open) setDialog(null); }}>
        {dialog ? (
          <FormDialogShell
            module="personnel"
            title={dialog.id ? t("Edit shift") : t("Add shift")}
            description={t("Worked hours are computed from start/end minus the break.")}
            contentClassName="sm:max-w-lg"
          >
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="shift-person">
                    {t("Person")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Select
                    value={dialog.personnelId || undefined}
                    onValueChange={(v) => setDialog((d) => (d ? { ...d, personnelId: v } : d))}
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
                </Field>
                <Field>
                  <FieldLabel htmlFor="shift-date">
                    {t("Date")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Input
                    id="shift-date"
                    type="date"
                    value={dialog.date}
                    onChange={(e) => setDialog((d) => (d ? { ...d, date: e.target.value } : d))}
                  />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="shift-start">{t("Start")}</FieldLabel>
                  <Input
                    id="shift-start"
                    type="time"
                    value={dialog.startTime}
                    onChange={(e) => setDialog((d) => (d ? { ...d, startTime: e.target.value } : d))}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="shift-end">{t("End")}</FieldLabel>
                  <Input
                    id="shift-end"
                    type="time"
                    value={dialog.endTime}
                    onChange={(e) => setDialog((d) => (d ? { ...d, endTime: e.target.value } : d))}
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
                  />
                </Field>
              </div>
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
              <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>
                <X />
                {t("Cancel")}
              </Button>
              <Button onClick={onSave} disabled={busy || !dialog.personnelId || !dialog.date}>
                {dialog.id ? <Save /> : <Plus />}
                {dialog.id ? t("Update shift") : t("Add shift")}
              </Button>
            </FormDialogFooter>
          </FormDialogShell>
        ) : null}
      </Dialog>
    </Card>
  );
}
