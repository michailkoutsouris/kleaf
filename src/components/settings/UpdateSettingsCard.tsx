import { useState } from "react";

import { desktopOnly, type DesktopProps } from "@/components/desktop/desktop-only";
import { useUpdateState } from "@/hooks/use-update-state";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/lib/toast";
import { desktopErrorText } from "@/lib/desktop";
import { t } from "@/lib/i18n";

/**
 * Desktop app only: the automatic update check (ADR-0004), on by default.
 * Turning it off stops all update traffic at once.
 */
export const UpdateSettingsCard = desktopOnly(function UpdateSettingsCard({ api }: DesktopProps) {
  const { state, setState, note } = useUpdateState(api);
  const [saving, setSaving] = useState(false);

  const save = async (on: boolean) => {
    setSaving(true);
    try {
      const reply = await api.setUpdateCheck(on);
      if (reply.status === 200) {
        setState((current) => current && { ...current, on });
        toast({ title: on ? t("Automatic update checks turned on") : t("Automatic update checks turned off") });
      } else toast({ title: t("Couldn't save changes"), description: desktopErrorText(reply.body), variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // A copy that does not update itself has no check to turn on or off.
  if (note) return <SettingsSection title={t("Updates")} description={note} />;

  return (
    <SettingsSection
      title={t("Updates")}
      description={t(
        "At launch and once a day, kleaf asks the project's GitHub Releases for a newer version. The request reveals the app version and your IP address to GitHub, and no business data.",
      )}
    >
      <SettingsPanel>
        <SettingsRow
          title={t("Check for updates automatically")}
          description={t(
            "A newer version downloads in the background and installs when you choose Restart to update, after a backup of the open business file.",
          )}
        >
          <Switch
            aria-label={t("Check for updates automatically")}
            checked={state?.on ?? false}
            disabled={!state || saving}
            onCheckedChange={(on) => void save(on)}
          />
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
});
