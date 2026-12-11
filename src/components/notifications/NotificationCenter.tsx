import { forwardRef, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { WarningCircleIcon, WarningIcon, BellIcon, ChecksIcon, CheckCircleIcon, InfoIcon, ArrowClockwiseIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { TONE_TEXT } from "@/components/ui/tone";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { toast } from "@/lib/toast";
import { formatAttentionDetail } from "@/lib/attention-detail";
import { resolveLink } from "@/lib/toast-actions";
import { formatDate, formatTimeAgo } from "@/lib/formats";
import { addDays, dateInTimeZone } from "@/shared/business-dates";
import { useBusiness } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import {
  clearNotifications,
  dismissNotification,
  markNotificationsRead,
  syncAttentionNotifications,
  type NotificationKind,
  type NotificationRecord,
} from "@/lib/notifications-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { cn } from "@/lib/utils";

/**
 * Records each new Needs attention item in the notification history, silently
 * (the bell's count shows them): once the reminders first load after unlock,
 * and whenever they change. It reads the same query as the dashboard's card, so
 * it refetches when a change in any window refreshes the data, and structural
 * sharing keeps `data` the same object when nothing changed: no loop, no polling.
 */
export function useAttentionSync() {
  const { data } = useRpcQuery(api.reminders.listReminders, {});
  useEffect(() => {
    if (data === undefined) return;
    // A failed sync is tried again with the next change; the dashboard still lists the items.
    syncAttentionNotifications().catch(() => undefined);
  }, [data]);
}

const KIND: Record<NotificationKind, { icon: typeof InfoIcon; className: string }> = {
  success: { icon: CheckCircleIcon, className: TONE_TEXT.success },
  error: { icon: WarningCircleIcon, className: TONE_TEXT.danger },
  warning: { icon: WarningIcon, className: TONE_TEXT.warning },
  info: { icon: InfoIcon, className: TONE_TEXT.neutral },
};

/** A notification's business date ("YYYY-MM-DD"): the panel groups by the business's days. */
const dayKey = (ms: number, timeZone: string) => dateInTimeZone(timeZone, ms);

/** "Today", "Yesterday", else the date (with the year once it is another year's). */
function dayTitle(day: string, timeZone: string) {
  const today = dateInTimeZone(timeZone);
  if (day === today) return t("Today");
  if (day === addDays(today, -1)) return t("Yesterday");
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return formatDate(`${day}T00:00:00`, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
}

const failed = () => toast({ title: t("Couldn't save changes"), variant: "destructive" });

/**
 * The notification center: the bell's panel on the right, a card like the page
 * panel. It lists every notification this business file keeps, newest first,
 * by day; an unread one has a cobalt dot. Opening it marks nothing read: an
 * action, Mark all read or Dismiss does. An action opens its route, marks the
 * notification read and closes the panel. Escape and Close close it; focus goes
 * into it when it opens (Layout gives it back to the bell).
 */
export const NotificationCenter = forwardRef<HTMLElement, { open: boolean; onClose: () => void }>(
  function NotificationCenter({ open, onClose }, ref) {
    const navigate = useNavigate();
    const { formatAmount } = useOrganizationCurrency();
    const { timeZone } = useBusiness();
    const { data, isPending, isError, refetch } = useRpcQuery<NotificationRecord[]>(api.notifications.list, {}, { enabled: open });
    const rows = useMemo(() => data ?? [], [data]);
    const unread = rows.some((row) => !row.readAt);
    const [confirmClear, setConfirmClear] = useState(false);

    const panelRef = useRef<HTMLElement | null>(null);
    const setRefs = (node: HTMLElement | null) => {
      panelRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    };

    useEffect(() => {
      if (open) panelRef.current?.focus();
    }, [open]);
    // A dismissed row's button, or one that turned disabled, drops focus to the page: keep it in the panel.
    useEffect(() => {
      if (!open) return;
      const frame = requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) panelRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }, [open, rows]);

    const groups = useMemo(() => {
      const byDay = new Map<string, NotificationRecord[]>();
      for (const row of rows) byDay.set(dayKey(row.createdAt, timeZone), [...(byDay.get(dayKey(row.createdAt, timeZone)) ?? []), row]);
      return [...byDay.values()];
    }, [rows, timeZone]);

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
      // A dialog opened from here is portalled: its keys reach this handler through React, not through the DOM.
      if (event.key !== "Escape" || !event.currentTarget.contains(event.target as Node)) return;
      event.preventDefault();
      onClose();
    };

    const runAction = (row: NotificationRecord, to: string) => {
      if (!row.readAt) markNotificationsRead(row.id).catch(failed);
      onClose();
      navigate(to);
    };

    return (
      <aside
        ref={setRefs}
        id="kleaf-notifications"
        aria-labelledby="kleaf-notifications-title"
        tabIndex={-1}
        data-state={open ? "open" : "closed"}
        onKeyDown={onKeyDown}
        className="kleaf-notifications kleaf-no-drag fixed bottom-[var(--panel-inset)] right-[var(--panel-inset)] top-[var(--titlebar-h)] z-shell flex w-[var(--notifications-w)] flex-col overflow-hidden rounded-xl border-hairline border-border bg-card outline-none"
      >
        <SectionHeader
          className="h-[var(--page-strip-h)] shrink-0 flex-nowrap border-b border-border px-[var(--radius-xl)]"
          title={<span id="kleaf-notifications-title">{t("Notifications")}</span>}
          actions={
            <div className="flex items-center">
              <Button
                variant="quiet"
                size="icon"
                aria-label={t("Mark all read")}
                disabled={!unread}
                onClick={() => markNotificationsRead().catch(failed)}
              >
                <ChecksIcon aria-hidden="true" />
              </Button>
              <Button
                variant="quiet"
                size="icon"
                aria-label={t("Clear all")}
                disabled={rows.length === 0}
                onClick={() => setConfirmClear(true)}
              >
                <TrashIcon aria-hidden="true" />
              </Button>
              <Button variant="quiet" size="icon" aria-label={t("Close")} onClick={onClose}>
                <XIcon aria-hidden="true" />
              </Button>
            </div>
          }
        />

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isError && data === undefined ? (
            <EmptyState
              icon={<WarningCircleIcon />}
              title={t("Couldn't load data")}
              action={
                <Button variant="outline" onClick={() => void refetch()}>
                  <ArrowClockwiseIcon />
                  {t("Try again")}
                </Button>
              }
            />
          ) : isPending && data === undefined ? (
            <div aria-busy="true" className="space-y-4 p-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-full" />
                </div>
              ))}
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              icon={<BellIcon />}
              title={t("No notifications")}
              description={t("Confirmations, errors, updates and what needs attention land here.")}
            />
          ) : (
            groups.map((day) => {
              const key = dayKey(day[0].createdAt, timeZone);
              const id = `kleaf-notifications-${key.replace(/\W/g, "")}`;
              const today = key === dateInTimeZone(timeZone);
              return (
                <section key={id} aria-labelledby={id} className="px-2 pb-2">
                  <h3 id={id} className="kleaf-group-label px-3 pb-1 pt-3">
                    {dayTitle(key, timeZone)}
                  </h3>
                  <ul>
                    {day.map((row) => {
                      const kind = KIND[row.kind] ?? KIND.info;
                      const Icon = kind.icon;
                      const body = row.attention ? formatAttentionDetail(row.attention, formatAmount) : row.body;
                      return (
                        <li
                          key={row.id}
                          data-notification
                          data-unread={row.readAt ? undefined : ""}
                          className="relative flex gap-2.5 rounded-lg py-2.5 pl-5 pr-2.5 transition-colors duration-fast ease-kleaf hover:bg-fill-hover"
                        >
                          {/* The icon and the unread dot, out in the row's padding, centred on the title's first line. */}
                          <span className="relative flex h-5 shrink-0 items-center">
                            {row.readAt ? null : (
                              <span aria-hidden="true" className="absolute -left-3 size-1.5 rounded-full bg-primary" />
                            )}
                            <Icon aria-hidden="true" className={cn("size-4", kind.className)} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start gap-2">
                              <p className={cn("min-w-0 flex-1 break-words text-control leading-5", row.readAt ? "font-medium" : "font-semibold")}>
                                {row.title}
                                {row.readAt ? null : <span className="sr-only">, {t("Unread")}</span>}
                              </p>
                              <time
                                dateTime={new Date(row.createdAt).toISOString()}
                                title={formatDate(row.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                                className="shrink-0 text-xs leading-5 tabular-nums text-muted-foreground"
                              >
                                {today ? formatTimeAgo(row.createdAt) : formatDate(row.createdAt, { timeStyle: "short" })}
                              </time>
                              {/* Centred on the title's first line (20px) however many it wraps to. */}
                              <Button
                                variant="quiet"
                                size="icon-sm"
                                className="-my-1 shrink-0 self-start"
                                aria-label={`${t("Dismiss")}: ${row.title}`}
                                tooltip={t("Dismiss")}
                                onClick={() => dismissNotification(row.id).catch(failed)}
                              >
                                <XIcon aria-hidden="true" />
                              </Button>
                            </div>
                            {body ? <p className="mt-0.5 break-words text-control text-muted-foreground">{body}</p> : null}
                            {row.actions.length > 0 ? (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {row.actions.map(resolveLink).map((action) => (
                                  <Button key={action.to + action.label} variant="outline" size="sm" onClick={() => runAction(row, action.to)}>
                                    {t(action.label)}
                                  </Button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })
          )}
        </div>

        <DeleteConfirmDialog
          open={confirmClear}
          title={t("Clear all notifications?")}
          description={t("The list empties. Records and History stay as they are.")}
          holdLabel={t("Hold to clear all")}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            setConfirmClear(false);
            clearNotifications().catch(failed);
          }}
        />
      </aside>
    );
  },
);
