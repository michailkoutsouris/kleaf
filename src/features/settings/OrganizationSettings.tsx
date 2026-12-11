import { MODULES, useModuleTab } from "@/lib/modules";

import { AboutSettingsCard } from "./AboutSettingsCard";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { BusinessFileKeys, BusinessFileSecurity } from "@/components/desktop/BusinessFileSecurity";
import { AgentAccessSettingsCard } from "./AgentAccessSettingsCard";
import { BackupSettingsCard } from "./BackupSettingsCard";
import { BusinessProfileSettingsCard } from "./BusinessProfileSettingsCard";
import { FinancialSettingsCard } from "./FinancialSettingsCard";
import { BusinessTimeZoneSettingsCard } from "./BusinessTimeZoneSettingsCard";
import { DocumentNoticeSettingsCard } from "./DocumentNoticeSettingsCard";
import { DocumentSeriesSettingsCard } from "./DocumentSeriesSettingsCard";
import { FormatsSettingsCard } from "./FormatsSettingsCard";
import { IdlePeriodSettingsCard } from "./IdlePeriodSettingsCard";
import { UpdateSettingsCard } from "./UpdateSettingsCard";
import { PaymentSettingsCard } from "./PaymentSettingsCard";
import { ProcurementSettingsCard } from "./ProcurementSettingsCard";
import { TaxSettingsCard } from "./TaxSettingsCard";
import { desktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const OrganizationSettings = () => {
  // The open section is in the address (?tab=), so a link can land on it.
  const [tab, setTab] = useModuleTab("settings");

  // Agents need the desktop app's local connector: the web dev build has no such section.
  const groups = MODULES.settings.tabs.filter(({ id }) => desktop || id !== "agents");
  const selectedTab = groups.some(({ id }) => id === tab) ? tab : groups[0].id;

  return (
    <ServicePageShell title={t("Settings")} className="kleaf-settings-page">
      <Tabs orientation="vertical" className="kleaf-settings-layout" value={selectedTab}
        onValueChange={setTab}
      >
        <TabsList macroKeys aria-label={t("Settings sections")}>
          {groups.map(({ id, label }) => (
            <TabsTrigger key={id} value={id} title={t(label)}>
              {t(label)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="business" keepMounted>
          {/* ── Business profile ───────────────────────────────────── */}
          <BusinessProfileSettingsCard />

          {/* ── Business country, currency and base register amount ── */}
          <FinancialSettingsCard />

          {/* ── Business time zone (the business file's) ─ */}
          <BusinessTimeZoneSettingsCard />
        </TabsContent>

        <TabsContent value="documents" keepMounted>
          {/* ── Tax codes and tax groups (seeded from the country preset) ── */}
          <TaxSettingsCard />

          {/* ── Document series: each kind's prefix and yearly restart ── */}
          <DocumentSeriesSettingsCard />

          {/* ── The validity notice documents carry (Other's can be turned off) ── */}
          <DocumentNoticeSettingsCard />

          {/* ── Payments (IRIS/SEPA document QR) ─────── */}
          <PaymentSettingsCard />

          {/* ── Procurement approvals ───────────────── */}
          <ProcurementSettingsCard />
        </TabsContent>


        <TabsContent value="computer" keepMounted>
          {/* ── Formats (this computer) ───────────────── */}
          <FormatsSettingsCard />

          {/* ── Updates (desktop app only) ─────────────── */}
          <UpdateSettingsCard />
        </TabsContent>

        <TabsContent value="security" keepMounted>
          {/* ── Passphrase and keyring (desktop app) ─ */}
          <BusinessFileSecurity />

          {/* ── Lock (desktop app only) ───────────────── */}
          <IdlePeriodSettingsCard />

          {/* ── Backups (desktop app only) ────────────────────────── */}
          <BackupSettingsCard />

          {/* ── Recovery key and database key: the dangerous settings, last on the page ── */}
          <BusinessFileKeys />
        </TabsContent>
        {/* ── Agents: the local connector and each agent's grant (desktop app only) ── */}
        {desktop ? (
          <TabsContent value="agents" keepMounted>
            <AgentAccessSettingsCard />
          </TabsContent>
        ) : null}
        <TabsContent value="about">
          <AboutSettingsCard />
        </TabsContent>
      </Tabs>
    </ServicePageShell>
  );
};

export default OrganizationSettings;
