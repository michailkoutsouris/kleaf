import { useState } from "react";

import { desktopOnly, type DesktopProps } from "@/components/desktop/desktop-only";
import { useUpdateState } from "@/components/desktop/UpdateReadyNotice";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { desktopErrorText } from "@/lib/desktop";
import { t } from "@/lib/i18n";

/**
 * Desktop app only: the automatic update check (ADR-0004), on by default.
 * Turning it off stops all update traffic at once.
 */
export const UpdateSettingsCard = desktopOnly(function UpdateSettingsCard({ api }: DesktopProps) {
  const { toast } = useToast();
  const [state, setState] = useUpdateState(api);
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
  if (state && state.channel !== "github") {
    return (
      <SettingsSection
        title={t("Updates")}
        description={
          state.channel === "store"
            ? t("This copy of kleaf came from the Microsoft Store, which installs its updates. kleaf itself asks no server for a newer version.")
            : t(
                "This copy of kleaf does not update itself: its Windows installer is unsigned, so nothing could prove where an update came from. To update, install a newer version over this one. kleaf itself asks no server for a newer version.",
              )
        }
      />
    );
  }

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
