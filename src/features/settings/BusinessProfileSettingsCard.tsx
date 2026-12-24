import { useEffect, useId, useState } from "react";

import { useBusiness, useSettings } from "@/context/BusinessContext";
import { AddressFields } from "@/components/ui/address-fields";
import { FieldWarning } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SettingsPanel, SettingsRow, SettingsSaveButton, SettingsSection } from "@/components/ui/settings-panel";
import { Textarea } from "@/components/ui/textarea";
import { useSave } from "@/hooks/use-save";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { saveBusinessProfile, type BusinessProfile } from "./settings-storage";
import { businessRegistryLabels, taxIdLabel, taxIdWarning } from "@/lib/tax-id-warning";
import { useFormErrors } from "@/hooks/use-form-errors";
import { maxLengths } from "@/lib/validation";
import { businessProfileSchema } from "./form-schemas";

const MAX = maxLengths(businessProfileSchema);

const EMPTY_PROFILE: BusinessProfile = {
  companyName: "",
  taxId: "",
  taxOffice: "",
  registryNumber: "",
  registryOffice: "",
  businessProfession: "",
  address: "",
  city: "",
  postalCode: "",
  region: "",
};

/** Settings → the issuer details printed on business documents, all optional. */
export function BusinessProfileSettingsCard() {
  const { countryAlpha2 } = useBusiness();
  const { data: settings } = useSettings();
  const { data: savedProfile } = useRpcQuery(api.businessProfile.getBusinessProfile);
  // True from the first change until it is saved or discarded: the saved profile is not reloaded over it.
  const [editMode, setEditMode] = useState(false);
  const [profile, setProfile] = useState<BusinessProfile>(EMPTY_PROFILE);
  // The version the shown values were read at: a change made elsewhere while editing is a conflict, not overwritten.
  const [version, setVersion] = useState(0);
  const { saving, save, conflictDialog } = useSave();
  // No field shows a refusal here: what the schema refuses is said in a toast.
  const form = useFormErrors();
  const uid = useId();

  // Show the saved profile whenever the owner is not editing it.
  useEffect(() => {
    if (!savedProfile || editMode) return;
    setProfile({ ...EMPTY_PROFILE, ...savedProfile });
    setVersion(savedProfile.version ?? 0);
  }, [savedProfile, editMode]);

  const onSave = async () => {
    const data = form.check(businessProfileSchema, profile);
    if (!data) return;
    await save((atVersion) => saveBusinessProfile(data, atVersion ?? version), {
      title: t("Business profile saved"),
      onSaved: () => setEditMode(false),
      onReload: () => setEditMode(false),
    });
  };

  const change = (field: keyof BusinessProfile, value: string) => {
    setProfile((current) => ({ ...current, [field]: value }));
    setEditMode(true);
  };

  // One plain, hand-typed field per row; nothing is looked up online.
  const textRow = (field: Exclude<keyof BusinessProfile, "businessProfession">, title: string, description?: string, warning?: string | null) => (
    <SettingsRow wideControl title={title} description={description}>
      <Input value={profile[field]} onChange={(e) => change(field, e.target.value)} maxLength={MAX[field]} aria-label={title} aria-describedby={warning ? `${uid}-${field}-warning` : undefined} />
      {warning ? <FieldWarning id={`${uid}-${field}-warning`} className="mt-1">{warning}</FieldWarning> : null}
    </SettingsRow>
  );

  const registry = businessRegistryLabels(settings?.businessRegistry);

  return (
    <SettingsSection
      title={t("Business profile")}
      description={t("The issuer details printed on your business documents. All of them are optional.")}
      actions={
        <SettingsSaveButton
          section={t("Business profile")}
          dirty={editMode}
          saving={saving}
          onSave={() => void onSave()}
          onDiscard={() => setEditMode(false)}
        />
      }
    >
      <SettingsPanel>
        {textRow("companyName", t("Company name"), t("The legal name your business trades under."))}
        {textRow("taxId", taxIdLabel(countryAlpha2), t("Printed on every invoice and receipt."), taxIdWarning(countryAlpha2, profile.taxId))}
        {textRow("taxOffice", t("Tax office"))}
        {/* The registry's fields, where the business country's preset declares one. */}
        {registry ? (
          <>
            {textRow("registryNumber", registry.number, t("Your business registry number."))}
            {textRow("registryOffice", registry.office, t("The chamber your registration is filed with."))}
          </>
        ) : null}

        {/* Stacked + textarea: the activity description runs far longer
            than the other fields (e.g. a full NACE activity description), so it needs the
            whole row AND wrapping — a single-line input clips it. */}
        <SettingsRow stacked title={t("Business profession")} description={t("The registered activity description for your business.")}>
          <Textarea
            value={profile.businessProfession}
            onChange={(e) => change("businessProfession", e.target.value)}
            maxLength={MAX.businessProfession}
            rows={2}
            className="min-h-0 resize-y"
            aria-label={t("Business profession")}
          />
        </SettingsRow>

        <SettingsRow stacked title={t("Address")} description={t("Where the business is registered.")}>
          <AddressFields
            idPrefix={`${uid}-address`}
            value={profile}
            onChange={(patch) => {
              setProfile((current) => ({ ...current, ...patch }));
              setEditMode(true);
            }}
          />
        </SettingsRow>
      </SettingsPanel>
      {conflictDialog}
    </SettingsSection>
  );
}
