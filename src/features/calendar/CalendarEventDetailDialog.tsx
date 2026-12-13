import { Link } from "react-router-dom";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { eventStatusVocabulary, sourceTitle } from "./calendar-shared";
import { ColorDot } from "@/components/ui/color-dot";
import { Badge, VocabularyBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { FactList, type Fact } from "@/components/ui/page-header";
import { PencilSimpleLineIcon, LinkIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { eventRoute, type CalendarEventRecord, type CalendarSourceRecord } from "./calendar-events";
import { deleteCalendarEvent } from "./calendar-storage";
import { RECORD_DATE, RECORD_DATE_TIME, formatDate, parseDateValue } from "@/lib/formats";
import { isCalendarDate } from "@/shared/business-dates";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { NotesDisplay } from "@/components/ui/field";
import { Figure } from "@/components/ui/figure";
import { useRowDelete } from "@/hooks/use-row-delete";

function formatEventDate(value: string | undefined, allDay: boolean) {
  if (!value) return "";
  if (allDay && isCalendarDate(value)) {
    const day = parseDateValue(value);
    return day ? formatDate(day, RECORD_DATE) : value;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return formatDate(date, allDay ? RECORD_DATE : RECORD_DATE_TIME);
}

/** One event, read-only: when and where it is, the record it came from, and (for the owner's own events) Edit and Delete. */
export function CalendarEventDetailDialog({
  event,
  calendars,
  onClose,
  onEdit,
  onDeleted,
}: {
  event: CalendarEventRecord | null;
  calendars: CalendarSourceRecord[];
  onClose: () => void;
  onEdit: (event: CalendarEventRecord) => void;
  onDeleted: () => void;
}) {
  const calendar = calendars.find((source) => source.id === event?.calendarId);
  const canModifyCustomEvent = Boolean(event?.recordId && event.source === "custom");
  const eventDelete = useRowDelete(
    null,
    async (deleted: CalendarEventRecord, options) => {
      await deleteCalendarEvent(deleted.recordId!, options);
      onDeleted();
      onClose();
    },
    { kind: "calendar_event", rowId: (deleted) => deleted.recordId!, name: (deleted) => deleted.title },
  );

  const facts: Fact[] = event
    ? [
        {
          label: t("Calendar"),
          value: (
            <>
              <ColorDot color={event.color ?? calendar?.color} />
              {sourceTitle(calendar)}
            </>
          ),
        },
        { label: t("Start"), value: formatEventDate(event.start, event.allDay) },
        { label: t("End"), value: event.end ? formatEventDate(event.end, event.allDay) : "—" },
        ...(event.location ? [{ label: t("Location"), value: event.location }] : []),
        ...(event.recordId
          ? [{ label: t("Record"), value: <Figure className="text-xs">{event.recordId}</Figure> }]
          : []),
      ]
    : [];

  const status = event ? eventStatusVocabulary(event) : undefined;

  return (
    <>
      <FormDialogShell open={Boolean(event) && !eventDelete.pending} onClose={onClose} title={event?.title} size="xl" allowDismiss>
        {event ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {event.status ? (
                status ? <VocabularyBadge vocabulary={status} value={event.status} /> : <Badge tone="neutral">{event.status}</Badge>
              ) : null}
              <Badge tone="neutral" icon={null}>
                {event.allDay ? t("All-day") : t("Timed")}
              </Badge>
              {event.recurrence ? <Badge tone="neutral" icon={null}>{t("Repeating")}</Badge> : null}
            </div>
            <FactList items={facts} />
            <NotesDisplay title={t("Description")} notes={event.description} />
          </div>
        ) : null}

        <FormDialogFooter
          leading={
            canModifyCustomEvent ? (
              <Button type="button" variant="danger" className="mr-auto" onClick={() => event && eventDelete.ask(event)}>
                <TrashIcon />
                {t("Delete")}
              </Button>
            ) : null
          }
          cancel="Close"
        >
          {event?.link ? (
            <Button asChild variant={canModifyCustomEvent ? "outline" : "default"}>
              <Link to={eventRoute(event)!}>
                <LinkIcon />
                {t("Open source")}
              </Link>
            </Button>
          ) : null}
          {canModifyCustomEvent && event ? (
            <Button type="submit" onClick={() => onEdit(event)}>
              <PencilSimpleLineIcon />
              {t("Edit")}
            </Button>
          ) : null}
        </FormDialogFooter>
      </FormDialogShell>

      <DeleteConfirmDialog title={t(RECORD_WORDING.calendar_event.delete)} {...eventDelete.dialogProps} />
    </>
  );
}
