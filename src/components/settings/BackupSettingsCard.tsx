import { useCallback, useEffect, useState } from "react";

import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Button } from "@/components/ui/button";
import { FolderOpenIcon, ArrowCounterClockwiseIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { useToast } from "@/hooks/use-toast";
import { retryAction } from "@/lib/toast-actions";
import { formatDate } from "@/lib/formats";
import {
  desktop,
  desktopErrorText,
  showRestoreScreen,
  type BackupRecord,
  type BackupStatus,
  type KleafDesktop,
} from "@/lib/desktop";
import { t } from "@/lib/i18n";

function lastBackupText(last: BackupRecord | null) {
  if (!last) return t("No backup yet");
  const when = formatDate(last.at, { dateStyle: "medium", timeStyle: "short" });
  const kind = last.automatic ? t("automatic") : t("on demand");
  return last.ok
    ? `${t("Succeeded")} · ${when} (${kind})`
    : `${t("Failed")} · ${when} (${kind}): ${t(last.message ?? "")}`;
}

function BackupSettings({ api }: { api: KleafDesktop }) {
  const { toast } = useToast();
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState<"backup" | "folder" | null>(null);

  const refresh = useCallback(async () => setStatus((await api.backupStatus()).body), [api]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const backUpNow = async () => {
    setBusy("backup");
    try {
      const reply = await api.backUp();
      if (reply.status === 200) toast({ title: t("Backup written") });
      else {
        toast({
          title: t("The backup failed"),
          description: desktopErrorText(reply.body),
          variant: "destructive",
          actions: [retryAction(() => void backUpNow())],
        });
      }
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const chooseFolder = async () => {
    setBusy("folder");
    try {
      const reply = await api.chooseBackupFolder();
      if (reply && reply.status !== 200) {
        toast({
          title: t("Couldn't change the backup folder"),
          description: desktopErrorText(reply.body),
          variant: "destructive",
        });
      }
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const last = status?.last ?? null;
  return (
    <SettingsSection
      aria-label={t("Backups")}
      title={t("Backups")}
      description={t(
        "Each backup is one encrypted file that restores on any computer with your passphrase or recovery key. Each day you close kleaf, it writes one to the backup folder and keeps the last 14.",
      )}
      actions={
        <Button
          variant="ghost"

          onClick={() => void backUpNow()}
          disabled={busy === "folder" || !status?.folder}
          loading={busy === "backup"}
        >
          <SettingsButtonContent
            icon={<FloppyDiskIcon className="h-4 w-4" />}
            label={t("Back up now")}
            showLabelOnMobile
          />
        </Button>
      }
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Backup folder")}
          description={
            status?.folder ? (
              <span className="break-all">{status.folder}</span>
            ) : (
              t("No backup folder chosen. Automatic backups are off.")
            )
          }
        >
          <Button variant="outline" onClick={() => void chooseFolder()} disabled={busy === "backup"} loading={busy === "folder"}>
            <FolderOpenIcon className="h-4 w-4" />
            {status?.folder ? t("Change folder") : t("Choose folder")}
          </Button>
        </SettingsRow>
        <SettingsRow
          title={t("Last backup")}
          description={
            <span className={last && !last.ok ? "font-medium text-destructive" : undefined}>{lastBackupText(last)}</span>
          }
        />
        <SettingsRow
          title={t("Restore a backup")}
          description={t(
            "Restoring makes a new business file from a backup, at a place you choose. A business file you already have is never changed.",
          )}
        >
          <Button variant="outline" onClick={showRestoreScreen}>
            <ArrowCounterClockwiseIcon className="h-4 w-4" />
            {t("Restore a backup")}
          </Button>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}

/** Settings → Backups, in the desktop app only: the web build has no business file. */
export function BackupSettingsCard() {
  return desktop ? <BackupSettings api={desktop} /> : null;
}
