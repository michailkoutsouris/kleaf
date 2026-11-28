import { readyText, useRestartToUpdate, useUpdateState } from "@/components/desktop/UpdateReadyNotice";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { FactList, type Fact } from "@/components/ui/page-header";
import { RefreshCw, X } from "@/components/ui/phosphor-icons";
import { desktop, type KorvinDesktop, type UpdateState } from "@/lib/desktop";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { RELEASES_URL } from "@/lib/project-links";
import { APP_VERSION } from "@/lib/version";

function lastCheckText(lastCheck: UpdateState["lastCheck"]) {
  if (!lastCheck) return t("Never");
  const when = formatDate(lastCheck.at, { dateStyle: "medium", timeStyle: "short" });
  return lastCheck.ok ? when : `${t("Failed")} · ${when}`;
}

/** The app version, the desktop app's update check, and where releases are published. */
export function AboutDialog({ open, onClose, api = desktop }: { open: boolean; onClose: () => void; api?: KorvinDesktop }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell title={t("About LM Korvin")} contentClassName="max-w-md" allowDismiss>
        {api ? <AboutFacts api={api} /> : <FactList items={baseFacts()} />}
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

const baseFacts = (): Fact[] => [
  { label: t("Version"), value: <span className="font-mono">{APP_VERSION}</span> },
  { label: t("Releases"), value: <span className="select-all break-all font-mono text-xs">{RELEASES_URL}</span> },
];

/** The facts with the desktop app's update check: the last check, and Restart to update once an update is downloaded. */
function AboutFacts({ api }: { api: KorvinDesktop }) {
  const [state] = useUpdateState(api);
  const restart = useRestartToUpdate(api);
  const [version, releases] = baseFacts();

  return (
    <>
      <FactList
        items={[version, { label: t("Last update check"), value: state ? lastCheckText(state.lastCheck) : null }, releases]}
      />
      {state?.ready ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-[0.8125rem]">
          <span>{readyText(state.ready)}</span>
          <Button type="button" size="sm" onClick={() => void restart()}>
            <RefreshCw />
            {t("Restart to update")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
