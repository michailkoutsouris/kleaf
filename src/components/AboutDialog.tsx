import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { X } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { RELEASES_URL } from "@/lib/project-links";
import { APP_VERSION } from "@/lib/version";

/** The app version and where releases are published, as plain text: the app never checks for updates. */
export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell title={t("About LM Korvin")} contentClassName="max-w-md" allowDismiss>
        <dl className="space-y-4 text-sm">
          <div>
            <dt className="korvin-eyebrow">{t("Version")}</dt>
            <dd className="font-mono">{APP_VERSION}</dd>
          </div>
          <div>
            <dt className="korvin-eyebrow">{t("Releases")}</dt>
            <dd className="select-all break-all font-mono">{RELEASES_URL}</dd>
            <dd className="mt-1 text-muted-foreground">
              {t("LM Korvin never checks for updates. To update, download a newer release from this address.")}
            </dd>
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
