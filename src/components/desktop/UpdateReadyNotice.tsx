import { useEffect, useRef } from "react";

import { desktopOnly, type DesktopProps } from "@/components/desktop/desktop-only";
import { toast } from "@/lib/toast";
import { t } from "@/lib/i18n";
import { toastLinks } from "@/lib/toast-actions";
import { readyText, useRestartToUpdate, useUpdateState } from "@/hooks/use-update-state";

/** Announces a downloaded update once, with Restart to update (desktop app, unlocked). */
export const UpdateReadyNotice = desktopOnly(function UpdateReadyNotice({ api }: DesktopProps) {
  const restart = useRestartToUpdate(api);
  const { state } = useUpdateState(api);
  const announced = useRef<string | null>(null);
  const ready = state?.ready;

  useEffect(() => {
    if (!ready || ready === announced.current) return;
    announced.current = ready;
    toast({
      id: "kleaf-update-ready",
      title: t("An update is ready"),
      description: readyText(ready),
      actions: [
        { label: "Restart to update", onClick: () => void restart() },
        toastLinks.about(),
      ],
      // One row per version in the notification history, with the way to About (Restart is this toast's only).
      history: { source: "update", dedupeKey: `update:${ready}` },
    });
  }, [ready, restart]);

  return null;
});
