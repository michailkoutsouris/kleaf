import { useState, useId } from "react";

import { Button } from "@/components/ui/button";
import { type SidecarAction } from "@/components/ui/dialog-sidecar";
import { Field, FieldLabel, FieldSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { XIcon, FloppyDiskIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import type { Customer } from "@/lib/storage";
import {
  RENTAL_AGREEMENT_STATUS_VALUES,
  RENTAL_PAYMENT_STATUS_VALUES,
  rentalAgreementSchema,
  validateInput,
} from "@/lib/validation";
import {
  saveRentalAgreement,
  type RentalAgreementRecord,
  type RentalAgreementStatus,
  type RentalPaymentStatus,
  type VehicleRecord,
} from "@/lib/vehicles-storage";
import { EntityPicker } from "@/components/ui/entity-picker";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { useCustomerPicker } from "@/components/customers/customer-picker";
import { useVehiclePicker } from "@/components/vehicles/vehicle-picker";
import {
  RENTAL_PAYMENT_STATUS_LABELS,
  RENTAL_STATUS_LABELS,
} from "./vehicle-ui";
import { businessTodayDate, dateTimeValueOf, toDateValue } from "@/lib/formats";

interface RentalAgreementDialogProps {
  open: boolean;
  onClose: () => void;
  rental?: RentalAgreementRecord;
  vehicles: VehicleRecord[];
  customers: Customer[];
  onSaved?: (rental: RentalAgreementRecord) => void;
}

type RentalField = "vehicleId" | "customerId" | "expectedReturnAt";
const FIELD_IDS: Record<RentalField, string> = {
  vehicleId: "rental-vehicle",
  customerId: "rental-customer",
  expectedReturnAt: "rental-return-time",
};

function toNumberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const RentalAgreementDialog = ({ open, onClose, rental, vehicles, customers, onSaved }: RentalAgreementDialogProps) => {
  const uid = useId();
  const fields = useFieldRegistry();
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<RentalField, string>>>({});
  const clearError = (field: RentalField) =>
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  const isEdit = Boolean(rental);

  const [vehicleId, setVehicleId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [pickupAt, setPickupAt] = useState("");
  const [expectedReturnAt, setExpectedReturnAt] = useState("");
  const [pickupMileage, setPickupMileage] = useState("");
  const [dailyRate, setDailyRate] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<RentalPaymentStatus>("unpaid");
  const [agreementStatus, setAgreementStatus] = useState<RentalAgreementStatus>("reserved");
  const [pickupLocation, setPickupLocation] = useState("");
  const [returnLocation, setReturnLocation] = useState("");
  const [damageNotes, setDamageNotes] = useState("");
  const [notes, setNotes] = useState("");
  /** The agreement's own tax group; "" takes the customer's, else the business default. */
  const [taxGroupId, setTaxGroupId] = useState("");
  const { settings: taxSettings, groupLabel } = useTaxSettings();

  const vehicle = useVehiclePicker({
    value: vehicleId,
    onChange: (id) => {
      setVehicleId(id);
      clearError("vehicleId");
    },
    records: vehicles,
    ownership: "rental_fleet",
  });
  const customer = useCustomerPicker({
    value: customerId,
    onChange: (id) => {
      setCustomerId(id);
      clearError("customerId");
    },
    records: customers,
  });
  const allCustomers = customer.records;

  useFormFill(open, [rental], () => {
    setErrors({});
    if (rental) {
      setVehicleId(rental.vehiclePublicId ?? "");
      setCustomerId(rental.customerPublicId ?? "");
      setPickupAt(dateTimeValueOf(rental.pickupAt));
      setExpectedReturnAt(dateTimeValueOf(rental.expectedReturnAt));
      setPickupMileage(typeof rental.pickupMileage === "number" ? String(rental.pickupMileage) : "");
      setDailyRate(String(rental.dailyRate ?? 0));
      setDepositAmount(typeof rental.depositAmount === "number" ? String(rental.depositAmount) : "");
      setPaymentStatus(rental.paymentStatus);
      setAgreementStatus(rental.agreementStatus);
      setPickupLocation(rental.pickupLocation ?? "");
      setReturnLocation(rental.returnLocation ?? "");
      setDamageNotes(rental.damageNotes ?? "");
      setNotes(rental.notes ?? "");
      setTaxGroupId(rental.taxGroupId ?? "");
    } else {
      const start = businessTodayDate();
      const end = new Date(start);
      end.setDate(end.getDate() + 3);
      setVehicleId("");
      setCustomerId("");
      // A new rental runs three days, picked up and returned at ten.
      setPickupAt(`${toDateValue(start)}T10:00`);
      setExpectedReturnAt(`${toDateValue(end)}T10:00`);
      setPickupMileage("");
      setDailyRate("");
      setDepositAmount("");
      setPaymentStatus("unpaid");
      setAgreementStatus("reserved");
      setPickupLocation("");
      setReturnLocation("");
      setDamageNotes("");
      setNotes("");
      setTaxGroupId("");
    }
  });

  const onSubmit = async () => {
    const refused: Partial<Record<RentalField, string>> = {
      vehicleId: vehicleId ? undefined : t("Vehicle is required"),
      customerId: customerId ? undefined : t("Customer is required"),
      // Both are "YYYY-MM-DDTHH:mm", so they compare as text.
      expectedReturnAt:
        pickupAt && expectedReturnAt && expectedReturnAt <= pickupAt
          ? t("Expected return must be after pickup")
          : undefined,
    };
    setErrors(refused);
    const firstInvalid = (Object.keys(FIELD_IDS) as RentalField[]).find((field) => refused[field]);
    if (firstInvalid) {
      fields.focus(firstInvalid);
      return;
    }
    const validation = validateInput(rentalAgreementSchema, {
      vehicleId,
      customerId,
      pickupAt,
      expectedReturnAt,
      pickupMileage: toNumberOrUndefined(pickupMileage),
      dailyRate: Number(dailyRate),
      depositAmount: toNumberOrUndefined(depositAmount),
      paymentStatus,
      agreementStatus,
      pickupLocation: pickupLocation.trim() || undefined,
      returnLocation: returnLocation.trim() || undefined,
      damageNotes: damageNotes.trim() || undefined,
      notes: notes.trim() || undefined,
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
      // zod can't infer required fields under this project's non-strict TS
      // (strictNullChecks off makes every schema field look optional); the
      // schema itself guarantees the required shape at runtime.
      const saved = await saveRentalAgreement(validation.data as Parameters<typeof saveRentalAgreement>[0], {
        id: rental?.publicId,
      });
      toast({
        title: t("Changes saved"),
        description: t("Your updates have been saved."),
        actions: [toastLinks.vehicleTab("rentals")],
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : t("Failed to update item"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const sidecarActions: SidecarAction[] = [vehicle.quickAdd, customer.quickAdd];

  return (
    <FormDialogShell fields={fields} open={open} onClose={onClose} quickAdd={sidecarActions} size="3xl" title={isEdit ? t("Edit Rental") : t("Add Rental")}>
      <div>
        <FieldSection title={t("Rental")}>
          <div className="grid gap-4 grid-cols-2">
            <EntityPicker
              {...vehicle.picker}
              id={FIELD_IDS.vehicleId}
              name="vehicleId"
              label={t("Vehicle")}
              required
              error={errors.vehicleId}
              disabled={isEdit}
            />
            <EntityPicker
              {...customer.picker}
              id={FIELD_IDS.customerId}
              name="customerId"
              label={t("Customer")}
              required
              error={errors.customerId}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-status`}>{t("Status")}</FieldLabel>
              <Select
                value={agreementStatus}
                onValueChange={(value) => setAgreementStatus(value as RentalAgreementStatus)}
              >
                <SelectTrigger id={`${uid}-rental-status`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RENTAL_AGREEMENT_STATUS_VALUES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(RENTAL_STATUS_LABELS[value])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-payment-status`}>{t("Payment Status")}</FieldLabel>
              <Select value={paymentStatus} onValueChange={(value) => setPaymentStatus(value as RentalPaymentStatus)}>
                <SelectTrigger id={`${uid}-rental-payment-status`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RENTAL_PAYMENT_STATUS_VALUES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(RENTAL_PAYMENT_STATUS_LABELS[value])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
        </FieldSection>

        <FieldSection title={t("Schedule")}>
          <div className="grid gap-4 grid-cols-2">
            <DateTimePickerField label={t("Pickup")} required value={pickupAt} onChange={setPickupAt} />
            <DateTimePickerField
              id={FIELD_IDS.expectedReturnAt}
              name="expectedReturnAt"
              label={t("Expected Return")}
              required
              error={errors.expectedReturnAt}
              value={expectedReturnAt}
              onChange={(value) => {
                setExpectedReturnAt(value);
                clearError("expectedReturnAt");
              }}
            />
          </div>
          <Field className="max-w-[50%]">
            <FieldLabel htmlFor={`${uid}-rental-pickup-mileage`}>{t("Pickup Mileage")}</FieldLabel>
            <Input
              id={`${uid}-rental-pickup-mileage`}
              type="number"
              inputMode="numeric"
              value={pickupMileage}
              onChange={(event) => setPickupMileage(event.target.value)}
            />
          </Field>
        </FieldSection>

        <FieldSection title={t("Pricing")}>
          <div className="grid gap-4 grid-cols-3">
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-daily-rate`}>
                {t("Daily Rate")} <span className="kleaf-dialog-required">*</span>
              </FieldLabel>
              <MoneyInput
                id={`${uid}-rental-daily-rate`}
                currencyCode={currencyCode}
                min="0"
                step="0.01"
                value={dailyRate}
                onChange={(event) => setDailyRate(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-deposit`}>{t("Deposit")}</FieldLabel>
              <MoneyInput
                id={`${uid}-rental-deposit`}
                currencyCode={currencyCode}
                min="0"
                step="0.01"
                value={depositAmount}
                onChange={(event) => setDepositAmount(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-tax-group`}>{t("Tax group")}</FieldLabel>
              <TaxGroupSelect
                id={`${uid}-rental-tax-group`}
                value={taxGroupId}
                onChange={setTaxGroupId}
                inheritLabel={`${t("Automatic")}: ${groupLabel(
                  allCustomers.find((c) => c.id === customerId)?.tax_group_id || taxSettings.defaultTaxGroup || null,
                )}`}
              />
            </Field>
          </div>
        </FieldSection>

        <FieldSection title={t("Handover")}>
          <div className="grid gap-4 grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-pickup-location`}>{t("Pickup Location")}</FieldLabel>
              <Input
                id={`${uid}-rental-pickup-location`}
                value={pickupLocation}
                onChange={(event) => setPickupLocation(event.target.value)}
                maxLength={255}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-return-location`}>{t("Return Location")}</FieldLabel>
              <Input
                id={`${uid}-rental-return-location`}
                value={returnLocation}
                onChange={(event) => setReturnLocation(event.target.value)}
                maxLength={255}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor={`${uid}-rental-damage-notes`}>{t("Damage Notes")}</FieldLabel>
            <Textarea
              id={`${uid}-rental-damage-notes`}
              rows={3}
              value={damageNotes}
              onChange={(event) => setDamageNotes(event.target.value)}
              maxLength={2000}
            />
          </Field>
        </FieldSection>

        <FieldSection title={t("Notes")}>
          <Textarea
            aria-label={t("Notes")}
            rows={2}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </FieldSection>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button type="submit" onClick={() => void onSubmit()} loading={submitting}>
            {isEdit ? <FloppyDiskIcon /> : <PlusIcon />}
            {isEdit ? t("Update Rental") : t("Add Rental")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default RentalAgreementDialog;
