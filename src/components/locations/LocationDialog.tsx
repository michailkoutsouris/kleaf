import { useEffect, useState, type FormEvent } from "react";

import { AddressAutocomplete } from "@/components/ui/address-autocomplete";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Loader2, Plus, Save, X } from "@/components/ui/phosphor-icons";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { getLanguage, t } from "@/lib/i18n";
import {
  buildCustomerAddressValue,
  type AddressAutocompleteValue,
} from "@/shared/address";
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
};

export function LocationDialog({
  open,
  onClose,
  location,
  onSaved,
}: LocationDialogProps) {
  const { toast } = useToast();
  const [form, setForm] = useState<LocationForm>(emptyForm);
  const [addressSearchInput, setAddressSearchInput] = useState("");
  const [busy, setBusy] = useState(false);
  const addressLanguage = getLanguage() === "el" ? "el" : "en";

  useEffect(() => {
    if (!open) return;
    setAddressSearchInput("");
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
    if (!form.name.trim()) return;
    setBusy(true);
    try {
      const saved = await saveLocation({
        id: location?.publicId ?? undefined,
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
      });
      toast({
        title: location ? t("Location updated") : t("Location created"),
        description: saved.name,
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

  const applyAddress = (next: AddressAutocompleteValue) => {
    setForm((current) => ({
      ...current,
      // Store a single-line street address, plus the structured parts the
      // Places lookup resolves (mirrors the customer/supplier dialogs).
      address:
        [next.streetName, next.streetNumber].filter(Boolean).join(" ").trim() ||
        next.address1 ||
        next.formattedAddress ||
        "",
      city: next.city ?? "",
      postalCode: next.postalCode ?? "",
      region: next.region ?? "",
      country: next.countryAlpha3 || next.country || "",
    }));
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        module="locations"
        title={location ? t("Edit location") : t("New location")}
        description={t("Warehouses, stores, offices and other business sites.")}
        contentClassName="sm:max-w-xl"
      >
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_9rem]">
            <Field>
              <FieldLabel htmlFor="location-name">
                {t("Name")} <span className="korvin-dialog-required">*</span>
              </FieldLabel>
              <Input
                id="location-name"
                value={form.name}
                placeholder={t("e.g. Central Warehouse")}
                onChange={(e) => update("name", e.target.value)}
                required
                maxLength={200}
              />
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
          <Field>
            <FieldLabel htmlFor="location-address">{t("Address")}</FieldLabel>
            <AddressAutocomplete
              id="location-address"
              address={buildCustomerAddressValue(
                {
                  address: form.address,
                  city: form.city,
                  postalCode: form.postalCode,
                  country: form.country,
                },
                addressLanguage,
              )}
              setAddress={applyAddress}
              searchInput={addressSearchInput}
              setSearchInput={setAddressSearchInput}
              dialogTitle={t("Address details")}
              placeholder={t("Enter street address")}
              preserveCountryOnClear
            />
          </Field>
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
          <Field>
            <FieldLabel htmlFor="location-notes">{t("Notes")}</FieldLabel>
            <Textarea
              id="location-notes"
              value={form.notes}
              placeholder={t("Add any internal notes about this location")}
              onChange={(e) => update("notes", e.target.value)}
              maxLength={2000}
            />
          </Field>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              <X />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={busy || !form.name.trim()}>
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : location ? (
                <Save />
              ) : (
                <Plus />
              )}
              {busy ? t("Saving…") : location ? t("Save changes") : t("Create location")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
