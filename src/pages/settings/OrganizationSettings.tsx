import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { AboutSettingsCard } from "@/components/AboutSettingsCard";
import { FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/services/ServicePageShell";
import { BusinessFileKeys, BusinessFileSecurity } from "@/components/desktop/BusinessFileSecurity";
import { AgentAccessSettingsCard } from "@/components/settings/AgentAccessSettingsCard";
import { BackupSettingsCard } from "@/components/settings/BackupSettingsCard";
import { SettingsCashRegisterSection } from "@/components/settings/SettingsSections";
import { BusinessTimeZoneSettingsCard } from "@/components/settings/BusinessTimeZoneSettingsCard";
import { DocumentNoticeSettingsCard } from "@/components/settings/DocumentNoticeSettingsCard";
import { DocumentSeriesSettingsCard } from "@/components/settings/DocumentSeriesSettingsCard";
import { FormatsSettingsCard } from "@/components/settings/FormatsSettingsCard";
import { IdlePeriodSettingsCard } from "@/components/settings/IdlePeriodSettingsCard";
import { UpdateSettingsCard } from "@/components/settings/UpdateSettingsCard";
import { PaymentSettingsCard } from "@/components/settings/PaymentSettingsCard";
import { ProcurementSettingsCard } from "@/components/settings/ProcurementSettingsCard";
import { TaxSettingsCard } from "@/components/settings/TaxSettingsCard";
import { toast } from "@/lib/toast";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { desktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { businessCountryAlpha2 } from "@/lib/business-countries";
import { businessRegistryLabels, taxIdLabel } from "@/lib/tax-id-warning";
import { businessProfileSchema, validateInput } from "@/lib/validation";
import {
  DEFAULT_SETTINGS,
  saveBusinessProfile,
  saveSettings,
  type BusinessProfile,
  type Settings,
} from "@/lib/storage";
import { Button } from "@/components/ui/button";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,

} from "@/components/ui/settings-panel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/lib/formats";

const EMPTY_PROFILE: BusinessProfile = {
  companyName: "",
  taxId: "",
  taxOffice: "",
  gemiNumber: "",
  gemiOffice: "",
  businessProfession: "",
  street: "",
  streetNumber: "",
  city: "",
  postalCode: "",
  region: "",
};

const OrganizationSettings = () => {
  // The open section is in the address (?tab=), so a link can land on it.
  const [searchParams, setSearchParams] = useSearchParams();

  // Business profile: the issuer details, read and saved through the local service.
  const { data: savedProfile } = useRpcQuery<BusinessProfile & { version: number }>(
    api.businessProfile.getBusinessProfile,
  );
  // True from the first change until it is saved or discarded: the saved profile is not reloaded over it.
  const [editMode, setEditMode] = useState(false);
  const [metadata, setMetadata] = useState<BusinessProfile>(EMPTY_PROFILE);
  const [saving, setSaving] = useState(false);

  // Base register amount and the business currency, from the business file.
  const { data: savedSettings } = useRpcQuery<Settings>(api.settings.getSettings, {});
  const [baseAmount, setBaseAmount] = useState(
    DEFAULT_SETTINGS.baseRegisterAmount,
  );
  // Null only while the settings load.
  const [organizationCurrency, setOrganizationCurrency] = useState<string | null>(null);
  const [savingBaseAmount, setSavingBaseAmount] = useState(false);

  // Show the saved profile whenever the owner is not editing it.
  useEffect(() => {
    if (savedProfile && !editMode) {
      setMetadata({ ...EMPTY_PROFILE, ...savedProfile });
    }
  }, [savedProfile, editMode]);

  useEffect(() => {
    if (savedSettings) {
      setBaseAmount(savedSettings.baseRegisterAmount ?? DEFAULT_SETTINGS.baseRegisterAmount);
      setOrganizationCurrency(savedSettings.currency);
    }
  }, [savedSettings]);

  const handleSaveMetadata = async () => {
    const validation = validateInput(businessProfileSchema, metadata);
    if (!validation.success || !validation.data) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      await saveBusinessProfile(validation.data, savedProfile?.version ?? 0);
      setEditMode(false);
      toast({ title: t("Business profile saved") });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : t("Failed to save settings"),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const financialDirty =
    savedSettings !== undefined &&
    (baseAmount !== (savedSettings.baseRegisterAmount ?? DEFAULT_SETTINGS.baseRegisterAmount) ||
      organizationCurrency !== savedSettings.currency);

  const handleSaveBaseAmount = async () => {
    if (!organizationCurrency) return; // the settings are still loading
    setSavingBaseAmount(true);
    try {
      await saveSettings({
        baseRegisterAmount: baseAmount,
        currency: organizationCurrency,
      });
      toast({
        title: t("Financial settings updated"),
        description: formatMoney(baseAmount, organizationCurrency),
      });
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to save settings"),
        variant: "destructive",
      });
    } finally {
      setSavingBaseAmount(false);
    }
  };

  // One plain, hand-typed field per row; nothing is looked up online.
  const textRow = (
    field: Exclude<keyof BusinessProfile, "businessProfession">,
    title: string,
    description?: string,
  ) => (
    <SettingsRow wideControl title={title} description={description}>
      <Input
        value={metadata[field]}
        onChange={(e) => {
          setMetadata({ ...metadata, [field]: e.target.value });
          setEditMode(true);
        }}
        aria-label={title}
      />
    </SettingsRow>
  );

  const registry = businessRegistryLabels(savedSettings?.businessRegistry);

  const groups = [
    { id: "settings-business", label: t("Business") },
    { id: "settings-documents", label: t("Documents and taxes") },
    { id: "settings-computer", label: t("This computer") },
    { id: "settings-security", label: t("Security and data") },
    ...(desktop ? [{ id: "settings-agents", label: t("Agents") }] : []),
    { id: "settings-about", label: t("About") },
  ];
  const requestedTab = searchParams.get("tab");
  const selectedTab = groups.find(group => group.id === requestedTab)?.id ?? groups[0].id;

  return (
    <ServicePageShell title={t("Settings")} className="kleaf-settings-page">
      <Tabs orientation="vertical" className="kleaf-settings-layout" value={selectedTab}
        onValueChange={tab => setSearchParams(params => {
          params.set("tab", tab);
          return params;
        }, { replace: true })}
      >
        <TabsList macroKeys aria-label={t("Settings sections")}>
          {groups.map(({ id, label }) => (
            <TabsTrigger key={id} value={id} title={label}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="settings-business" keepMounted>
          {/* ── Business profile ───────────────────────────────────── */}
          <SettingsSection
            title={t("Business profile")}
            description={t(
              "The issuer details printed on your business documents. All of them are optional.",
            )}
            actions={
              <>
                {editMode ? (
                  <Button variant="ghost" onClick={() => setEditMode(false)} disabled={saving}>
                    <XIcon />
                    {t("Discard changes")}
                  </Button>
                ) : null}
                <Button onClick={handleSaveMetadata} disabled={!editMode} loading={saving} loadingLabel={t("Saving…")}>
                  <FloppyDiskIcon />
                  {t("Save details")}
                </Button>
              </>
            }
          >
            <SettingsPanel>
              {textRow(
                "companyName",
                t("Company Name"),
                t("The legal name your business trades under."),
              )}
              {textRow(
                "taxId",
                taxIdLabel(businessCountryAlpha2()),
                t("Printed on every invoice and receipt."),
              )}
              {textRow("taxOffice", t("Tax Office"))}
              {/* The registry's fields, where the business country's preset declares one. */}
              {registry ? (
                <>
                  {textRow("gemiNumber", registry.number, t("Your business registry number."))}
                  {textRow("gemiOffice", registry.office, t("The chamber your registration is filed with."))}
                </>
              ) : null}

              {/* Stacked + textarea: the activity description runs far longer
                  than the other fields (the full ΚΑΔ wording), so it needs the
                  whole row AND wrapping — a single-line input clips it. */}
              <SettingsRow
                stacked
                title={t("Business Profession")}
                description={t(
                  "The registered activity description for your business.",
                )}
              >
                <Textarea
                  value={metadata.businessProfession}
                  onChange={(e) => {
                    setMetadata({
                      ...metadata,
                      businessProfession: e.target.value,
                    });
                    setEditMode(true);
                  }}
                  rows={2}
                  className="min-h-0 resize-y"
                  aria-label={t("Business Profession")}
                />
              </SettingsRow>

              {textRow(
                "street",
                t("Street"),
                t("Where the business is registered."),
              )}
              {textRow("streetNumber", t("Street Number"))}
              {textRow("city", t("City"))}
              {textRow("postalCode", t("Postal code"))}
              {textRow("region", t("Region"))}
            </SettingsPanel>
          </SettingsSection>


          {/* ── Cash Register ────────────────────────────────────── */}
          <SettingsCashRegisterSection
            country={savedSettings?.country}
            baseAmount={baseAmount}
            currency={organizationCurrency}
            onBaseAmountChange={setBaseAmount}
            onCurrencyChange={setOrganizationCurrency}
            onSave={handleSaveBaseAmount}
            savingBaseAmount={savingBaseAmount}
            dirty={financialDirty}
          />

          {/* ── Business time zone (the business file's) ─ */}
          <BusinessTimeZoneSettingsCard />
        </TabsContent>

        <TabsContent value="settings-documents" keepMounted>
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


        <TabsContent value="settings-computer" keepMounted>
          {/* ── Formats (this computer) ───────────────── */}
          <FormatsSettingsCard />

          {/* ── Updates (desktop app only) ─────────────── */}
          <UpdateSettingsCard />
        </TabsContent>

        <TabsContent value="settings-security" keepMounted>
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
          <TabsContent value="settings-agents" keepMounted>
            <AgentAccessSettingsCard />
          </TabsContent>
        ) : null}
        <TabsContent value="settings-about">
          <AboutSettingsCard />
        </TabsContent>
      </Tabs>
    </ServicePageShell>
  );
};

export default OrganizationSettings;
