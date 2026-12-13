import { useState, useId } from "react";

import { useVehiclePicker } from "./vehicle-picker";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { t } from "@/lib/i18n";
import { maxLengths } from "@/lib/validation";
import { vehicleSalesListingSchema } from "./form-schemas";

import { saveVehicleSalesListing, type VehicleSalesListingRecord } from "./vehicles-storage";
import { EntityPicker } from "@/components/ui/entity-picker";
import {
  ACQUISITION_SOURCE,
  LISTING_STATUS,
} from "./vehicle-ui";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday, numberOrUndefined } from "@/lib/formats";
import { statusesOutOfReach } from "@/shared/vocabulary";
import {
  DEFAULT_LISTING_STATUS,
  LISTING_MACHINE,
  LISTING_STATUSES,
  type ListingStatus,
  type VehicleAcquisitionSource,
} from "@/shared/vocabularies";
import { useSave } from "@/hooks/use-save";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(vehicleSalesListingSchema);

interface VehicleSalesListingDialogProps {
  open: boolean;
  onClose: () => void;
  listing?: VehicleSalesListingRecord;
  onSaved?: (listing: VehicleSalesListingRecord) => void;
}

const VehicleSalesListingDialog = ({
  open,
  onClose,
  listing,
  onSaved,
}: VehicleSalesListingDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  const form = useFormErrors<"vehicleId">();
  const { saving: submitting, save, conflictDialog } = useSave();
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
    useState<ListingStatus>(DEFAULT_LISTING_STATUS);
  const [description, setDescription] = useState("");
  const [featurePoints, setFeaturePoints] = useState("");
  /** The listing's own tax group; "" takes the buyer's, else the business default. */
  const [taxGroupId, setTaxGroupId] = useState("");

  const vehicle = useVehiclePicker({
    value: vehicleId,
    onChange: (id) => {
      setVehicleId(id);
      form.clear("vehicleId");
    },
    ownership: "dealer_stock",
  });

  useFormFill(open, [listing], () => {
    form.reset();
    if (listing) {
      setVehicleId(listing.vehicleId ?? "");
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
      setAcquisitionDate(businessToday(timeZone));
      setAcquisitionSource("");
      setAskingPrice("");
      setMinimumPrice("");
      setListingStatus(DEFAULT_LISTING_STATUS);
      setDescription("");
      setFeaturePoints("");
      setTaxGroupId("");
    }
  });

  const onSubmit = async () => {
    const features = featurePoints
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const data = form.check(vehicleSalesListingSchema, {
      vehicleId,
      acquisitionCost: numberOrUndefined(acquisitionCost),
      acquisitionDate: acquisitionDate || undefined,
      acquisitionSource: acquisitionSource || undefined,
      askingPrice: numberOrUndefined(askingPrice),
      minimumPrice: numberOrUndefined(minimumPrice),
      listingStatus,
      description: description.trim() || undefined,
      featurePoints: features.length > 0 ? features : undefined,
      taxGroupId: taxGroupId || null,
    });
    if (!data) return;
    await save(
      async (atVersion) => {
        const saved = await saveVehicleSalesListing(
          data,
          listing ? (atVersion != null ? { ...listing, version: atVersion } : listing) : undefined,
        );
        recordSavedToast("vehicle_sales_listing", { isNew: !listing, name: saved.publicId });
        return saved;
      },
      {
        silent: true,
        onSaved: (saved) => {
          onSaved?.(saved);
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  const sidecarActions: SidecarAction[] = [vehicle.quickAdd];

  return (
    <>
    <FormDialogShell showsMoney fields={form.fields} open={open} onClose={onClose} quickAdd={sidecarActions} size="3xl" title={dialogWording("vehicle_sales_listing", !isEdit).title}>
      <div>
        <FieldSection title={t("Listing")}>
          <div className="grid gap-4 grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <EntityPicker
              {...vehicle.picker}
              id={`${uid}-listing-vehicle`}
              name="vehicleId"
              label={t("Vehicle")}
              required
              error={form.errors.vehicleId}
              disabled={isEdit}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-listing-status`}>{t("Status")}</FieldLabel>
              <Select value={listingStatus} onValueChange={(value) => setListingStatus(value as ListingStatus)}>
                <SelectTrigger id={`${uid}-listing-status`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* Selling is its own action, Mark sold. */}
                  <SelectOptions
                    options={LISTING_STATUS.options(
                      statusesOutOfReach(LISTING_MACHINE, LISTING_STATUSES.values, listing?.listingStatus ?? null),
                    )}
                  />
                </SelectContent>
              </Select>
            </Field>
          </div>
        </FieldSection>

        <FieldSection title={t("Pricing")}>
          <FieldRow columns={3}>
            <Field>
              <FieldLabel htmlFor={`${uid}-listing-asking-price`}>{t("Asking price")}</FieldLabel>
              <MoneyInput
                id={`${uid}-listing-asking-price`}
                value={askingPrice}
                onChange={(event) => setAskingPrice(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-listing-minimum-price`}>{t("Minimum price")}</FieldLabel>
              <MoneyInput
                id={`${uid}-listing-minimum-price`}
                value={minimumPrice}
                onChange={(event) => setMinimumPrice(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-listing-tax-group`}>{t("Tax group")}</FieldLabel>
              <TaxGroupPicker id={`${uid}-listing-tax-group`} value={taxGroupId} onChange={setTaxGroupId} inheritLabel={t("Automatic")} />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Description")}>
          <Field>
            <FieldLabel htmlFor={`${uid}-listing-description`} className="sr-only">
              {t("Description")}
            </FieldLabel>
            <Textarea
              id={`${uid}-listing-description`}
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={MAX.description}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${uid}-listing-features`}>{t("Features (one per line)")}</FieldLabel>
            <Textarea
              id={`${uid}-listing-features`}
              rows={3}
              value={featurePoints}
              onChange={(event) => setFeaturePoints(event.target.value)}
              placeholder={`Bluetooth\n${t("Reverse camera")}\n${t("Lane assist")}`}
            />
          </Field>
        </FieldSection>

        <FieldSection title={t("Acquisition")}>
          <FieldRow columns={3}>
            <Field>
              <FieldLabel htmlFor={`${uid}-listing-acquisition-cost`}>{t("Acquisition cost")}</FieldLabel>
              <MoneyInput
                id={`${uid}-listing-acquisition-cost`}
                value={acquisitionCost}
                onChange={(event) => setAcquisitionCost(event.target.value)}
              />
            </Field>
            <DatePickerField
              label={t("Acquisition date")}
              value={acquisitionDate}
              onChange={setAcquisitionDate}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-listing-acquisition-source`}>{t("Acquisition source")}</FieldLabel>
              <Select
                none={t("None")}
                value={acquisitionSource}
                onValueChange={(value) => setAcquisitionSource(value as VehicleAcquisitionSource | "")}
              >
                <SelectTrigger id={`${uid}-listing-acquisition-source`}>
                  <SelectValue placeholder={t("None")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={ACQUISITION_SOURCE.options()} />
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>
        </FieldSection>

        <FormDialogFooter cancel="Cancel" busy={submitting}>
          <SaveButton isNew={!isEdit} onClick={() => void onSubmit()} loading={submitting}>
            {dialogWording("vehicle_sales_listing", !isEdit).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default VehicleSalesListingDialog;
