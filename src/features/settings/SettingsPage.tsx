import { ModuleTabs, moduleTabPanel } from "@/components/ModuleTabs";

import { AboutSettingsCard } from "./AboutSettingsCard";
import { ServicePageShell } from "@/components/ServicePageShell";
import { BusinessFileKeys, BusinessFileSecurity } from "@/components/desktop/BusinessFileSecurity";
import { AgentAccessSettingsCard } from "./AgentAccessSettingsCard";
import { BackupSettingsCard } from "./BackupSettingsCard";
import { BusinessProfileSettingsCard } from "./BusinessProfileSettingsCard";
import { FinancialSettingsCard } from "./FinancialSettingsCard";
import { BusinessTimeZoneSettingsCard } from "./BusinessTimeZoneSettingsCard";
import { DocumentFormatSettingsCard } from "./DocumentFormatSettingsCard";
import { DocumentNoticeSettingsCard } from "./DocumentNoticeSettingsCard";
import { DocumentSeriesSettingsCard } from "./DocumentSeriesSettingsCard";
import { FormatsSettingsCard } from "./FormatsSettingsCard";
import { IdlePeriodSettingsCard } from "./IdlePeriodSettingsCard";
import { UpdateSettingsCard } from "./UpdateSettingsCard";
import { PaymentSettingsCard } from "./PaymentSettingsCard";
import { ProcurementSettingsCard } from "./ProcurementSettingsCard";
import { TaxSettingsCard } from "./TaxSettingsCard";
import { t } from "@/lib/i18n";

const TabsContent = moduleTabPanel("settings");

const SettingsPage = () => (
    <ServicePageShell module="settings" className="kleaf-settings-page">
      {/* The open section is in the address (?tab=), so a link can land on it. */}
      <ModuleTabs module="settings" orientation="vertical" className="kleaf-settings-layout" label={t("Settings sections")}>
        <TabsContent value="business" keepMounted>
          <BusinessProfileSettingsCard />

          <FinancialSettingsCard />

          <BusinessTimeZoneSettingsCard />

          <DocumentFormatSettingsCard />
        </TabsContent>

        <TabsContent value="documents" keepMounted>
          <TaxSettingsCard />

          <DocumentSeriesSettingsCard />

          <DocumentNoticeSettingsCard />

          <PaymentSettingsCard />

          <ProcurementSettingsCard />
        </TabsContent>


        <TabsContent value="computer" keepMounted>
          <FormatsSettingsCard />

          <UpdateSettingsCard />
        </TabsContent>

        <TabsContent value="security" keepMounted>
          <BusinessFileSecurity />

          <IdlePeriodSettingsCard />

          <BackupSettingsCard />

          {/* The dangerous settings, last on the page. */}
          <BusinessFileKeys />
        </TabsContent>
        <TabsContent value="agents" keepMounted>
          <AgentAccessSettingsCard />
        </TabsContent>
        <TabsContent value="about">
          <AboutSettingsCard />
        </TabsContent>
      </ModuleTabs>
    </ServicePageShell>
);

export default SettingsPage;
