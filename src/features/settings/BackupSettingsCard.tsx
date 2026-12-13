import { useCallback, useEffect, useState } from "react";
import { desktopOnly } from "@/components/desktop/desktop-only";
import { Button } from "@/components/ui/button";
import { FolderOpenIcon, ArrowCounterClockwiseIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { TONE_TEXT } from "@/components/ui/tone";
import { cn } from "@/lib/utils";
import { toast } from "@/lib/toast";
import { retryAction } from "@/lib/toast-actions";
import { RECORD_DATE_TIME, formatDate } from "@/lib/formats";
import { showRestoreScreen } from "@/lib/desktop";
import { errorText, errorToast } from "@/lib/errors";
import type { BackupRecord, BackupStatus, KleafDesktop } from "@/shared/desktop-contract";
import { t } from "@/lib/i18n";
import { AUTOMATIC_BACKUPS_KEPT } from "@/shared/business-file";

function lastBackupText(last: BackupRecord | null) {
  if (!last) return t("No backup yet");
  const when = formatDate(last.at, RECORD_DATE_TIME);
  const kind = last.automatic ? t("Automatic") : t("On demand");
  return last.ok
    ? t("Succeeded · {{when}} ({{kind}})", { when, kind })
    : t("Failed · {{when}} ({{kind}}): {{reason}}", { when, kind, reason: t(last.message ?? "") });
}

function BackupSettings({ api }: { api: KleafDesktop }) {
  const [status, setStatus] = useState<BackupStatus | null>(null);
  const [busy, setBusy] = useState<"backup" | "folder" | null>(null);

  const refresh = useCallback(async () => setStatus(await api.backupStatus()), [api]);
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
          description: errorText(reply.body),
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
      if (reply && reply.status !== 200) errorToast(t("Couldn't change the backup folder"), reply.body);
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
        "Each backup is one encrypted file that restores on any computer with your passphrase or recovery key. Each day you close kleaf, it writes one to the backup folder and keeps the last {{count}}.", { count: AUTOMATIC_BACKUPS_KEPT })}
      actions={
        <Button
          variant="ghost"

          onClick={() => void backUpNow()}
          disabled={busy === "folder" || !status?.folder}
          loading={busy === "backup"}
        >
          <FloppyDiskIcon />
          {t("Back up now")}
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
            <FolderOpenIcon />
            {status?.folder ? t("Change folder") : t("Choose folder")}
          </Button>
        </SettingsRow>
        <SettingsRow
          title={t("Last backup")}
          description={
            <span className={last && !last.ok ? cn("font-medium", TONE_TEXT.danger) : undefined}>{lastBackupText(last)}</span>
          }
        />
        <SettingsRow
          title={t("Restore a backup")}
          description={t(
            "Restoring makes a new business file from a backup, at a place you choose. A business file you already have is never changed.",
          )}
        >
          <Button variant="outline" onClick={showRestoreScreen}>
            <ArrowCounterClockwiseIcon />
            {t("Restore a backup")}
          </Button>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}

/** Settings → Backups, in the desktop app only: the web build has no business file. */
export const BackupSettingsCard = desktopOnly(BackupSettings);
