import { forwardRef } from "react";

import { Button } from "@/components/ui/button";
import { Bell } from "@/components/ui/phosphor-icons";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { cn } from "@/lib/utils";

/**
 * The top bar's bell: it opens the notification center and shows how many
 * notifications are unread. The count is in the button's name, so it is
 * announced without the badge being read out on its own.
 */
export const NotificationBell = forwardRef<HTMLButtonElement, { open: boolean; onClick: () => void }>(
  function NotificationBell({ open, onClick }, ref) {
    const { data } = useRpcQuery<{ count: number }>(api.notifications.unreadCount, {});
    const unread = data?.count ?? 0;
    const countLabel = formatNumber(unread);
    const label = unread > 0 ? `${t("Notifications")}, ${t("{{count}} unread").replace("{{count}}", countLabel)}` : t("Notifications");

    return (
      <Button
        ref={ref}
        variant="ghost"
        size="icon"
        data-notification-bell
        // With a count the button widens to hold it beside the bell, so the badge never covers the glyph.
        className={cn(
          "shrink-0 text-muted-foreground hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground",
          unread > 0 && "w-auto gap-1.5 px-2",
        )}
        aria-label={label}
        aria-expanded={open}
        aria-controls="korvin-notifications"
        tooltip={t("Notifications")}
        onClick={onClick}
      >
        <Bell aria-hidden="true" className="size-4 shrink-0" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] font-semibold leading-none tabular-nums text-primary-foreground"
          >
            {unread > 99 ? "99+" : countLabel}
          </span>
        ) : null}
      </Button>
    );
  },
);
