import PageTransition from "@/components/PageTransition";
import UserSettingsCard from "@/components/UserSettingsCard";
import KeyboardShortcutsCard from "@/components/settings/KeyboardShortcutsCard";
import MFASettingsCard from "@/components/MFASettingsCard";
import PasskeySettingsCard from "@/components/PasskeySettingsCard";
import LinkedAccountsCard from "@/components/LinkedAccountsCard";
import SessionManagerCard from "@/components/SessionManagerCard";
import { SettingsAboutSection } from "@/components/settings/SettingsSections";
import { SettingsStack } from "@/components/ui/settings-panel";
import { t } from "@/lib/i18n";
import { PageHeader } from "@/components/ui/glass";

const AccountSettings = () => {
  return (
    <PageTransition>
      <div className="korvin-page">
        <PageHeader
          kicker={t("Manage your account and security settings")}
          title={t("Account Settings")}
          description={t(
            "Profile controls and multi-factor authentication are grouped into one security workspace.",
          )}
        />
        {/* One stack of SECTIONS — not a pile of Cards. Each child renders a
            SettingsSection (header over a hairline-separated panel of rows),
            matching the public-booking settings tab. */}
        <SettingsStack>
          <UserSettingsCard />
          <KeyboardShortcutsCard />
          <MFASettingsCard />
          <PasskeySettingsCard />
          <LinkedAccountsCard />
          <SessionManagerCard />
          <SettingsAboutSection />
        </SettingsStack>
      </div>
    </PageTransition>
  );
};

export default AccountSettings;
