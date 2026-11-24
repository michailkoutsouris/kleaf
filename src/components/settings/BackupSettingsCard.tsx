import { useCallback, useEffect, useState } from "react";

import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { Button } from "@/components/ui/button";
import { FolderOpen, Loader2, RotateCcw, Save } from "@/components/ui/phosphor-icons";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { useToast } from "@/hooks/use-toast";
import {
  desktop,
  showRestoreScreen,
  type BackupRecord,
  type BackupStatus,
  type DesktopError,
  type KorvinDesktop,
} from "@/lib/desktop";
import { getLanguage, t } from "@/lib/i18n";

function lastBackupText(last: BackupRecord | null) {
  if (!last) return t("No backup yet");
  const when = new Date(last.at).toLocaleString(getLanguage() === "el" ? "el-GR" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const kind = last.automatic ? t("automatic") : t("on demand");
  return last.ok
    ? `${t("Succeeded")} · ${when} (${kind})`
    : `${t("Failed")} · ${when} (${kind}): ${t(last.message ?? "")}`;
}

function BackupSettings({ api }: { api: KorvinDesktop }) {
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
          description: t((reply.body as DesktopError).message ?? ""),
          variant: "destructive",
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
          description: t((reply.body as DesktopError).message ?? ""),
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
        "Each backup is one encrypted file that restores on any computer with your passphrase or recovery key. Each day you close LM Korvin, it writes one to the backup folder and keeps the last 14.",
      )}
      actions={
        <Button
          size="settings-action"
          onClick={() => void backUpNow()}
          disabled={busy !== null || !status?.folder}
        >
          <SettingsButtonContent
            icon={busy === "backup" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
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
          <Button variant="outline" onClick={() => void chooseFolder()} disabled={busy !== null}>
            <FolderOpen className="h-4 w-4" />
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
            <RotateCcw className="h-4 w-4" />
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
