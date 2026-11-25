import { useEffect, useState } from "react";

import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { desktopErrorText, type KorvinDesktop, type UpdateState } from "@/lib/desktop";
import { t } from "@/lib/i18n";

/**
 * Desktop app only: the automatic update check (ADR-0004), on by default.
 * Turning it off stops all update traffic at once.
 */
export function UpdateSettingsCard({ api }: { api: KorvinDesktop }) {
  const { toast } = useToast();
  const [state, setState] = useState<UpdateState>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void api.updates().then(setState);
    return api.onUpdateState(setState);
  }, [api]);

  const save = async (on: boolean) => {
    setSaving(true);
    try {
      const reply = await api.setUpdateCheck(on);
      if (reply.status === 200) setState((current) => current && { ...current, on });
      else toast({ title: t("Couldn't save changes"), description: desktopErrorText(reply.body), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsSection
      title={t("Updates")}
      description={t(
        "At launch and once a day, LM Korvin asks the project's GitHub Releases for a newer version. The request reveals the app version and your IP address to GitHub, and no business data.",
      )}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Check for updates automatically")}
          description={
            state?.supported === false
              ? t("This copy was installed from the MSI package. A newer MSI package updates it.")
              : t(
                  "A newer version downloads in the background and installs when you choose Restart to update, after a backup of the open business file.",
                )
          }
        >
          <Switch
            aria-label={t("Check for updates automatically")}
            checked={state?.on ?? false}
            disabled={!state?.supported || saving}
            onCheckedChange={(on) => void save(on)}
          />
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}
