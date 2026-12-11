import { useEffect, useId, useState } from "react";

import { useBusiness, useSettings } from "@/context/BusinessContext";
import { Button } from "@/components/ui/button";
import { FieldWarning } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { SettingsPanel, SettingsRow, SettingsSection } from "@/components/ui/settings-panel";
import { Textarea } from "@/components/ui/textarea";
import { useSave } from "@/hooks/use-save";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { saveBusinessProfile, type BusinessProfile } from "@/lib/settings-storage";
import { businessRegistryLabels, taxIdLabel, taxIdWarning } from "@/lib/tax-id-warning";
import { useFormErrors } from "@/hooks/use-form-errors";
import { businessProfileSchema, maxLengths } from "@/lib/validation";

const MAX = maxLengths(businessProfileSchema);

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

/** Settings → the issuer details printed on business documents, all optional. */
export function BusinessProfileSettingsCard() {
  const { countryAlpha2 } = useBusiness();
  const { data: settings } = useSettings();
  const { data: savedProfile } = useRpcQuery<BusinessProfile & { version: number }>(api.businessProfile.getBusinessProfile);
  // True from the first change until it is saved or discarded: the saved profile is not reloaded over it.
  const [editMode, setEditMode] = useState(false);
  const [profile, setProfile] = useState<BusinessProfile>(EMPTY_PROFILE);
  const { saving, save } = useSave();
  // No field shows a refusal here: what the schema refuses is said in a toast.
  const form = useFormErrors();
  const uid = useId();

  // Show the saved profile whenever the owner is not editing it.
  useEffect(() => {
    if (savedProfile && !editMode) setProfile({ ...EMPTY_PROFILE, ...savedProfile });
  }, [savedProfile, editMode]);

  const onSave = async () => {
    const data = form.check(businessProfileSchema, profile);
    if (!data) return;
    if (await save(() => saveBusinessProfile(data, savedProfile?.version ?? 0), { title: t("Business profile saved") })) setEditMode(false);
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
        <>
          {editMode ? (
            <Button variant="ghost" onClick={() => setEditMode(false)} disabled={saving}>
              <XIcon />
              {t("Discard changes")}
            </Button>
          ) : null}
          <Button onClick={onSave} disabled={!editMode} loading={saving} loadingLabel={t("Saving…")}>
            <FloppyDiskIcon />
            {t("Save details")}
          </Button>
        </>
      }
    >
      <SettingsPanel>
        {textRow("companyName", t("Company Name"), t("The legal name your business trades under."))}
        {textRow("taxId", taxIdLabel(countryAlpha2), t("Printed on every invoice and receipt."), taxIdWarning(countryAlpha2, profile.taxId))}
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
        <SettingsRow stacked title={t("Business Profession")} description={t("The registered activity description for your business.")}>
          <Textarea
            value={profile.businessProfession}
            onChange={(e) => change("businessProfession", e.target.value)}
            maxLength={MAX.businessProfession}
            rows={2}
            className="min-h-0 resize-y"
            aria-label={t("Business Profession")}
          />
        </SettingsRow>

        {textRow("street", t("Street"), t("Where the business is registered."))}
        {textRow("streetNumber", t("Street Number"))}
        {textRow("city", t("City"))}
        {textRow("postalCode", t("Postal code"))}
        {textRow("region", t("Region"))}
      </SettingsPanel>
    </SettingsSection>
  );
}
