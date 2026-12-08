import { forwardRef } from "react";

import { Button } from "@/components/ui/button";
import { Count } from "@/components/ui/count";
import { BellIcon } from "@/components/ui/phosphor-icons";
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
        variant="quiet"
        // With a count the button widens to hold it beside the bell, so the count never covers the glyph.
        size={unread > 0 ? "default" : "icon"}
        data-notification-bell
        className="shrink-0"
        aria-label={label}
        aria-expanded={open}
        data-state={open ? "open" : "closed"}
        aria-controls="kleaf-notifications"
        tooltip={t("Notifications")}
        onClick={onClick}
      >
        <BellIcon aria-hidden="true" />
        {unread > 0 ? (
          <Count unread aria-hidden="true">
            {unread > 99 ? "99+" : countLabel}
          </Count>
        ) : null}
      </Button>
    );
  },
);
