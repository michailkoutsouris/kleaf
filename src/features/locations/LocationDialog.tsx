import { useState, type FormEvent, useId } from "react";

import { AddressFields } from "@/components/ui/address-fields";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldSection,
  FieldToggle,
  NotesSection,
  useFormFill,
} from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LOCATION_TYPE } from "./location-ui";
import { t } from "@/lib/i18n";
import { saveLocation, type LocationRecord } from "./locations-storage";
import { useSave } from "@/hooks/use-save";
import { useFormErrors } from "@/hooks/use-form-errors";
import { maxLengths } from "@/lib/validation";
import { locationSchema } from "./form-schemas";
import { recordSavedToast } from "@/lib/record-toasts";
import { locationCode, type LocationType } from "@/shared/vocabularies";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(locationSchema);

interface LocationDialogProps {
  open: boolean;
  onClose: () => void;
  /** Existing location for edit mode; omit to create. */
  location?: LocationRecord | null;
  /** Called with the saved record (create + edit). */
  onSaved?: (location: LocationRecord) => void;
}

interface LocationForm {
  name: string;
  code: string;
  type: LocationType;
  address: string;
  city: string;
  postalCode: string;
  region: string;
  country: string;
  phone: string;
  notes: string;
  isDefault: boolean;
}

const emptyForm: LocationForm = {
  name: "",
  code: "",
  type: "warehouse",
  address: "",
  city: "",
  postalCode: "",
  region: "",
  country: "",
  phone: "",
  notes: "",
  isDefault: false,
};

export function LocationDialog({
  open,
  onClose,
  location,
  onSaved,
}: LocationDialogProps) {
  const uid = useId();
  const [values, setValues] = useState<LocationForm>(emptyForm);
  const { saving: busy, save, conflictDialog } = useSave();
  // Shown under the name once a save is refused for it, and cleared as it is typed.
  const form = useFormErrors<"name">();
  const nameError = form.errors.name;

  useFormFill(open, [location], () => {
    form.reset();
    setValues(
      location
        ? {
            name: location.name ?? "",
            code: location.code ?? "",
            type: location.type || "warehouse",
            address: location.address ?? "",
            city: location.city ?? "",
            postalCode: location.postalCode ?? "",
            region: location.region ?? "",
            country: location.country ?? "",
            phone: location.phone ?? "",
            notes: location.notes ?? "",
            isDefault: Boolean(location.isDefault),
          }
        : emptyForm,
    );
  });

  const update = <K extends keyof LocationForm>(
    field: K,
    value: LocationForm[K],
  ) => setValues((current) => ({ ...current, [field]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = form.check(locationSchema, values);
    if (!parsed) return;
    await save(
      async (atVersion) => {
        const saved = await saveLocation({
          id: location?.publicId ?? undefined,
          version: atVersion ?? location?.version,
          name: parsed.name,
          code: parsed.code || null,
          type: values.type,
          address: values.address.trim() || null,
          city: values.city.trim() || null,
          postalCode: values.postalCode.trim() || null,
          region: values.region.trim() || null,
          country: values.country.trim() || null,
          phone: parsed.phone || null,
          notes: values.notes.trim() || null,
          isDefault: values.isDefault || undefined,
        });
        recordSavedToast("location", { isNew: !location, name: saved.name });
        return saved;
      },
      {
        silent: true,
        errorTitle: t("Couldn't save the location"),
        onSaved: (saved) => {
          onSaved?.(saved);
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  return (
    <>
    <FormDialogShell
      open={open}
      onClose={onClose}
      fields={form.fields}
      title={dialogWording("location", !location).title}
      size="3xl"
    >
      <div>
        <FieldSection title={t("Details")}>
          <div className="grid gap-4 grid-cols-[minmax(0,1fr)_10rem]">
            <Field name="name">
              <FieldLabel htmlFor={`${uid}-location-name`} required>
                {t("Name")}
              </FieldLabel>
              <Input
                id={`${uid}-location-name`}
                value={values.name}
                placeholder={t("e.g. Central warehouse")}
                onChange={(e) => {
                  update("name", e.target.value);
                  form.clear("name");
                }}
                maxLength={MAX.name}
                aria-required="true"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? `${uid}-location-name-error` : undefined}
              />
              {nameError && <FieldError id={`${uid}-location-name-error`}>{nameError}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-location-code`}>{t("Code")}</FieldLabel>
              <Input
                id={`${uid}-location-code`}
                value={values.code}
                placeholder={t("Auto (e.g. {{code}})", { code: locationCode(values.type, 1) })}
                onChange={(e) => update("code", e.target.value)}
                maxLength={MAX.code}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${uid}-location-type`}>{t("Type")}</FieldLabel>
            <Select
              value={values.type}
              onValueChange={(v) => update("type", v as LocationType)}
            >
              <SelectTrigger id={`${uid}-location-type`}>
                <SelectValue placeholder={t("Select type")} />
              </SelectTrigger>
              <SelectContent>
                <SelectOptions options={LOCATION_TYPE.options()} />
              </SelectContent>
            </Select>
          </Field>
          {/* The default is changed by choosing another location, never unset. */}
          <FieldToggle
            htmlFor={`${uid}-location-default`}
            label={t("Default location")}
            description={
              location?.isDefault
                ? t("To change the default, make another location the default.")
                : t("New records start at this location.")
            }
          >
            <Switch
              id={`${uid}-location-default`}
              checked={values.isDefault}
              onCheckedChange={(checked) => update("isDefault", checked)}
              disabled={Boolean(location?.isDefault)}
            />
          </FieldToggle>
        </FieldSection>

        <FieldSection title={t("Address")}>
          <AddressFields
            idPrefix="location"
            value={values}
            onChange={(patch) => setValues((current) => ({ ...current, ...patch }))}
          />
          <Field>
            <FieldLabel htmlFor={`${uid}-location-phone`}>{t("Phone")}</FieldLabel>
            <PhoneInput
              id={`${uid}-location-phone`}
              value={values.phone}
              placeholder={t("Enter phone number")}
              country={values.country}
              onChange={(phone) => update("phone", phone)}
              maxLength={MAX.phone}
            />
          </Field>
        </FieldSection>

        <NotesSection
          value={values.notes}
          onChange={(notes) => update("notes", notes)}
          placeholder={t("Add any internal notes about this location")}
          rows={3}
        />

        <FormDialogFooter cancel="Cancel" busy={busy}>
          <SaveButton isNew={!location} onClick={submit} loading={busy}>
            {dialogWording("location", !location).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
}
