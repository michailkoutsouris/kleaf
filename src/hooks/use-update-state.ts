// The desktop app's update state (desktop/updates.ts), as the main process last
// announced it, with what follows from it: whether this copy updates itself,
// and else the note that says who does. The About card, Settings → Updates and
// the update-ready toast all read it here.
import { useCallback, useEffect, useState } from "react";

import { desktopErrorText } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import type { KleafDesktop, UpdateState } from "@/shared/desktop-contract";

export const readyText = (version: string) => t("kleaf {{version}} is ready to install.").replace("{{version}}", version);

/** Who installs this copy's updates when it is not the app itself; null when it is (or while unknown). */
export function channelNote(state: UpdateState | undefined) {
  if (state?.channel === "store") {
    return t("This copy of kleaf came from the Microsoft Store, which installs its updates. kleaf itself asks no server for a newer version.");
  }
  if (state?.channel === "manual") {
    return t(
      "This copy of kleaf does not update itself: its Windows installer is unsigned, so nothing could prove where an update came from. To update, install a newer version over this one. kleaf itself asks no server for a newer version.",
    );
  }
  return null;
}

export function useUpdateState(api: KleafDesktop) {
  const [state, setState] = useState<UpdateState>();
  useEffect(() => {
    void api.updates().then(setState);
    return api.onUpdateState(setState);
  }, [api]);
  return { state, setState, note: channelNote(state) };
}

/**
 * Restart to update: the main process backs up and locks the open business
 * file, then installs and restarts. A refusal says why the update must wait.
 */
export function useRestartToUpdate(api: KleafDesktop) {
  return useCallback(async () => {
    const reply = await api.restartToUpdate();
    if (reply.status !== 200) {
      toast({ title: t("The update must wait"), description: desktopErrorText(reply.body), variant: "destructive" });
    }
  }, [api]);
}
