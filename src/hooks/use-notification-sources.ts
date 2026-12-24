// What feeds the notification history while the app is open. The shell (Layout) mounts these once,
// so they run on every page and in no view component.
import { useEffect } from "react";

import { agentActivityText } from "@/shared/activity-labels";
import { t } from "@/lib/i18n";
import { syncAttentionNotifications } from "@/lib/notifications-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import type { KleafDesktop } from "@/shared/desktop-contract";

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

/** Each change an agent makes, as a toast that the notification history keeps once, whichever window shows it. */
export function useAgentActivityToasts(bridge: KleafDesktop | undefined) {
  useEffect(
    () =>
      bridge?.onAgentActivity((activity) => {
        const { title, body } = agentActivityText(activity, t);
        // A document an agent made is a draft, which has no number to go by: History names it by its id.
        const drafts = activity.changes.flatMap(({ action, entityType, entityLabel }) => (action === "create" && entityType === "invoice" && entityLabel ? [entityLabel] : []));
        toast({
          title,
          description: body,
          variant: "info",
          actions: [...(drafts.length > 1 ? [toastLinks.invoiceDrafts()] : drafts.map(toastLinks.invoice)), toastLinks.history()],
          history: { source: "toast", dedupeKey: `agent:${activity.changes[0]?.id}` },
        });
      }),
    [bridge],
  );
}
