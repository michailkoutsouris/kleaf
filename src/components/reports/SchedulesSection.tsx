import { useMemo, useState } from "react";
import { CalendarClock, PaperPlaneRight, Pencil, Plus, Save, Trash2, X } from "@/components/ui/phosphor-icons";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { Dialog } from "@/components/ui/dialog";
import { FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { SavedReportRecord } from "@/lib/reports-storage";
import {
  deleteSchedule,
  runScheduleNow,
  saveSchedule,
  type ScheduleCadence,
  type ScheduleKind,
  type ScheduleRecord,
} from "@/lib/schedules-storage";

const KIND_LABELS: Record<ScheduleKind, string> = {
  report: "Saved report",
  low_stock: "Low stock alert",
  receivables: "Receivables alert",
  expiring_lots: "Expiring lots alert",
  count_due: "Cycle count reminder",
  followups_due: "Follow-ups reminder",
};

const CADENCE_LABELS: Record<ScheduleCadence, string> = {
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
};

const WEEKDAY_LABELS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const STATUS_LABELS: Record<string, string> = {
  sent: "Sent",
  skipped: "Email not configured",
  empty: "Nothing to report",
  error: "Failed",
};

const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

function cadenceSummary(s: ScheduleRecord): string {
  if (s.cadence === "weekly") {
    return `${t(CADENCE_LABELS.weekly)} · ${t(WEEKDAY_LABELS[(s.dayOfWeek ?? 1) - 1])} ${hh(s.hourLocal)}`;
  }
  if (s.cadence === "monthly") {
    return `${t(CADENCE_LABELS.monthly)} · ${s.dayOfMonth ?? 1} · ${hh(s.hourLocal)}`;
  }
  return `${t(CADENCE_LABELS.daily)} · ${hh(s.hourLocal)}`;
}

interface DialogState {
  id?: string;
  kind: ScheduleKind;
  savedReportId: string;
  cadence: ScheduleCadence;
  dayOfWeek: number;
  dayOfMonth: number;
  hourLocal: number;
  recipientsText: string;
  enabled: boolean;
}

const EMPTY_STATE: DialogState = {
  kind: "report",
  savedReportId: "",
  cadence: "weekly",
  dayOfWeek: 1,
  dayOfMonth: 1,
  hourLocal: 7,
  recipientsText: "",
  enabled: true,
};

export function SchedulesSection({
  saved,
  canEdit,
  defaultRecipient,
}: {
  saved: SavedReportRecord[];
  canEdit: boolean;
  defaultRecipient?: string | null;
}) {
  const { toast } = useToast();
  const { data } = useRpcQuery<ScheduleRecord[]>(api.schedules.listSchedules, {});
  const schedules = useMemo(() => data ?? [], [data]);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<DialogState>(EMPTY_STATE);
  const [busy, setBusy] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);

  const patch = (p: Partial<DialogState>) => setForm((f) => ({ ...f, ...p }));

  const openNew = () => {
    setForm({
      ...EMPTY_STATE,
      savedReportId: saved[0]?.publicId ?? "",
      recipientsText: defaultRecipient ?? "",
    });
    setDialogOpen(true);
  };

  const openEdit = (s: ScheduleRecord) => {
    setForm({
      id: s.id,
      kind: s.kind,
      savedReportId: s.savedReportId ?? "",
      cadence: s.cadence,
      dayOfWeek: s.dayOfWeek ?? 1,
      dayOfMonth: s.dayOfMonth ?? 1,
      hourLocal: s.hourLocal,
      recipientsText: s.recipients.join(", "),
      enabled: s.enabled,
    });
    setDialogOpen(true);
  };

  const recipients = form.recipientsText
    .split(/[,;\s]+/)
    .map((r) => r.trim())
    .filter(Boolean);
  const formValid =
    recipients.length > 0 && (form.kind !== "report" || Boolean(form.savedReportId));

  const onSave = async () => {
    setBusy(true);
    try {
      await saveSchedule({
        id: form.id,
        kind: form.kind,
        savedReportId: form.kind === "report" ? form.savedReportId : undefined,
        cadence: form.cadence,
        dayOfWeek: form.cadence === "weekly" ? form.dayOfWeek : undefined,
        dayOfMonth: form.cadence === "monthly" ? form.dayOfMonth : undefined,
        hourLocal: form.hourLocal,
        recipients,
        enabled: form.enabled,
      });
      toast({ title: t("Schedule saved"), description: t("It will be emailed on its cadence.") });
      setDialogOpen(false);
    } catch (err) {
      toast({
        title: t("Couldn't save the schedule"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const onToggle = async (s: ScheduleRecord, enabled: boolean) => {
    try {
      await saveSchedule({
        id: s.id,
        kind: s.kind,
        savedReportId: s.savedReportId ?? undefined,
        cadence: s.cadence,
        dayOfWeek: s.dayOfWeek ?? undefined,
        dayOfMonth: s.dayOfMonth ?? undefined,
        hourLocal: s.hourLocal,
        recipients: s.recipients,
        enabled,
      });
    } catch (err) {
      toast({
        title: t("Couldn't save the schedule"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  const onRunNow = async (s: ScheduleRecord) => {
    setRunningId(s.id);
    try {
      const result = await runScheduleNow(s.id);
      if (result.status === "sent") {
        toast({ title: t("Email sent"), description: result.recipients.join(", ") });
      } else if (result.status === "empty") {
        toast({ title: t("Nothing to report"), description: t("The digest had no rows, so no email was sent.") });
      } else if (result.status === "skipped") {
        toast({ title: t("Email not configured"), description: t("Outbound email is not configured on the server.") });
      } else {
        toast({ title: t("Failed"), description: result.error ?? "", variant: "destructive" });
      }
    } catch (err) {
      toast({
        title: t("Failed"),
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setRunningId(null);
    }
  };

  const onDelete = async (s: ScheduleRecord) => {
    try {
      await deleteSchedule(s.id);
      toast({ title: t("Schedule deleted") });
    } catch (err) {
      toast({
        title: t("Couldn't delete the schedule"),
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
            <CalendarClock className="h-5 w-5" />
            {t("Scheduled emails & alerts")}
          </CardTitle>
          <CardDescription className="font-body">
            {t("Email saved reports on a cadence, or get low-stock and receivables digests.")}
          </CardDescription>
        </div>
        {canEdit ? (
          <Button type="button" variant="outline" onClick={openNew}>
            <Plus className="mr-1 h-4 w-4" />
            {t("New schedule")}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="pt-0">
        {schedules.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("No schedules yet")}</p>
        ) : (
          <ul className="divide-y">
            {schedules.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {/* default alert names are stored in English and double as i18n keys;
                        custom names fall through t() unchanged */}
                    <span className="truncate font-medium">{t(s.name)}</span>
                    <Badge variant="secondary">{t(KIND_LABELS[s.kind])}</Badge>
                  </div>
                  <p className="truncate text-sm text-muted-foreground">
                    {cadenceSummary(s)} · {s.recipients.join(", ")}
                    {s.lastStatus ? (
                      <>
                        {" · "}
                        <span className={s.lastStatus === "error" ? "text-destructive" : undefined}>
                          {t(STATUS_LABELS[s.lastStatus] ?? s.lastStatus)}
                        </span>
                      </>
                    ) : null}
                  </p>
                </div>
                {canEdit ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Switch
                      checked={s.enabled}
                      onCheckedChange={(v) => onToggle(s, v)}
                      aria-label={t("Enabled")}
                    />
                    <DataTableIconActionButton
                      type="button"
                      onClick={() => onRunNow(s)}
                      disabled={runningId === s.id}
                      aria-label={t("Send now")}
                      title={t("Send now")}
                    >
                      <PaperPlaneRight className="h-4 w-4" />
                    </DataTableIconActionButton>
                    <DataTableIconActionButton
                      type="button"
                      onClick={() => openEdit(s)}
                      aria-label={t("Edit schedule")}
                      title={t("Edit schedule")}
                    >
                      <Pencil className="h-4 w-4" />
                    </DataTableIconActionButton>
                    <DataTableIconActionButton
                      type="button"
                      tone="danger"
                      onClick={() => onDelete(s)}
                      aria-label={t("Delete schedule")}
                      title={t("Delete schedule")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </DataTableIconActionButton>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <FormDialogShell
          module="reports"
          title={form.id ? t("Edit schedule") : t("New schedule")}
          description={t("Email saved reports on a cadence, or get low-stock and receivables digests.")}
          contentClassName="sm:max-w-xl"
        >
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="sch-kind">{t("Type")}</FieldLabel>
                <Select value={form.kind} onValueChange={(v) => patch({ kind: v as ScheduleKind })}>
                  <SelectTrigger id="sch-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(KIND_LABELS) as ScheduleKind[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {t(KIND_LABELS[k])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {form.kind === "report" ? (
                <div>
                  <FieldLabel htmlFor="sch-report">
                    {t("Saved report")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Select
                    value={form.savedReportId || undefined}
                    onValueChange={(v) => patch({ savedReportId: v })}
                  >
                    <SelectTrigger id="sch-report">
                      <SelectValue placeholder={t("Select a saved report")} />
                    </SelectTrigger>
                    <SelectContent>
                      {saved.map((r) => (
                        <SelectItem key={r.publicId} value={r.publicId}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <FieldLabel htmlFor="sch-cadence">{t("Cadence")}</FieldLabel>
                <Select value={form.cadence} onValueChange={(v) => patch({ cadence: v as ScheduleCadence })}>
                  <SelectTrigger id="sch-cadence">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(CADENCE_LABELS) as ScheduleCadence[]).map((c) => (
                      <SelectItem key={c} value={c}>
                        {t(CADENCE_LABELS[c])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {form.cadence === "weekly" ? (
                <div>
                  <FieldLabel htmlFor="sch-dow">{t("Day of week")}</FieldLabel>
                  <Select value={String(form.dayOfWeek)} onValueChange={(v) => patch({ dayOfWeek: Number(v) })}>
                    <SelectTrigger id="sch-dow">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WEEKDAY_LABELS.map((d, i) => (
                        <SelectItem key={d} value={String(i + 1)}>
                          {t(d)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              {form.cadence === "monthly" ? (
                <div>
                  <FieldLabel htmlFor="sch-dom">{t("Day of month")}</FieldLabel>
                  <Input
                    id="sch-dom"
                    type="number"
                    min={1}
                    max={28}
                    value={form.dayOfMonth}
                    onChange={(e) =>
                      patch({ dayOfMonth: Math.min(28, Math.max(1, Number(e.target.value) || 1)) })
                    }
                  />
                </div>
              ) : null}
              <div>
                <FieldLabel htmlFor="sch-hour">{t("Send at")}</FieldLabel>
                <Select value={String(form.hourLocal)} onValueChange={(v) => patch({ hourLocal: Number(v) })}>
                  <SelectTrigger id="sch-hour">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 24 }, (_, h) => (
                      <SelectItem key={h} value={String(h)}>
                        {hh(h)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="sch-recipients">
                {t("Recipients")} <span className="korvin-dialog-required">*</span>
              </FieldLabel>
              <Input
                id="sch-recipients"
                value={form.recipientsText}
                onChange={(e) => patch({ recipientsText: e.target.value })}
                placeholder="name@example.com, cfo@example.com"
              />
              <p className="mt-1 text-xs text-muted-foreground">{t("Separate multiple addresses with commas.")}</p>
            </div>

            <div className="flex items-center gap-2">
              <Switch
                id="sch-enabled"
                checked={form.enabled}
                onCheckedChange={(v) => patch({ enabled: v })}
              />
              <FieldLabel htmlFor="sch-enabled">{t("Enabled")}</FieldLabel>
            </div>
          </div>
          <FormDialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={busy}>
              <X />
              {t("Cancel")}
            </Button>
            <Button onClick={onSave} disabled={busy || !formValid}>
              {form.id ? <Save /> : <Plus />}
              {form.id ? t("Update schedule") : t("Create schedule")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </Card>
  );
}
