import { useCallback, useEffect } from "react";

import { useToast } from "@/hooks/use-toast";
import { desktopErrorText, type KorvinDesktop, type UpdateState } from "@/lib/desktop";
import { t } from "@/lib/i18n";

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

/** Announces a downloaded update once, with Restart to update (desktop app, unlocked). */
export function UpdateReadyNotice({ api }: { api: KorvinDesktop }) {
  const { toast } = useToast();
  const restart = useRestartToUpdate(api);

  useEffect(() => {
    let announced: string | null = null;
    const announce = (state: UpdateState) => {
      if (!state.ready || state.ready === announced) return;
      announced = state.ready;
      toast({
        id: "korvin-update-ready",
        title: t("An update is ready"),
        description: readyText(state.ready),
        action: { label: t("Restart to update"), onClick: () => void restart() },
      });
    };
    const unsubscribe = api.onUpdateState(announce);
    void api.updates().then(announce);
    return unsubscribe;
  }, [api, restart, toast]);

  return null;
}
