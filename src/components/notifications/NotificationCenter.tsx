import { forwardRef, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  RefreshCw,
  Trash2,
  X,
} from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { toast } from "@/hooks/use-toast";
import { formatAttentionDetail } from "@/lib/attention-detail";
import { formatDate, formatTimeAgo } from "@/lib/formats";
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

const KIND: Record<NotificationKind, { icon: typeof Info; className: string }> = {
  success: { icon: CheckCircle2, className: "text-success" },
  error: { icon: AlertCircle, className: "text-destructive" },
  warning: { icon: AlertTriangle, className: "text-[hsl(var(--warning-foreground))]" },
  info: { icon: Info, className: "text-muted-foreground" },
};

const dayKey = (ms: number) => new Date(ms).toDateString();

/** "Today", "Yesterday", else the date (with the year once it is another year's). */
function dayTitle(ms: number, now = Date.now()) {
  if (dayKey(ms) === dayKey(now)) return t("Today");
  if (dayKey(ms) === dayKey(now - 86_400_000)) return t("Yesterday");
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return formatDate(ms, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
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
      for (const row of rows) byDay.set(dayKey(row.createdAt), [...(byDay.get(dayKey(row.createdAt)) ?? []), row]);
      return [...byDay.values()];
    }, [rows]);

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
        id="korvin-notifications"
        aria-labelledby="korvin-notifications-title"
        tabIndex={-1}
        data-state={open ? "open" : "closed"}
        onKeyDown={onKeyDown}
        className="korvin-notifications korvin-no-drag fixed bottom-[var(--panel-inset)] right-[var(--panel-inset)] top-[var(--titlebar-h)] z-30 flex w-[var(--notifications-w)] flex-col overflow-hidden rounded-xl border border-border bg-card outline-none"
      >
        <SectionHeader
          className="h-[var(--page-strip-h)] shrink-0 flex-nowrap border-b border-border px-[var(--radius-xl)]"
          title={<span id="korvin-notifications-title">{t("Notifications")}</span>}
          actions={
            <div className="flex items-center">
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-foreground"
                aria-label={t("Mark all read")}
                disabled={!unread}
                onClick={() => markNotificationsRead().catch(failed)}
              >
                <CheckCheck aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-foreground"
                aria-label={t("Clear all")}
                disabled={rows.length === 0}
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon" className="text-muted-foreground hover:text-foreground" aria-label={t("Close")} onClick={onClose}>
                <X aria-hidden="true" />
              </Button>
            </div>
          }
        />

        <div className="min-h-0 flex-1 overflow-y-auto">
          {isError && data === undefined ? (
            <EmptyState
              icon={<AlertCircle />}
              title={t("Couldn't load data")}
              action={
                <Button variant="outline" onClick={() => void refetch()}>
                  <RefreshCw />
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
              icon={<Bell />}
              title={t("No notifications")}
              description={t("Confirmations, errors, updates and what needs attention land here.")}
            />
          ) : (
            groups.map((day) => {
              const id = `korvin-notifications-${dayKey(day[0].createdAt).replace(/\W/g, "")}`;
              const today = dayKey(day[0].createdAt) === dayKey(Date.now());
              return (
                <section key={id} aria-labelledby={id} className="px-2 pb-2">
                  <h3 id={id} className="korvin-eyebrow px-3 pb-1 pt-3">
                    {dayTitle(day[0].createdAt)}
                  </h3>
                  <ul>
                    {day.map((row) => {
                      const kind = KIND[row.kind] ?? KIND.info;
                      const Icon = kind.icon;
                      const body = row.attention ? formatAttentionDetail(row.attention, formatAmount, row.body ?? "") : row.body;
                      return (
                        <li
                          key={row.id}
                          data-notification
                          data-unread={row.readAt ? undefined : ""}
                          className="relative flex gap-2.5 rounded-lg py-2.5 pl-5 pr-2.5 transition-colors duration-fast hover:bg-secondary/60"
                        >
                          {row.readAt ? null : (
                            <span aria-hidden="true" className="absolute left-2 top-[1.0625rem] size-1.5 rounded-full bg-primary" />
                          )}
                          <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", kind.className)} />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start gap-2">
                              <p className={cn("min-w-0 flex-1 break-words text-[0.8125rem] leading-5", row.readAt ? "font-medium" : "font-semibold")}>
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
                              {/* Level with the title's first line however many it wraps to; a bare glyph: no fill, only the colour changes. */}
                              <Button
                                variant="transparent"
                                size="icon-sm"
                                className="h-5 w-5 lg:h-5 lg:w-5 shrink-0 self-start rounded-sm text-muted-foreground hover:text-foreground"
                                aria-label={`${t("Dismiss")}: ${row.title}`}
                                tooltip={t("Dismiss")}
                                onClick={() => dismissNotification(row.id).catch(failed)}
                              >
                                <X aria-hidden="true" className="size-3.5" />
                              </Button>
                            </div>
                            {body ? <p className="mt-0.5 break-words text-[0.8125rem] text-muted-foreground">{body}</p> : null}
                            {row.actions.length > 0 ? (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {row.actions.map((action) => (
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
