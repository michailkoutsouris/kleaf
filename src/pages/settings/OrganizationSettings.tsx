import { useEffect, useState } from "react";
import { List as SettingsTabsList } from "@radix-ui/react-tabs";
import { useSearchParams } from "react-router-dom";

import { AboutSettingsCard } from "@/components/AboutDialog";
import { PreferencesSettingsCard } from "@/components/settings/PreferencesSettingsCard";
import { Save, X } from "@/components/ui/phosphor-icons";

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
import { useToast } from "@/hooks/use-toast";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { desktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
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
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/shared/currency";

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
  // Older update notifications link to ?about.
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();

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
  const [organizationCurrency, setOrganizationCurrency] = useState<string | null>(
    DEFAULT_SETTINGS.currency,
  );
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
      setOrganizationCurrency(savedSettings.currency ?? null);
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
      organizationCurrency !== (savedSettings.currency ?? null));

  const handleSaveBaseAmount = async () => {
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

  const groups = [
    { id: "settings-business", label: t("Business") },
    { id: "settings-documents", label: t("Documents and taxes") },
    { id: "settings-preferences", label: t("Preferences") },
    { id: "settings-computer", label: t("This computer") },
    { id: "settings-security", label: t("Security and data") },
    { id: "settings-about", label: t("About") },
  ];
  const requestedTab = searchParams.get("tab") ?? (searchParams.has("about") ? "settings-about" : null);
  const selectedTab = groups.find(group => group.id === requestedTab)?.id ?? groups[0].id;

  return (
    <ServicePageShell title={t("Settings")} className="korvin-settings-page">
      <Tabs orientation="vertical" className="korvin-settings-layout" value={selectedTab}
        onValueChange={tab => setSearchParams(params => {
          params.delete("about");
          params.set("tab", tab);
          return params;
        }, { replace: true })}
      >
        <SettingsTabsList data-macro-tabs="" aria-label={t("Settings sections")}
          className="flex flex-col gap-px">
          {groups.map(({ id, label }) => (
            <TabsTrigger key={id} value={id} title={label}
              className="h-[var(--sidebar-row-h)] w-full flex-none justify-start rounded-md border border-transparent px-2 text-left hover:bg-secondary data-[state=active]:border-border data-[state=active]:bg-card data-[state=active]:font-semibold data-[state=active]:shadow-xs">
              <span className="truncate">{label}</span>
            </TabsTrigger>
          ))}
        </SettingsTabsList>
        <TabsContent value="settings-business" forceMount className="mt-0 min-w-0 space-y-8 data-[state=inactive]:hidden">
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
                    <X className="h-4 w-4" />
                    {t("Discard changes")}
                  </Button>
                ) : null}
                <Button onClick={handleSaveMetadata} disabled={!editMode} loading={saving}>
                  <Save className="h-4 w-4" />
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
                t("Tax ID (AFM)"),
                t("Printed on every invoice and receipt."),
              )}
              {textRow("taxOffice", t("Tax Office"))}
              {textRow(
                "gemiNumber",
                t("GEMI Number"),
                t("Your business registry number."),
              )}
              {textRow(
                "gemiOffice",
                t("Competent GEMI Service"),
                t("The chamber your registration is filed with."),
              )}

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
              {textRow("postalCode", t("Postal Code"))}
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

        <TabsContent value="settings-documents" forceMount className="mt-0 min-w-0 space-y-8 data-[state=inactive]:hidden">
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

        <TabsContent value="settings-preferences" className="mt-0 min-w-0">
          <PreferencesSettingsCard />
        </TabsContent>

        <TabsContent value="settings-computer" forceMount className="mt-0 min-w-0 space-y-8 data-[state=inactive]:hidden">
          {/* ── Formats (this computer) ───────────────── */}
          <FormatsSettingsCard />

          {/* ── Updates (desktop app only) ─────────────── */}
          {desktop ? <UpdateSettingsCard api={desktop} /> : null}
        </TabsContent>

        <TabsContent value="settings-security" forceMount className="mt-0 min-w-0 space-y-8 data-[state=inactive]:hidden">
          {/* ── Passphrase and keyring (desktop app) ─ */}
          <BusinessFileSecurity />

          {/* ── Lock (desktop app only) ───────────────── */}
          {desktop ? <IdlePeriodSettingsCard api={desktop} /> : null}

          {/* ── Backups (desktop app only) ────────────────────────── */}
          <BackupSettingsCard />

          {/* ── Agent access: the local connector and agent grants (desktop app only) ── */}
          {desktop ? <AgentAccessSettingsCard api={desktop} /> : null}

          {/* ── Recovery key and database key: the dangerous settings, last on the page ── */}
          <BusinessFileKeys />
        </TabsContent>
        <TabsContent value="settings-about" className="mt-0 min-w-0">
          <AboutSettingsCard />
        </TabsContent>
      </Tabs>
    </ServicePageShell>
  );
};

export default OrganizationSettings;
