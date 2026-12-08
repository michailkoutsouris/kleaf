import { useEffect, useMemo, useState } from "react";

import VehicleDialog from "@/components/vehicles/VehicleDialog";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { XIcon, FloppyDiskIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import type { Customer } from "@/lib/storage";
import {
  VEHICLE_ACQUISITION_SOURCE_VALUES,
  VEHICLE_SALES_LISTING_STATUS_VALUES,
  validateInput,
  vehicleSalesListingSchema,
} from "@/lib/validation";
import {
  saveVehicleSalesListing,
  type VehicleAcquisitionSource,
  type VehicleRecord,
  type VehicleSalesListingRecord,
  type VehicleSalesListingStatus,
} from "@/lib/vehicles-storage";
import { EntityPicker } from "./EntityPicker";
import {
  ACQUISITION_SOURCE_LABELS,
  LISTING_STATUS_LABELS,
  formatVehicleHeadline,
} from "./vehicle-ui";
import { businessToday } from "@/lib/formats";


interface VehicleSalesListingDialogProps {
  open: boolean;
  onClose: () => void;
  listing?: VehicleSalesListingRecord;
  vehicles: VehicleRecord[];
  customers: Customer[];
  onSaved?: (listing: VehicleSalesListingRecord) => void;
}

const NONE_SELECT_VALUE = "__none";

function toNumberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const VehicleSalesListingDialog = ({
  open,
  onClose,
  listing,
  vehicles,
  customers,
  onSaved,
}: VehicleSalesListingDialogProps) => {
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const [submitting, setSubmitting] = useState(false);
  const [vehicleError, setVehicleError] = useState(false);
  const isEdit = Boolean(listing);

  const [vehicleId, setVehicleId] = useState("");
  const [acquisitionCost, setAcquisitionCost] = useState("");
  const [acquisitionDate, setAcquisitionDate] = useState("");
  const [acquisitionSource, setAcquisitionSource] = useState<
    VehicleAcquisitionSource | ""
  >("");
  const [askingPrice, setAskingPrice] = useState("");
  const [minimumPrice, setMinimumPrice] = useState("");
  const [listingStatus, setListingStatus] =
    useState<VehicleSalesListingStatus>("draft");
  const [description, setDescription] = useState("");
  const [featurePoints, setFeaturePoints] = useState("");
  /** The listing's own tax group; "" takes the buyer's, else the business default. */
  const [taxGroupId, setTaxGroupId] = useState("");

  // Vehicles created via the sidecar quick-add, merged into the picker (added
  // unconditionally — the user created them specifically to list for sale).
  const [extraVehicles, setExtraVehicles] = useState<VehicleRecord[]>([]);
  const dealerVehicles = useMemo(() => {
    const dealer = vehicles.filter(
      (vehicle) => vehicle.ownership === "dealer_stock",
    );
    const extras = extraVehicles.filter(
      (e) => !dealer.some((d) => d.publicId === e.publicId),
    );
    return [...dealer, ...extras];
  }, [vehicles, extraVehicles]);

  const vehicleOptions = useMemo(
    () =>
      dealerVehicles.map((vehicle) => ({
        value: vehicle.publicId,
        label: formatVehicleHeadline(vehicle) || vehicle.publicId,
        description: [vehicle.licensePlate, vehicle.vin]
          .filter(Boolean)
          .join(" · "),
        keywords: [
          vehicle.make,
          vehicle.model,
          vehicle.licensePlate ?? "",
          vehicle.vin ?? "",
        ],
      })),
    [dealerVehicles],
  );

  useEffect(() => {
    if (!open) return;
    setVehicleError(false);
    if (listing) {
      setVehicleId(listing.vehiclePublicId ?? "");
      setAcquisitionCost(
        typeof listing.acquisitionCost === "number"
          ? String(listing.acquisitionCost)
          : "",
      );
      setAcquisitionDate(listing.acquisitionDate ?? "");
      setAcquisitionSource(listing.acquisitionSource ?? "");
      setAskingPrice(
        typeof listing.askingPrice === "number"
          ? String(listing.askingPrice)
          : "",
      );
      setMinimumPrice(
        typeof listing.minimumPrice === "number"
          ? String(listing.minimumPrice)
          : "",
      );
      setListingStatus(listing.listingStatus);
      setDescription(listing.description ?? "");
      setFeaturePoints((listing.featurePoints ?? []).join("\n"));
      setTaxGroupId(listing.taxGroupId ?? "");
    } else {
      setVehicleId("");
      setAcquisitionCost("");
      setAcquisitionDate(businessToday());
      setAcquisitionSource("");
      setAskingPrice("");
      setMinimumPrice("");
      setListingStatus("draft");
      setDescription("");
      setFeaturePoints("");
      setTaxGroupId("");
    }
  }, [open, listing]);

  const onSubmit = async () => {
    if (!vehicleId) {
      setVehicleError(true);
      document.getElementById("listing-vehicle")?.focus();
      return;
    }
    const features = featurePoints
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const validation = validateInput(vehicleSalesListingSchema, {
      vehicleId,
      acquisitionCost: toNumberOrUndefined(acquisitionCost),
      acquisitionDate: acquisitionDate || undefined,
      acquisitionSource: acquisitionSource || undefined,
      askingPrice: toNumberOrUndefined(askingPrice),
      minimumPrice: toNumberOrUndefined(minimumPrice),
      listingStatus,
      description: description.trim() || undefined,
      featurePoints: features.length > 0 ? features : undefined,
      taxGroupId: taxGroupId || null,
    });
    if (!validation.success || !validation.data) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }
    setSubmitting(true);
    try {
      // Schema-guaranteed shape; zod infers all-optional under non-strict TS.
      const saved = await saveVehicleSalesListing(
        validation.data as Parameters<typeof saveVehicleSalesListing>[0],
        { id: listing?.publicId },
      );
      toast({
        title: t("Changes saved"),
        description: t("Your updates have been saved."),
        actions: [toastLinks.vehicleTab("listings")],
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleVehicleCreated = (created?: VehicleRecord) => {
    if (!created) return;
    setExtraVehicles((prev) =>
      prev.some((v) => v.publicId === created.publicId)
        ? prev
        : [...prev, created],
    );
    setVehicleId(created.publicId);
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "vehicle",
      label: t("New vehicle"),
      icon: OPERATION_MODULE_ICONS.vehicles,
      render: ({ close }) => (
        <VehicleDialog
          open
          onClose={close}
          customers={customers}
          onSaved={(v) => {
            handleVehicleCreated(v);
            close();
          }}
        />
      ),
    },
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell contentClassName="max-w-3xl" title={isEdit ? t("Edit Listing") : t("Add Listing")}>
        {/* Not a <form>: inside one, a Radix Select mirrors itself in a native select and
            resets a value whose option has not loaded yet (the tax group). The footer's
            primary button saves; the shell sends Enter to it. */}
        <div>
          <FieldSection title={t("Listing")}>
            <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field>
                <FieldLabel htmlFor="listing-vehicle">
                  {t("Vehicle")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  id="listing-vehicle"
                  invalid={vehicleError}
                  describedBy={vehicleError ? "listing-vehicle-error" : undefined}
                  options={vehicleOptions}
                  value={vehicleId || undefined}
                  onChange={(next) => {
                    setVehicleId(next ?? "");
                    setVehicleError(false);
                  }}
                  placeholder={t("Pick a vehicle")}
                  searchPlaceholder={t("Search vehicles")}
                  emptyLabel={t("No vehicles found")}
                  allowClear={false}
                  disabled={isEdit}
                />
                {vehicleError ? <FieldError id="listing-vehicle-error">{t("Vehicle is required")}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="listing-status">{t("Status")}</FieldLabel>
                <Select value={listingStatus} onValueChange={(value) => setListingStatus(value as VehicleSalesListingStatus)}>
                  <SelectTrigger id="listing-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VEHICLE_SALES_LISTING_STATUS_VALUES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(LISTING_STATUS_LABELS[value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Pricing")}>
            <div className="grid gap-4 md:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="listing-asking-price">{t("Asking Price")}</FieldLabel>
                <MoneyInput
                  id="listing-asking-price"
                  currencyCode={currencyCode}
                  min="0"
                  step="0.01"
                  value={askingPrice}
                  onChange={(event) => setAskingPrice(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="listing-minimum-price">{t("Minimum Price")}</FieldLabel>
                <MoneyInput
                  id="listing-minimum-price"
                  currencyCode={currencyCode}
                  min="0"
                  step="0.01"
                  value={minimumPrice}
                  onChange={(event) => setMinimumPrice(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="listing-tax-group">{t("Tax group")}</FieldLabel>
                <TaxGroupSelect id="listing-tax-group" value={taxGroupId} onChange={setTaxGroupId} inheritLabel={t("Automatic")} />
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Description")}>
            <Field>
              <FieldLabel htmlFor="listing-description" className="sr-only">
                {t("Description")}
              </FieldLabel>
              <Textarea
                id="listing-description"
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={4000}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="listing-features">{t("Features (one per line)")}</FieldLabel>
              <Textarea
                id="listing-features"
                rows={3}
                value={featurePoints}
                onChange={(event) => setFeaturePoints(event.target.value)}
                placeholder={`Bluetooth\n${t("Reverse camera")}\n${t("Lane assist")}`}
              />
            </Field>
          </FieldSection>

          <FieldSection title={t("Acquisition")}>
            <div className="grid gap-4 md:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="listing-acquisition-cost">{t("Acquisition Cost")}</FieldLabel>
                <MoneyInput
                  id="listing-acquisition-cost"
                  currencyCode={currencyCode}
                  min="0"
                  step="0.01"
                  value={acquisitionCost}
                  onChange={(event) => setAcquisitionCost(event.target.value)}
                />
              </Field>
              <DatePickerField
                valueType="string"
                label={t("Acquisition Date")}
                value={acquisitionDate}
                onChange={setAcquisitionDate}
                placeholder={t("Pick a date")}
              />
              <Field>
                <FieldLabel htmlFor="listing-acquisition-source">{t("Acquisition Source")}</FieldLabel>
                <Select
                  value={acquisitionSource || NONE_SELECT_VALUE}
                  onValueChange={(value) =>
                    setAcquisitionSource(value === NONE_SELECT_VALUE ? "" : (value as VehicleAcquisitionSource))
                  }
                >
                  <SelectTrigger id="listing-acquisition-source">
                    <SelectValue placeholder={t("None")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_SELECT_VALUE}>{t("None")}</SelectItem>
                    {VEHICLE_ACQUISITION_SOURCE_VALUES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {t(ACQUISITION_SOURCE_LABELS[value])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={() => void onSubmit()} loading={submitting}>
              {isEdit ? <FloppyDiskIcon /> : <PlusIcon />}
              {isEdit ? t("Update Listing") : t("Add Listing")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default VehicleSalesListingDialog;
