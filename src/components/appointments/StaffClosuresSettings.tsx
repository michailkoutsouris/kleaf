import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateRangePicker, type DateRangeValue } from "@/components/ui/date-range-picker";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Plus, Save, Trash2 } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  type StaffClosureRecurrence,
  type StaffClosureRule,
} from "@/lib/appointment-scheduling";
import { t } from "@/lib/i18n";
import {
  createClientMutationId,
  rpcMutation,
} from "@/lib/rpc-client";
import { invalidateRpc } from "@/lib/query-client";
import { api as rpcApi } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Personnel } from "@/lib/storage";

type BookingSettingsResponse = {
  booking?: { staffClosures?: StaffClosureRule[] };
};

type Props = {
  personnel: Personnel[];
  canEdit: boolean;
};

const WEEKDAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
] as const;

export function StaffClosuresSettings({ personnel, canEdit }: Props) {
  const { toast } = useToast();
  const { data } = useRpcQuery<BookingSettingsResponse>(
    rpcApi.settings.getSettings,
    {},
  );
  const [rules, setRules] = useState<StaffClosureRule[]>([]);
  const [range, setRange] = useState<DateRangeValue>({});
  const [staffIds, setStaffIds] = useState<string[]>([]);
  const [allDay, setAllDay] = useState(true);
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("17:00");
  const [recurrence, setRecurrence] =
    useState<StaffClosureRecurrence>("none");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [label, setLabel] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data?.booking?.staffClosures) {
      setRules(data.booking.staffClosures);
    }
  }, [data?.booking?.staffClosures]);

  const activePersonnel = useMemo(
    () => personnel.filter((person) => person.employmentStatus === "active"),
    [personnel],
  );
  const nameById = useMemo(
    () =>
      new Map(
        personnel.map((person) => [
          person.id,
          person.preferredName || person.fullName,
        ]),
      ),
    [personnel],
  );

  const addRule = () => {
    if (!range.from || !range.to || staffIds.length === 0) {
      toast({
        title: t("Closure is incomplete"),
        description: t("Choose at least one staff member and a date range."),
        variant: "destructive",
      });
      return;
    }
    if (!allDay && end <= start) {
      toast({
        title: t("Closure is incomplete"),
        description: t("End time must be after start time"),
        variant: "destructive",
      });
      return;
    }
    const recurrenceWeekdays =
      recurrence === "weekly"
        ? weekdays.length
          ? weekdays
          : [new Date(`${range.from}T12:00:00`).getDay() || 7]
        : undefined;
    setRules((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        staffIds,
        dateFrom: range.from!,
        dateTo: range.to!,
        allDay,
        start,
        end,
        recurrence,
        weekdays: recurrenceWeekdays,
        label: label.trim() || undefined,
      },
    ]);
    setRange({});
    setStaffIds([]);
    setLabel("");
    setWeekdays([]);
  };

  const save = async () => {
    setSaving(true);
    try {
      await rpcMutation(rpcApi.settings.updateBookingSettings, {
        staffClosures: rules,
        clientMutationId: createClientMutationId(),
      });
      invalidateRpc([rpcApi.settings.getSettings]);
      toast({
        title: t("Staff closures saved"),
        description: t(
          "The selected staff schedules and public booking availability were updated.",
        ),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save staff closures"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4 section-change">
      <SectionHeader
        title={t("Staff closures")}
        description={t(
          "Block one or more staff members for a date span, a partial day or a recurring pattern.",
        )}
      />

      <div className="space-y-5 rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="space-y-3">
            <Field>
              <FieldLabel>{t("Staff members")}</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-2">
                {activePersonnel.map((person) => (
                  <label
                    key={person.id}
                    className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm"
                  >
                    <Checkbox
                      checked={staffIds.includes(person.id)}
                      disabled={!canEdit}
                      onCheckedChange={(checked) =>
                        setStaffIds((current) =>
                          checked === true
                            ? [...new Set([...current, person.id])]
                            : current.filter((id) => id !== person.id),
                        )
                      }
                    />
                    <span className="truncate">
                      {person.preferredName || person.fullName}
                    </span>
                  </label>
                ))}
              </div>
            </Field>
            <Field>
              <FieldLabel>{t("Date range")}</FieldLabel>
              <DateRangePicker
                value={range}
                onChange={setRange}
                placeholder={t("Pick a date range")}
                className="w-full"
              />
            </Field>
          </div>

          <div className="grid content-start gap-3 sm:grid-cols-2">
            <Field className="sm:col-span-2">
              <FieldLabel>{t("Recurrence")}</FieldLabel>
              <Select
                value={recurrence}
                onValueChange={(value) =>
                  setRecurrence(value as StaffClosureRecurrence)
                }
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t("No recurrence")}</SelectItem>
                  <SelectItem value="weekly">{t("Weekly")}</SelectItem>
                  <SelectItem value="monthly">{t("Monthly")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            {recurrence === "weekly" ? (
              <div className="flex flex-wrap gap-1.5 sm:col-span-2">
                {WEEKDAYS.map(([day, dayLabel]) => (
                  <Button
                    key={day}
                    type="button"
                    size="sm"
                    variant={weekdays.includes(day) ? "default" : "outline"}
                    onClick={() =>
                      setWeekdays((current) =>
                        current.includes(day)
                          ? current.filter((value) => value !== day)
                          : [...current, day],
                      )
                    }
                  >
                    {t(dayLabel)}
                  </Button>
                ))}
              </div>
            ) : null}
            <label className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm sm:col-span-2">
              <span>{t("All day")}</span>
              <Switch checked={allDay} onCheckedChange={setAllDay} />
            </label>
            <Input
              type="time"
              value={start}
              disabled={allDay}
              onChange={(event) => setStart(event.target.value)}
              aria-label={t("Start")}
            />
            <Input
              type="time"
              value={end}
              disabled={allDay}
              onChange={(event) => setEnd(event.target.value)}
              aria-label={t("End")}
            />
            <Input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder={t("Optional closure label")}
              className="sm:col-span-2"
              maxLength={200}
            />
            <Button
              type="button"
              variant="outline"
              className="sm:col-span-2"
              disabled={!canEdit}
              onClick={addRule}
            >
              <Plus />
              {t("Add closure")}
            </Button>
          </div>
        </div>

        <div className="grid gap-2">
          {rules.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              {t("No staff closures configured.")}
            </p>
          ) : (
            rules.map((rule) => (
              <div
                key={rule.id}
                className="flex flex-col gap-3 rounded-md border border-border px-3 py-3 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {rule.staffIds.map((id) => nameById.get(id) || id).join(", ")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {rule.dateFrom} – {rule.dateTo} · {t(
                      rule.recurrence === "weekly"
                        ? "Weekly"
                        : rule.recurrence === "monthly"
                          ? "Monthly"
                          : "No recurrence",
                    )} · {rule.allDay ? t("All day") : `${rule.start}–${rule.end}`}
                    {rule.label ? ` · ${rule.label}` : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  disabled={!canEdit}
                  onClick={() =>
                    setRules((current) => current.filter((item) => item.id !== rule.id))
                  }
                  aria-label={t("Remove closure")}
                >
                  <Trash2 />
                </Button>
              </div>
            ))
          )}
        </div>

        {canEdit ? (
          <Button
            type="button"
            className="w-full"
            disabled={saving}
            onClick={() => void save()}
          >
            <Save />
            {saving ? t("Saving...") : t("Save staff closures")}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
