import { useEffect, useMemo, useState } from "react";

import VehicleDialog from "@/components/vehicles/VehicleDialog";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel } from "@/components/ui/field";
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
import { TabsTrigger } from "@/components/ui/tabs";
import {
  TabbedFormContent,
  TabbedFormShell,
} from "@/components/ui/tabbed-form-shell";
import { Textarea } from "@/components/ui/textarea";
import { Car, Receipt, Wallet, X, Save, Plus } from "@/components/ui/phosphor-icons";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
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

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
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
      <FormDialogShell
        module="vehicles"
        contentClassName="max-w-3xl"
        title={isEdit ? t("Edit Listing") : t("Add Listing")}
      >
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <TabbedFormShell
            defaultValue="vehicle"
            listClassName="grid w-full flex-shrink-0 grid-cols-3"
            triggers={
              <>
                <TabsTrigger value="vehicle">
                  <Car />
                  {t("Vehicle")}
                </TabsTrigger>
                <TabsTrigger value="acquisition">
                  <Receipt />
                  {t("Acquisition")}
                </TabsTrigger>
                <TabsTrigger value="pricing">
                  <Wallet />
                  {t("Pricing")}
                </TabsTrigger>
              </>
            }
          >
            <TabbedFormContent value="vehicle" className="space-y-4 pt-4">
              <Field>
                <FieldLabel>
                  {t("Vehicle")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  options={vehicleOptions}
                  value={vehicleId || undefined}
                  onChange={(next) => setVehicleId(next ?? "")}
                  placeholder={t("Pick a vehicle")}
                  searchPlaceholder={t("Search vehicles")}
                  emptyLabel={t("No vehicles found")}
                  allowClear={false}
                  disabled={isEdit}
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>{t("Status")}</FieldLabel>
                  <Select
                    value={listingStatus}
                    onValueChange={(value) =>
                      setListingStatus(value as VehicleSalesListingStatus)
                    }
                  >
                    <SelectTrigger>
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
              <Field>
                <FieldLabel>{t("Description")}</FieldLabel>
                <Textarea
                  rows={4}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  maxLength={4000}
                />
              </Field>
              <Field>
                <FieldLabel>{t("Features (one per line)")}</FieldLabel>
                <Textarea
                  rows={4}
                  value={featurePoints}
                  onChange={(event) => setFeaturePoints(event.target.value)}
                  placeholder={`Bluetooth\n${t("Reverse camera")}\n${t("Lane assist")}`}
                />
              </Field>
            </TabbedFormContent>

            <TabbedFormContent value="acquisition" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>{t("Acquisition Cost")}</FieldLabel>
                  <MoneyInput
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
              </div>
              <Field>
                <FieldLabel>{t("Acquisition Source")}</FieldLabel>
                <Select
                  value={acquisitionSource || NONE_SELECT_VALUE}
                  onValueChange={(value) =>
                    setAcquisitionSource(
                      value === NONE_SELECT_VALUE
                        ? ""
                        : (value as VehicleAcquisitionSource),
                    )
                  }
                >
                  <SelectTrigger>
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
            </TabbedFormContent>

            <TabbedFormContent value="pricing" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>{t("Asking Price")}</FieldLabel>
                  <MoneyInput
                    currencyCode={currencyCode}
                    min="0"
                    step="0.01"
                    value={askingPrice}
                    onChange={(event) => setAskingPrice(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel>{t("Minimum Price")}</FieldLabel>
                  <MoneyInput
                    currencyCode={currencyCode}
                    min="0"
                    step="0.01"
                    value={minimumPrice}
                    onChange={(event) => setMinimumPrice(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="listing-tax-group">{t("Tax group")}</FieldLabel>
                  <TaxGroupSelect
                    id="listing-tax-group"
                    value={taxGroupId}
                    onChange={setTaxGroupId}
                    inheritLabel={t("Automatic")}
                  />
                </Field>
              </div>
            </TabbedFormContent>
          </TabbedFormShell>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <X />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {isEdit ? <Save /> : <Plus />}
              {submitting
                ? t("Saving...")
                : isEdit
                  ? t("Update Listing")
                  : t("Add Listing")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default VehicleSalesListingDialog;
