import { useEffect, useState } from "react";
import { Loader2, Pencil, Save, X } from "@/components/ui/phosphor-icons";

import PageTransition from "@/components/PageTransition";
import { BusinessFileSecurity } from "@/components/desktop/BusinessFileSecurity";
import { AgentAccessSettingsCard } from "@/components/settings/AgentAccessSettingsCard";
import { BackupSettingsCard } from "@/components/settings/BackupSettingsCard";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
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
  SettingsStack,
} from "@/components/ui/settings-panel";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/ui/page-header";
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
  const { toast } = useToast();

  // Business profile: the issuer details, read and saved through the local service.
  const { data: savedProfile } = useRpcQuery<BusinessProfile & { version: number }>(
    api.businessProfile.getBusinessProfile,
  );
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
        onChange={(e) => setMetadata({ ...metadata, [field]: e.target.value })}
        disabled={!editMode}
        aria-label={title}
      />
    </SettingsRow>
  );

  return (
    <PageTransition>
      <div className="korvin-page">
        <PageHeader title={t("Settings")} />
        <SettingsStack>
          {/* ── Business profile ───────────────────────────────────── */}
          <SettingsSection
            title={t("Business profile")}
            description={t(
              "The issuer details printed on your business documents. All of them are optional.",
            )}
            actions={
              editMode ? (
                <>
                  <Button
                    size="settings-action"
                    onClick={handleSaveMetadata}
                    disabled={saving}
                    aria-label={saving ? t("Saving...") : t("Save details")}
                    title={saving ? t("Saving...") : t("Save details")}
                  >
                    <SettingsButtonContent
                      icon={
                        saving ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )
                      }
                      label={saving ? t("Saving...") : t("Save details")}
                      showLabelOnMobile
                    />
                  </Button>
                  <Button
                    variant="outline"
                    size="settings-action"
                    onClick={() => setEditMode(false)}
                    disabled={saving}
                    aria-label={t("Cancel")}
                    title={t("Cancel")}
                  >
                    <SettingsButtonContent
                      icon={<X className="h-4 w-4" />}
                      label={t("Cancel")}
                      showLabelOnMobile
                    />
                  </Button>
                </>
              ) : (
                <Button
                  variant="outline"
                  size="settings-action"
                  onClick={() => setEditMode(true)}
                  aria-label={t("Edit")}
                  title={t("Edit")}
                >
                  <SettingsButtonContent
                    icon={<Pencil className="h-4 w-4" />}
                    label={t("Edit")}
                    showLabelOnMobile
                  />
                </Button>
              )
            }
          >
            <SettingsPanel>
              {/* Fields stay inputs and go disabled outside edit mode, so the
                  row layout doesn't reflow when Edit is toggled. */}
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
                  onChange={(e) =>
                    setMetadata({
                      ...metadata,
                      businessProfession: e.target.value,
                    })
                  }
                  disabled={!editMode}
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

          {/* ── Backups (desktop app only) ────────────────────────── */}
          <BackupSettingsCard />

          {/* ── Passphrase, recovery key, database key (desktop app) ─ */}
          <BusinessFileSecurity />

          {/* ── Cash Register ────────────────────────────────────── */}
          <SettingsCashRegisterSection
            country={savedSettings?.country}
            baseAmount={baseAmount}
            currency={organizationCurrency}
            onBaseAmountChange={setBaseAmount}
            onCurrencyChange={setOrganizationCurrency}
            onSave={handleSaveBaseAmount}
            savingBaseAmount={savingBaseAmount}
          />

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

          {/* ── Business time zone (the business file's) ─ */}
          <BusinessTimeZoneSettingsCard />

          {/* ── Formats (this computer) ───────────────── */}
          <FormatsSettingsCard />

          {/* ── Lock (desktop app only) ───────────────── */}
          {desktop ? <IdlePeriodSettingsCard api={desktop} /> : null}

          {/* ── Updates (desktop app only) ─────────────── */}
          {desktop ? <UpdateSettingsCard api={desktop} /> : null}

          {/* ── Agent access: the local connector and agent grants (desktop app only) ── */}
          {desktop ? <AgentAccessSettingsCard api={desktop} /> : null}
        </SettingsStack>
      </div>
    </PageTransition>
  );
};

export default OrganizationSettings;
