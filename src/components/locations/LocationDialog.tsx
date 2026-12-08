import { useEffect, useRef, useState, type FormEvent } from "react";

import { AddressFields } from "@/components/ui/address-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel, FieldSection, FieldToggle } from "@/components/ui/field";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  LOCATION_TYPES,
  saveLocation,
  type LocationRecord,
  type LocationType,
} from "@/lib/locations-storage";

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  warehouse: "Warehouse",
  store: "Store",
  office: "Office",
  garage: "Garage",
  site: "Site",
  other: "Other",
};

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
  const { toast } = useToast();
  const [form, setForm] = useState<LocationForm>(emptyForm);
  const [busy, setBusy] = useState(false);
  // Shown under the name once a save is refused for it, and cleared as it is typed.
  const [nameError, setNameError] = useState<string>();
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setNameError(undefined);
    setForm(
      location
        ? {
            name: location.name ?? "",
            code: location.code ?? "",
            type: (location.type as LocationType) || "warehouse",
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
  }, [open, location]);

  const update = <K extends keyof LocationForm>(
    field: K,
    value: LocationForm[K],
  ) => setForm((current) => ({ ...current, [field]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) {
      setNameError(t("Name is required"));
      nameRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const saved = await saveLocation({
        id: location?.publicId ?? undefined,
        version: location?.version,
        name: form.name.trim(),
        code: form.code.trim() || null,
        type: form.type,
        address: form.address.trim() || null,
        city: form.city.trim() || null,
        postalCode: form.postalCode.trim() || null,
        region: form.region.trim() || null,
        country: form.country.trim() || null,
        phone: form.phone.trim() || null,
        notes: form.notes.trim() || null,
        isDefault: form.isDefault || undefined,
      });
      toast({
        title: location ? t("Location updated") : t("Location created"),
        description: saved.name,
        actions: [toastLinks.locations()],
      });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast({
        title: t("Couldn't save the location"),
        description: t(err instanceof Error ? err.message : "Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        title={location ? t("Edit location") : t("New location")}
        contentClassName="max-w-3xl"
      >
        {/* noValidate: the name reports its own error, in the interface language. */}
        <form onSubmit={submit} noValidate>
          <FieldSection title={t("Details")}>
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_10rem]">
              <Field>
                <FieldLabel htmlFor="location-name">
                  {t("Name")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Input
                  ref={nameRef}
                  id="location-name"
                  value={form.name}
                  placeholder={t("e.g. Central Warehouse")}
                  onChange={(e) => {
                    update("name", e.target.value);
                    if (nameError) setNameError(undefined);
                  }}
                  maxLength={200}
                  aria-required="true"
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? "location-name-error" : undefined}
                />
                {nameError && <FieldError id="location-name-error">{nameError}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="location-code">{t("Code")}</FieldLabel>
                <Input
                  id="location-code"
                  value={form.code}
                  placeholder={t("Auto (e.g. WHS-01)")}
                  onChange={(e) => update("code", e.target.value)}
                  maxLength={40}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="location-type">{t("Type")}</FieldLabel>
              <Select
                value={form.type}
                onValueChange={(v) => update("type", v as LocationType)}
              >
                <SelectTrigger id="location-type">
                  <SelectValue placeholder={t("Select type")} />
                </SelectTrigger>
                <SelectContent>
                  {LOCATION_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {t(LOCATION_TYPE_LABELS[type])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {/* The default is changed by choosing another location, never unset. */}
            <FieldToggle
              htmlFor="location-default"
              label={t("Default location")}
              description={
                location?.isDefault
                  ? t("To change the default, make another location the default.")
                  : t("New records start at this location.")
              }
            >
              <Switch
                id="location-default"
                checked={form.isDefault}
                onCheckedChange={(checked) => update("isDefault", checked)}
                disabled={Boolean(location?.isDefault)}
              />
            </FieldToggle>
          </FieldSection>

          <FieldSection title={t("Address")}>
            <AddressFields
              idPrefix="location"
              value={form}
              onChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
            />
            <Field>
              <FieldLabel htmlFor="location-phone">{t("Phone")}</FieldLabel>
              <Input
                id="location-phone"
                value={form.phone}
                placeholder={t("Enter phone number")}
                onChange={(e) => update("phone", e.target.value)}
                maxLength={40}
              />
            </Field>
          </FieldSection>

          <FieldSection title={t("Notes")}>
            <Textarea
              id="location-notes"
              aria-label={t("Notes")}
              value={form.notes}
              placeholder={t("Add any internal notes about this location")}
              onChange={(e) => update("notes", e.target.value)}
              maxLength={2000}
              rows={3}
            />
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={busy}>
              {location ? <FloppyDiskIcon /> : <PlusIcon />}
              {location ? t("Save changes") : t("Create location")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
