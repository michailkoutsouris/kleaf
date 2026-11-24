import { useEffect, useState } from "react";
import { Loader2, Pencil, Save, X } from "@/components/ui/phosphor-icons";

import PageTransition from "@/components/PageTransition";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { SettingsCashRegisterSection } from "@/components/settings/SettingsSections";
import { MydataSettingsCard } from "@/components/settings/MydataSettingsCard";
import { PaymentSettingsCard } from "@/components/settings/PaymentSettingsCard";
import { ProcurementSettingsCard } from "@/components/settings/ProcurementSettingsCard";
import { useToast } from "@/hooks/use-toast";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { getLanguage, t } from "@/lib/i18n";
import { businessProfileSchema, validateInput } from "@/lib/validation";
import {
  DEFAULT_SETTINGS,
  getSettings,
  saveBusinessProfile,
  saveSettings,
  type BusinessProfile,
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
import { PageHeader } from "@/components/ui/glass";
import { AddressAutocomplete } from "@/components/ui/address-autocomplete";
import {
  addressValueToOrganizationFields,
  buildOrganizationAddressValue,
} from "@/shared/address";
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
  const [addressSearchInput, setAddressSearchInput] = useState("");
  const [metadata, setMetadata] = useState<BusinessProfile>(EMPTY_PROFILE);
  const [saving, setSaving] = useState(false);

  // Cash register state
  const [baseAmount, setBaseAmount] = useState(
    DEFAULT_SETTINGS.baseRegisterAmount,
  );
  const [organizationCurrency, setOrganizationCurrency] = useState(
    DEFAULT_SETTINGS.currency,
  );
  const [savingBaseAmount, setSavingBaseAmount] = useState(false);
  const addressLanguage = getLanguage() === "el" ? "el" : "en";

  // Show the saved profile whenever the owner is not editing it.
  useEffect(() => {
    if (savedProfile && !editMode) {
      setMetadata({ ...EMPTY_PROFILE, ...savedProfile });
      setAddressSearchInput("");
    }
  }, [savedProfile, editMode]);

  // Load cash register settings
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await getSettings();
        if (!cancelled && data) {
          setBaseAmount(
            data.baseRegisterAmount ?? DEFAULT_SETTINGS.baseRegisterAmount,
          );
          setOrganizationCurrency(data.currency ?? DEFAULT_SETTINGS.currency);
        }
      } catch {
        // silent
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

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
        description: formatMoney(baseAmount, organizationCurrency, {
          locale: getLanguage() === "el" ? "el-GR" : "en-US",
        }),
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

  const organizationAddress = [
    metadata.street && metadata.streetNumber
      ? `${metadata.street} ${metadata.streetNumber}`
      : metadata.street || "",
    metadata.postalCode && metadata.city
      ? `${metadata.postalCode} ${metadata.city}`
      : metadata.city || metadata.postalCode || "",
    metadata.region ? `${t("Region")} ${metadata.region}` : "",
  ]
    .filter(Boolean)
    .join(", ");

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
              <SettingsRow
                wideControl
                title={t("Company Name")}
                description={t("The legal name your business trades under.")}
              >
                <Input
                  value={metadata.companyName}
                  onChange={(e) =>
                    setMetadata({ ...metadata, companyName: e.target.value })
                  }
                  disabled={!editMode}
                  aria-label={t("Company Name")}
                />
              </SettingsRow>

              <SettingsRow
                wideControl
                title={t("Tax ID (AFM)")}
                description={t("Printed on every invoice and receipt.")}
              >
                <Input
                  value={metadata.taxId}
                  onChange={(e) =>
                    setMetadata({ ...metadata, taxId: e.target.value })
                  }
                  disabled={!editMode}
                  aria-label={t("Tax ID (AFM)")}
                />
              </SettingsRow>

              <SettingsRow
                wideControl
                title={t("GEMI Number")}
                description={t("Your business registry number.")}
              >
                <Input
                  value={metadata.gemiNumber}
                  onChange={(e) =>
                    setMetadata({ ...metadata, gemiNumber: e.target.value })
                  }
                  disabled={!editMode}
                  aria-label={t("GEMI Number")}
                />
              </SettingsRow>

              <SettingsRow
                wideControl
                title={t("Competent GEMI Service")}
                description={t("The chamber your registration is filed with.")}
              >
                <Input
                  value={metadata.gemiOffice}
                  onChange={(e) =>
                    setMetadata({ ...metadata, gemiOffice: e.target.value })
                  }
                  disabled={!editMode}
                  aria-label={t("Competent GEMI Service")}
                />
              </SettingsRow>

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

              {/* Address: the autocomplete is far too wide to sit beside its
                  label, so this row stacks. */}
              {editMode ? (
                <SettingsRow
                  stacked
                  title={t("Address")}
                  description={t("Where the business is registered.")}
                >
                  <AddressAutocomplete
                    id="organization-settings-address"
                    address={buildOrganizationAddressValue(
                      metadata,
                      addressLanguage,
                    )}
                    setAddress={(nextAddress) =>
                      setMetadata((prev) => ({
                        ...prev,
                        ...addressValueToOrganizationFields(nextAddress),
                      }))
                    }
                    searchInput={addressSearchInput}
                    setSearchInput={setAddressSearchInput}
                    dialogTitle={t("Address details")}
                    placeholder={t("Enter street address")}
                    disabled={saving}
                    showCountryField={false}
                  />
                </SettingsRow>
              ) : (
                <SettingsRow
                  wideControl
                  title={t("Business Address")}
                  description={t("Where the business is registered.")}
                >
                  <p className="text-sm">{organizationAddress || "—"}</p>
                </SettingsRow>
              )}
            </SettingsPanel>
          </SettingsSection>

          {/* ── Cash Register ────────────────────────────────────── */}
          <SettingsCashRegisterSection
            baseAmount={baseAmount}
            currency={organizationCurrency}
            onBaseAmountChange={setBaseAmount}
            onCurrencyChange={setOrganizationCurrency}
            onSave={handleSaveBaseAmount}
            savingBaseAmount={savingBaseAmount}
          />

          {/* ── myDATA (ΑΑΔΕ) credentials ─────────────────────────── */}
          <MydataSettingsCard />

          {/* ── Payments (IRIS/SEPA document QR) ─────── */}
          <PaymentSettingsCard />

          {/* ── Procurement approvals ───────────────── */}
          <ProcurementSettingsCard />
        </SettingsStack>
      </div>
    </PageTransition>
  );
};

export default OrganizationSettings;
