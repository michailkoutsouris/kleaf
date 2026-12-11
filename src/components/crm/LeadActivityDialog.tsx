import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { DialogScrollBody } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel, FieldRow } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { InsetList } from "@/components/ui/list";
import { ClockIcon, PlusIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { addLeadActivity, type LeadActivityRecord, type LeadRecord } from "@/lib/crm-storage";
import { toCrmMutationErrorDescription } from "@/lib/crm-error-messages";
import { formatDate, parseDateTimeValue, toDateTimeValue } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { toast } from "@/lib/toast";
import { LEAD_ACTIVITY, LEAD_STAGE } from "./lead-ui";

export function LeadActivityDialog({
  lead,
  onClose,
}: {
  lead: LeadRecord;
  onClose: () => void;
}) {
  const uid = useId();
  const [kind, setKind] = useState<"note" | "call" | "email" | "meeting">("note");
  const [body, setBody] = useState("");
  const [happenedAt, setHappenedAt] = useState(() => toDateTimeValue(new Date()));
  const [busy, setBusy] = useState(false);

  // Why the activity was refused, under the note; cleared as it is typed.
  const [bodyError, setBodyError] = useState<string>();
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) {
      setBodyError(t("Say what happened."));
      bodyRef.current?.focus();
      return;
    }
    const when = parseDateTimeValue(happenedAt);
    if (!when) return;
    setBusy(true);
    try {
      await addLeadActivity(lead.id, lead.version, kind, body.trim(), when.getTime());
      onClose();
    } catch (err) {
      toast({
        title: t("Couldn't log the activity"),
        description: toCrmMutationErrorDescription(err, "activity"),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormDialogShell
      open
      onClose={onClose}
      title={t("New activity")}
      size="xl"
    >
      <div>
        <div className="grid gap-4">
          <Field>
            <FieldLabel htmlFor={`${uid}-act-kind`}>{t("Type")}</FieldLabel>
            <Select value={kind} onValueChange={(value) => setKind(value as typeof kind)}>
              <SelectTrigger id={`${uid}-act-kind`}>
                <SelectValue placeholder={t("Select type")} />
              </SelectTrigger>
              <SelectContent>
                {/* A stage change is written by moving the lead, never added by hand. */}
                <SelectOptions options={LEAD_ACTIVITY.options().filter((option) => option.value !== "stage_change")} />
              </SelectContent>
            </Select>
          </Field>

          <div className="grid gap-2 grid-cols-[minmax(0,1fr)_auto] items-end">
            <DateTimePickerField
              label={t("Date & time")}
              required
              value={happenedAt}
              onChange={setHappenedAt}
              placeholder={t("Pick date & time")}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setHappenedAt(toDateTimeValue(new Date()))}
              disabled={busy}
            >
              <ClockIcon />
              {t("Now")}
            </Button>
          </div>

          <Field>
            <FieldLabel htmlFor={`${uid}-act-body`} required>
              {t("What happened?")}
            </FieldLabel>
            <Textarea
              ref={bodyRef}
              id={`${uid}-act-body`}
              value={body}
              onChange={(event) => {
                setBody(event.target.value);
                if (bodyError) setBodyError(undefined);
              }}
              placeholder={t("Add a short activity note")}
              rows={4}
              maxLength={4000}
              aria-required="true"
              aria-invalid={bodyError ? true : undefined}
              aria-describedby={bodyError ? `${uid}-act-body-error` : undefined}
            />
            {bodyError ? <FieldError id={`${uid}-act-body-error`}>{bodyError}</FieldError> : null}
          </Field>
        </div>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button onClick={submit} type="submit" loading={busy} disabled={!happenedAt}>
            <PlusIcon />
            {t("Log activity")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
}

function LeadTimeline({ lead }: { lead: LeadRecord }) {
  const { data } = useRpcQuery<LeadActivityRecord[]>(api.crm.listActivities, {
    leadId: lead.id,
  });
  const activities = useMemo(() => data ?? [], [data]);

  if (activities.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("No activity yet.")}</p>;
  }

  return (
    <DialogScrollBody className="max-h-[40vh]">
      <InsetList bare>
        {activities.map((activity) => (
          <li key={activity.id} className="py-2.5 text-sm first:pt-0">
            <div className="flex items-center justify-between gap-2">
              <Badge tone="neutral">
                {LEAD_ACTIVITY.label(activity.kind)}
              </Badge>
              <span className="text-xs tabular-nums text-muted-foreground">
                {formatDate(activity.happenedAt, { dateStyle: "short", timeStyle: "medium" })}
              </span>
            </div>
            {activity.body ? <p className="mt-1">{activity.body}</p> : null}
          </li>
        ))}
      </InsetList>
    </DialogScrollBody>
  );
}

/** A lead's activity log, with New activity beside it. */
export function LeadTimelineDialog({ lead, onClose }: { lead: LeadRecord; onClose: () => void }) {
  return (
    <FormDialogShell
      open
      onClose={onClose}
      quickAdd={[
        {
          id: "activity",
          label: t("New activity"),
          icon: PlusIcon,
          render: ({ close }) => (
            <LeadActivityDialog lead={lead} onClose={close} />
          ),
        },
      ]}
      title={lead.title}
      description={`${t("Activity log")} · ${LEAD_STAGE.label(lead.stage)}`}
      scrollBody={false}
      allowDismiss
    >
      <LeadTimeline lead={lead} />
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={() => onClose()}>
          <XIcon />
          {t("Close")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
