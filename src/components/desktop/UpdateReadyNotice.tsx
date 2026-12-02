import { useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/hooks/use-toast";
import { desktopErrorText, type KorvinDesktop, type UpdateState } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { toastLinks } from "@/lib/toast-actions";

export const readyText = (version: string) => t("LM Korvin {{version}} is ready to install.").replace("{{version}}", version);

/**
 * Restart to update: the main process backs up and locks the open business
 * file, then installs and restarts. A refusal says why the update must wait.
 */
export function useRestartToUpdate(api: KorvinDesktop) {
  const { toast } = useToast();
  return useCallback(async () => {
    const reply = await api.restartToUpdate();
    if (reply.status !== 200) {
      toast({ title: t("The update must wait"), description: desktopErrorText(reply.body), variant: "destructive" });
    }
  }, [api, toast]);
}

/** The update state, as the main process last announced it. */
export function useUpdateState(api: KorvinDesktop) {
  const [state, setState] = useState<UpdateState>();
  useEffect(() => {
    void api.updates().then(setState);
    return api.onUpdateState(setState);
  }, [api]);
  return [state, setState] as const;
}

/** Announces a downloaded update once, with Restart to update (desktop app, unlocked). */
export function UpdateReadyNotice({ api }: { api: KorvinDesktop }) {
  const { toast } = useToast();
  const restart = useRestartToUpdate(api);
  const [state] = useUpdateState(api);
  const announced = useRef<string | null>(null);
  const ready = state?.ready;

  useEffect(() => {
    if (!ready || ready === announced.current) return;
    announced.current = ready;
    toast({
      id: "korvin-update-ready",
      title: t("An update is ready"),
      description: readyText(ready),
      actions: [
        { label: "Restart to update", onClick: () => void restart() },
        toastLinks.settings(),
      ],
      // One row per version in the notification history, with the way to Settings (Restart is this toast's only).
      history: { source: "update", dedupeKey: `update:${ready}` },
    });
  }, [ready, restart, toast]);

  return null;
}
