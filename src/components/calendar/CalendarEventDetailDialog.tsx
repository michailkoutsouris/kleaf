import { useState } from "react";
import { Link } from "react-router-dom";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { sourceTitle } from "@/components/calendar/calendar-shared";
import { ColorDot } from "@/components/ui/color-dot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { FactList, type Fact } from "@/components/ui/page-header";
import { PencilSimpleLineIcon, LinkIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import type { CalendarEventRecord, CalendarSourceRecord } from "@/lib/calendar-events";
import { deleteCalendarEvent } from "@/lib/calendar-storage";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import type { Vocabulary } from "@/lib/vocabulary";
import { APPOINTMENT_STATUS } from "@/components/appointments/appointment-ui";
import { BOOKING_STATUS } from "@/components/bookings/booking-ui";
import { CUSTOMER_SEGMENT } from "@/components/customers/customer-ui";
import { LISTING_STATUS, RENTAL_STATUS } from "@/components/vehicles/vehicle-ui";

// An operation event's status is its record's own status (a customer's is its
// segment), so the record's vocabulary words it.
const STATUS_BY_RECORD_TABLE: Record<string, Vocabulary<string>> = {
  customers: CUSTOMER_SEGMENT,
  bookings: BOOKING_STATUS,
  serviceAppointments: APPOINTMENT_STATUS,
  rentalAgreements: RENTAL_STATUS,
  vehicleSalesListings: LISTING_STATUS,
};

function formatEventDate(value: string | undefined, allDay: boolean) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return formatDate(date, {
    day: "2-digit",
    month: "long",
    year: "numeric",
    ...(allDay ? {} : { hour: "2-digit", minute: "2-digit" }),
  });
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
  const { toast } = useToast();
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const calendar = calendars.find((source) => source.id === event?.calendarId);
  const canModifyCustomEvent = Boolean(event && event.source === "custom");

  const handleDelete = async () => {
    if (!event?.recordId || event.source !== "custom") {
      return;
    }
    setIsDeleting(true);
    try {
      await deleteCalendarEvent(event.recordId);
      toast({
        title: t("Event deleted"),
        description: t("The event has been removed from your calendar."),
        actions: [toastLinks.history()],
      });
      setConfirming(false);
      onDeleted();
      onClose();
    } catch (error) {
      console.error("Failed to delete calendar event", error);
      toast({
        title: t("Couldn't delete event"),
        description: t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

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
          ? [{ label: t("Record"), value: <span className="font-mono text-xs">{event.recordId}</span> }]
          : []),
      ]
    : [];

  const status = event?.recordTable ? STATUS_BY_RECORD_TABLE[event.recordTable] : undefined;

  return (
    <>
      <FormDialogShell open={Boolean(event) && !confirming} onClose={onClose} title={event?.title} size="xl" allowDismiss>
        {event ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {event.status ? (
                <Badge tone={status?.tone(event.status) ?? "neutral"} icon={null}>
                  {status?.label(event.status) ?? event.status}
                </Badge>
              ) : null}
              <Badge tone="neutral" icon={null}>
                {event.allDay ? t("All-day") : t("Timed")}
              </Badge>
              {event.recurrence ? <Badge tone="neutral" icon={null}>{t("Repeating")}</Badge> : null}
            </div>
            <FactList items={facts} />
            {event.description ? (
              <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                {event.description}
              </p>
            ) : null}
          </div>
        ) : null}

        <FormDialogFooter>
          {canModifyCustomEvent ? (
            <Button
              type="button"
              variant="danger"
              className="mr-auto"
              onClick={() => setConfirming(true)}
            >
              <TrashIcon />
              {t("Delete")}
            </Button>
          ) : null}
          <DialogClose asChild>
            <Button type="button" variant="outline">
              <XIcon />
              {t("Close")}
            </Button>
          </DialogClose>
          {event?.sourceRoute ? (
            <Button asChild variant={canModifyCustomEvent ? "outline" : "default"}>
              <Link to={event.sourceRoute}>
                <LinkIcon />
                {t("Open Source")}
              </Link>
            </Button>
          ) : null}
          {canModifyCustomEvent && event ? (
            <Button type="button" onClick={() => onEdit(event)}>
              <PencilSimpleLineIcon />
              {t("Edit")}
            </Button>
          ) : null}
        </FormDialogFooter>
      </FormDialogShell>

      <DeleteConfirmDialog
        open={confirming}
        title={t("Delete event")}
        description={t("You can undo this from History.")}
        itemName={event?.title}
        isLoading={isDeleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
