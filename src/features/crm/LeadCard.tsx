import type { DragEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { DataTableContactLink } from "@/components/ui/data-table-content";
import { isOwnRowClick } from "@/components/ui/data-table/data-table";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { BuildingsIcon, CalendarBlankIcon, DotsSixVerticalIcon, EnvelopeIcon, NotePencilIcon, PencilIcon, PhoneIcon, TrashIcon, UserIcon, UserCheckIcon } from "@/components/ui/phosphor-icons";
import type { LeadRecord } from "./crm-storage";
import { labelValue, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { formatFollowUp, LEAD_SOURCE } from "./lead-ui";
import { followUpState } from "@/shared/vocabularies";
import { Figure } from "@/components/ui/figure";
import { RECORD_WORDING } from "@/lib/record-wording";

/** One line of who the lead is and how to reach them; an email or phone is a link, as in every table. */
const contactLine = (Icon: typeof UserIcon, text: string, link?: "email" | "phone") => (
  <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
    <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
    <span className="truncate" data-tip={text}>{link ? <DataTableContactLink kind={link} value={text} /> : text}</span>
  </div>
);

/** A lead on the pipeline board: drag it to another stage; a click opens its activity log. */
export function LeadCard({
  lead,
  today,
  money,
  isDragging,
  isMoving,
  onDragStart,
  onDragEnd,
  onOpen,
  onActivity,
  onEdit,
  onDelete,
}: {
  lead: LeadRecord;
  /** The business day, for whether the follow-up is due. */
  today: string;
  money: (value: number) => string;
  isDragging: boolean;
  isMoving: boolean;
  onDragStart: (event: DragEvent) => void;
  onDragEnd: () => void;
  onOpen: () => void;
  onActivity: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const overdue = followUpState(lead, today) === "due";
  const hasContactIdentity = Boolean(lead.companyName || lead.contactName);
  const sourceLabel = lead.source ? LEAD_SOURCE.label(lead.source) : null;
  const followUpLabel = lead.nextFollowUpAt ? formatFollowUp(lead) : null;

  return (
    <Card
      data-lead-id={lead.id}
      draggable={!isMoving}
      onDragStart={onDragStart}
      // The card's click opens its activity log; its buttons keep their own.
      tabIndex={0}
      onClick={(event) => {
        if (isOwnRowClick(event)) onOpen();
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onOpen();
        }
      }}
      onDragEnd={onDragEnd}
      className={cn(
        // At rest a hairline; it lifts only while it is being dragged.
        "group cursor-pointer overflow-hidden transition-opacity duration-fast active:cursor-grabbing",
        isDragging && "opacity-40",
        isMoving && "pointer-events-none opacity-60",
      )}
    >
      <CardContent className="p-0">
        <div className="flex items-start gap-2 px-3 pb-2.5 pt-3">
          <DotsSixVerticalIcon
            data-lead-drag-grip
            className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground/50"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <h3
                className="line-clamp-2 min-w-0 text-control font-semibold leading-5 text-foreground"
                data-tip={lead.title}
              >
                {lead.title}
              </h3>
              {lead.customerId ? (
                <span
                  role="img"
                  tabIndex={0}
                  aria-label={t("Customer linked")}
                  data-tip={t("Customer linked")}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground"
                >
                  <UserCheckIcon className="h-4 w-4" />
                </span>
              ) : null}
            </div>

            {sourceLabel ? (
              <Badge icon={null} tone="neutral" className="max-w-full">
                <span className="truncate">{sourceLabel}</span>
              </Badge>
            ) : null}
          </div>
        </div>

        <div
          data-lead-contact-details
          className="w-full space-y-1 border-t border-border px-3 py-2"
        >
          {lead.companyName ? contactLine(BuildingsIcon, lead.companyName) : null}
          {lead.contactName ? contactLine(UserIcon, lead.contactName) : null}
          {!hasContactIdentity ? contactLine(UserIcon, t("No contact assigned")) : null}
          {lead.email ? contactLine(EnvelopeIcon, lead.email, "email") : null}
          {lead.phone ? contactLine(PhoneIcon, lead.phone, "phone") : null}
        </div>

        {/* The value is never cut: the follow-up drops to its own line when both do not fit. */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border px-3 py-2">
          <div className="shrink-0">
            <span className="sr-only">
              {t("Value estimate")}
            </span>
            {lead.valueEstimate != null ? (
              <Figure className="block text-control font-semibold text-foreground">{money(lead.valueEstimate)}</Figure>
            ) : (
              <p className="text-xs text-muted-foreground">
                {t("No value estimate")}
              </p>
            )}
          </div>
          {followUpLabel ? (
            // Red only once the day has come: a follow-up that is due.
            <Badge
              tone={overdue ? "danger" : "neutral"}
              icon={CalendarBlankIcon}
              data-tip={t("Next follow-up")}
              className="tabular-nums"
            >
              <span className="sr-only">{labelValue(t("Next follow-up"), followUpLabel)}</span>
              <span aria-hidden="true">{followUpLabel}</span>
            </Badge>
          ) : null}
        </div>
      </CardContent>

      <CardFooter
        className="justify-between border-t border-border p-1"
        onDragStart={(event) => event.stopPropagation()}
      >
        <IconActionButton
          type="button"
          draggable={false}
          onClick={onActivity}
          aria-label={t("New activity")}
        >
          <NotePencilIcon />
        </IconActionButton>
        <div className="flex items-center">
          <IconActionButton
            type="button"
            draggable={false}
            onClick={onEdit}
            aria-label={t(RECORD_WORDING.lead.edit)}
          >
            <PencilIcon />
          </IconActionButton>
          <IconActionButton
            type="button"
            draggable={false}
            tone="danger"
            onClick={onDelete}
            aria-label={t(RECORD_WORDING.lead.delete)}
          >
            <TrashIcon />
          </IconActionButton>
        </div>
      </CardFooter>
    </Card>
  );
}
