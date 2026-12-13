import { useId, useState, type FormEvent } from "react";
import { VocabularyBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { DialogScrollBody } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { InsetList } from "@/components/ui/list";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyLine, ErrorState } from "@/components/ui/state";
import { ClockIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { addLeadActivity, type LeadRecord } from "./crm-storage";
import { RECORD_DATE_TIME, formatDate, parseDateTimeValue, toDateTimeValue } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { LEAD_ACTIVITY, LEAD_STAGE } from "./lead-ui";
import { useSave } from "@/hooks/use-save";
import { useFormErrors } from "@/hooks/use-form-errors";
import { maxLengths } from "@/lib/validation";
import { leadActivitySchema } from "./form-schemas";
import { LOGGED_LEAD_ACTIVITY_KINDS, type LoggedLeadActivityKind } from "@/shared/vocabularies";

const MAX = maxLengths(leadActivitySchema);

export function LeadActivityDialog({
  lead,
  onClose,
}: {
  lead: LeadRecord;
  onClose: () => void;
}) {
  const uid = useId();
  const [kind, setKind] = useState<LoggedLeadActivityKind>("note");
  const [body, setBody] = useState("");
  const [happenedAt, setHappenedAt] = useState(() => toDateTimeValue(new Date()));
  const { saving: busy, save, conflictDialog } = useSave();

  // Why the activity was refused, under the note; cleared as it is typed.
  const form = useFormErrors<"body">();
  const bodyError = form.errors.body;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = form.check(leadActivitySchema, { body });
    if (!parsed) return;
    const when = parseDateTimeValue(happenedAt);
    if (!when) return;
    await save(
      (atVersion) => addLeadActivity(lead.id, atVersion ?? lead.version, kind, parsed.body!, when.getTime()),
      {
        silent: true,
        errorTitle: t("Couldn't log the activity"),
        errorFallback: "We couldn't log this activity. Reload the lead and try again.",
        onSaved: onClose,
        onReload: onClose,
      },
    );
  };

  return (
    <>
    <FormDialogShell
      open
      onClose={onClose}
      fields={form.fields}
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
                <SelectOptions options={LEAD_ACTIVITY.options().filter((option) => (LOGGED_LEAD_ACTIVITY_KINDS as readonly string[]).includes(option.value))} />
              </SelectContent>
            </Select>
          </Field>

          <div className="grid gap-2 grid-cols-[minmax(0,1fr)_auto] items-end">
            <DateTimePickerField
              label={t("Date & time")}
              required
              value={happenedAt}
              onChange={setHappenedAt}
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

          <Field name="body">
            <FieldLabel htmlFor={`${uid}-act-body`} required>
              {t("What happened?")}
            </FieldLabel>
            <Textarea
              id={`${uid}-act-body`}
              value={body}
              onChange={(event) => {
                setBody(event.target.value);
                form.clear("body");
              }}
              placeholder={t("Add a short activity note")}
              rows={4}
              maxLength={MAX.body}
              aria-required="true"
              aria-invalid={bodyError ? true : undefined}
              aria-describedby={bodyError ? `${uid}-act-body-error` : undefined}
            />
            {bodyError ? <FieldError id={`${uid}-act-body-error`}>{bodyError}</FieldError> : null}
          </Field>
        </div>

        <FormDialogFooter cancel="Cancel" busy={busy}>
          <SaveButton isNew onClick={submit} loading={busy} disabled={!happenedAt}>
            {t("Log activity")}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
}

function LeadTimeline({ lead }: { lead: LeadRecord }) {
  const { data: activities, isPending, error, refetch } = useRpcQuery(api.crm.listActivities, {
    leadId: lead.id,
  });

  if (isPending) return <LinesSkeleton />;
  if (error) return <ErrorState onRetry={() => void refetch()} />;
  if (activities.length === 0) return <EmptyLine>{t("No activity yet.")}</EmptyLine>;

  return (
    <DialogScrollBody className="max-h-[40vh]">
      <InsetList bare>
        {activities.map((activity) => (
          <li key={activity.id} className="py-2.5 text-sm first:pt-0">
            <div className="flex items-center justify-between gap-2">
              <VocabularyBadge vocabulary={LEAD_ACTIVITY} value={activity.kind} />
              <span className="text-xs tabular-nums text-muted-foreground">
                {formatDate(activity.happenedAt, RECORD_DATE_TIME)}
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
      <FormDialogFooter cancel="Close">
      </FormDialogFooter>
    </FormDialogShell>
  );
}
