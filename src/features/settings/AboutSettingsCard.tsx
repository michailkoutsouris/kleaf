import BrandLogo from "@/components/BrandLogo";
import { desktopOnly, type DesktopProps } from "@/components/desktop/desktop-only";
import { readyText, useRestartToUpdate, useUpdateState } from "@/hooks/use-update-state";
import { Button } from "@/components/ui/button";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { BugIcon, ArrowClockwiseIcon } from "@/components/ui/phosphor-icons";
import type { KleafDesktop, UpdateState } from "@/shared/desktop-contract";
import { RECORD_DATE_TIME, formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { newIssueUrl, RELEASES_URL } from "@/shared/project-links";
import { APP_VERSION } from "@/lib/version";
import { Figure, Code } from "@/components/ui/figure";

function lastCheckText(lastCheck: UpdateState["lastCheck"]) {
  if (!lastCheck) return t("Never");
  const when = formatDate(lastCheck.at, RECORD_DATE_TIME);
  return lastCheck.ok ? when : t("Failed · {{when}}", { when });
}

/** The app version, the desktop app's update check, and where releases are published. */
export function AboutSettingsCard({ api }: { api?: KleafDesktop }) {
  return (
    <SettingsSection title={t("About kleaf")} aria-label={t("About kleaf")}
      description={t("Find app and update information, or report a problem.")} actions={
      <Button variant="ghost" type="button"
        onClick={() => window.open(newIssueUrl(APP_VERSION), "_blank", "noopener,noreferrer")}>
        <BugIcon />
        {t("Report an issue")}
      </Button>
    }>
      <SettingsPanel>
        <div className="border-b border-border px-5 py-6">
          <BrandLogo className="h-10" />
        </div>
        <SettingsRow
          title={t("Version")}
          description={t("The version of kleaf installed on this computer.")}
        >
          <Figure className="text-sm">{APP_VERSION}</Figure>
        </SettingsRow>
        <AboutUpdates api={api} />
        <SettingsRow
          title={t("Releases")}
          description={t("Where to find release notes and download published versions.")}
          wideControl
        >
          <Code className="block select-all break-all text-right text-xs">{RELEASES_URL}</Code>
        </SettingsRow>
      </SettingsPanel>
    </SettingsSection>
  );
}

const AboutUpdates = desktopOnly(function AboutUpdates({ api }: DesktopProps) {
  const { state, note } = useUpdateState(api);
  const restart = useRestartToUpdate(api);

  if (note) return null; // no check to report: the Store or the person updates this copy
  return (
    <>
      <SettingsRow
        title={t("Last update check")}
        description={t("When the app last checked for a new version.")}
      >
        <span className="text-sm">{state ? lastCheckText(state.lastCheck) : null}</span>
      </SettingsRow>
      {state?.ready ? (
        <SettingsRow
          title={readyText(state.ready)}
          description={t("Restart the app to install the downloaded update.")}
        >
          <Button type="button" onClick={() => void restart()}>
            <ArrowClockwiseIcon />
            {t("Restart to update")}
          </Button>
        </SettingsRow>
      ) : null}
    </>
  );
});
