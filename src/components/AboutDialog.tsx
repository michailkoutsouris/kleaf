import { useEffect, useState } from "react";

import { readyText, useRestartToUpdate } from "@/components/desktop/UpdateReadyNotice";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { RefreshCw, X } from "@/components/ui/phosphor-icons";
import { desktop, type KorvinDesktop, type UpdateState } from "@/lib/desktop";
import { getLanguage, t } from "@/lib/i18n";
import { RELEASES_URL } from "@/lib/project-links";
import { APP_VERSION } from "@/lib/version";

function lastCheckText(lastCheck: UpdateState["lastCheck"]) {
  if (!lastCheck) return t("Never");
  const when = new Date(lastCheck.at).toLocaleString(getLanguage() === "el" ? "el-GR" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return lastCheck.ok ? when : `${t("Failed")} · ${when}`;
}

/** The desktop app's update check: the last check, and Restart to update once an update is downloaded. */
function UpdateStatus({ api }: { api: KorvinDesktop }) {
  const [state, setState] = useState<UpdateState>();
  const restart = useRestartToUpdate(api);

  useEffect(() => {
    void api.updates().then(setState);
    return api.onUpdateState(setState);
  }, [api]);

  return (
    <div>
      <dt className="korvin-eyebrow">{t("Last update check")}</dt>
      <dd>{state ? lastCheckText(state.lastCheck) : null}</dd>
      {state?.ready ? (
        <dd className="mt-2 flex flex-wrap items-center gap-3">
          <span>{readyText(state.ready)}</span>
          <Button type="button" size="sm" onClick={() => void restart()}>
            <RefreshCw />
            {t("Restart to update")}
          </Button>
        </dd>
      ) : null}
    </div>
  );
}

/** The app version, the desktop app's update check, and where releases are published. */
export function AboutDialog({ open, onClose, api = desktop }: { open: boolean; onClose: () => void; api?: KorvinDesktop }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell title={t("About LM Korvin")} contentClassName="max-w-md" allowDismiss>
        <dl className="space-y-4 text-sm">
          <div>
            <dt className="korvin-eyebrow">{t("Version")}</dt>
            <dd className="font-mono">{APP_VERSION}</dd>
          </div>
          {api ? <UpdateStatus api={api} /> : null}
          <div>
            <dt className="korvin-eyebrow">{t("Releases")}</dt>
            <dd className="select-all break-all font-mono">{RELEASES_URL}</dd>
          </div>
        </dl>
        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            <X />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
