import { forwardRef } from "react";

import { Button } from "@/components/ui/button";
import { Bell } from "@/components/ui/phosphor-icons";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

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
        className="relative shrink-0 text-muted-foreground hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground"
        aria-label={label}
        aria-expanded={open}
        tooltip={t("Notifications")}
        onClick={onClick}
      >
        <Bell aria-hidden="true" className="size-4 shrink-0" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="absolute right-0 top-0.5 flex h-4 min-w-4 ring-2 ring-background items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] font-semibold leading-none tabular-nums text-primary-foreground"
          >
            {unread > 99 ? "99+" : countLabel}
          </span>
        ) : null}
      </Button>
    );
  },
);
