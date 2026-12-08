import { useEffect, useMemo, useState } from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
import VehicleDialog from "@/components/vehicles/VehicleDialog";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { DialogSidecarHost, type SidecarAction } from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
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
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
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
import { EntityPicker } from "./EntityPicker";
import {
  RENTAL_PAYMENT_STATUS_LABELS,
  RENTAL_STATUS_LABELS,
  TIME_SLOT_OPTIONS,
  combineDateTime,
  formatVehicleHeadline,
} from "./vehicle-ui";
import { formatISO } from "date-fns";
import { businessTodayDate } from "@/lib/formats";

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

function splitDateTime(value: string | undefined): {
  date: string;
  time: string;
} {
  if (!value) return { date: "", time: "" };
  const parts = value.split("T");
  return { date: parts[0] ?? "", time: (parts[1] ?? "").slice(0, 5) };
}

function toNumberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const RentalAgreementDialog = ({ open, onClose, rental, vehicles, customers, onSaved }: RentalAgreementDialogProps) => {
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<RentalField, string>>>({});
  const clearError = (field: RentalField) =>
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  const isEdit = Boolean(rental);

  const [vehicleId, setVehicleId] = useState("");
  const [customerId, setCustomerId] = useState("");
  // Customers created via the sidecar quick-add, merged into the renter picker.
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [extraVehicles, setExtraVehicles] = useState<VehicleRecord[]>([]);
  const [pickupDate, setPickupDate] = useState("");
  const [pickupTime, setPickupTime] = useState("10:00");
  const [returnDate, setReturnDate] = useState("");
  const [returnTime, setReturnTime] = useState("10:00");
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

  const fleetVehicles = useMemo(
    () =>
      [...vehicles, ...extraVehicles.filter((extra) => !vehicles.some((v) => v.publicId === extra.publicId))].filter(
        (vehicle) => vehicle.ownership === "rental_fleet",
      ),
    [vehicles, extraVehicles],
  );

  const vehicleOptions = useMemo(
    () =>
      fleetVehicles.map((vehicle) => ({
        value: vehicle.publicId,
        label: formatVehicleHeadline(vehicle) || vehicle.publicId,
        description: [vehicle.licensePlate, vehicle.vin].filter(Boolean).join(" · "),
        keywords: [vehicle.make, vehicle.model, vehicle.licensePlate ?? "", vehicle.vin ?? ""],
      })),
    [fleetVehicles],
  );

  const allCustomers = useMemo(
    () => [...customers, ...extraCustomers.filter((e) => !customers.some((c) => c.id === e.id))],
    [customers, extraCustomers],
  );

  const customerOptions = useMemo(
    () =>
      allCustomers.map((customer) => ({
        value: customer.id,
        label: customer.full_name,
        description: customer.phone ?? customer.email ?? "",
        keywords: [customer.full_name, customer.phone ?? "", customer.email ?? ""],
      })),
    [allCustomers],
  );

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (rental) {
      setVehicleId(rental.vehiclePublicId ?? "");
      setCustomerId(rental.customerPublicId ?? "");
      const pickup = splitDateTime(rental.pickupAt);
      setPickupDate(pickup.date);
      setPickupTime(pickup.time || "10:00");
      const ret = splitDateTime(rental.expectedReturnAt);
      setReturnDate(ret.date);
      setReturnTime(ret.time || "10:00");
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
      setPickupDate(formatISO(start, { representation: "date" }));
      setPickupTime("10:00");
      setReturnDate(formatISO(end, { representation: "date" }));
      setReturnTime("10:00");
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
  }, [open, rental]);

  const onSubmit = async () => {
    const pickupAt = combineDateTime(pickupDate, pickupTime);
    const expectedReturnAt = combineDateTime(returnDate, returnTime);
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
      document.getElementById(FIELD_IDS[firstInvalid])?.focus();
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

  const handleCustomerCreated = (created?: Customer) => {
    if (!created) return;
    setExtraCustomers((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
    setCustomerId(created.id);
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
          customers={allCustomers}
          defaultOwnership="rental_fleet"
          onSaved={(created) => {
            setExtraVehicles((prev) => (prev.some((v) => v.publicId === created.publicId) ? prev : [...prev, created]));
            setVehicleId(created.publicId);
            clearError("vehicleId");
            close();
          }}
        />
      ),
    },
    {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => <CustomerDialog open onClose={close} onUpdate={handleCustomerCreated} />,
    },
  ];

  const fieldError = (field: RentalField) =>
    errors[field] ? <FieldError id={`${FIELD_IDS[field]}-error`}>{errors[field]}</FieldError> : null;
  const errorProps = (field: RentalField) => ({
    invalid: Boolean(errors[field]),
    describedBy: errors[field] ? `${FIELD_IDS[field]}-error` : undefined,
  });
  const timeSelect = (
    id: string,
    value: string,
    onChange: (value: string) => void,
    error?: ReturnType<typeof errorProps>,
  ) => (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} aria-invalid={error?.invalid || undefined} aria-describedby={error?.describedBy}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TIME_SLOT_OPTIONS.map((slot) => (
          <SelectItem key={slot} value={slot}>
            {slot}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell contentClassName="max-w-3xl" title={isEdit ? t("Edit Rental") : t("Add Rental")}>
        {/* Not a <form>: inside one, a Radix Select mirrors itself in a native select and
            resets a value whose option has not loaded yet (the tax group). The footer's
            primary button saves; the shell sends Enter to it. */}
        <div>
          <FieldSection title={t("Rental")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={FIELD_IDS.vehicleId}>
                  {t("Vehicle")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  id={FIELD_IDS.vehicleId}
                  {...errorProps("vehicleId")}
                  options={vehicleOptions}
                  value={vehicleId || undefined}
                  onChange={(next) => {
                    setVehicleId(next ?? "");
                    clearError("vehicleId");
                  }}
                  placeholder={t("Pick a vehicle")}
                  searchPlaceholder={t("Search vehicles")}
                  emptyLabel={t("No vehicles found")}
                  allowClear={false}
                  disabled={isEdit}
                />
                {fieldError("vehicleId")}
              </Field>
              <Field>
                <FieldLabel htmlFor={FIELD_IDS.customerId}>
                  {t("Customer")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  id={FIELD_IDS.customerId}
                  {...errorProps("customerId")}
                  options={customerOptions}
                  value={customerId || undefined}
                  onChange={(next) => {
                    setCustomerId(next ?? "");
                    clearError("customerId");
                  }}
                  placeholder={t("Pick a customer")}
                  searchPlaceholder={t("Search customers")}
                  emptyLabel={t("No customers found")}
                  allowClear={false}
                />
                {fieldError("customerId")}
              </Field>
              <Field>
                <FieldLabel htmlFor="rental-status">{t("Status")}</FieldLabel>
                <Select
                  value={agreementStatus}
                  onValueChange={(value) => setAgreementStatus(value as RentalAgreementStatus)}
                >
                  <SelectTrigger id="rental-status">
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
                <FieldLabel htmlFor="rental-payment-status">{t("Payment Status")}</FieldLabel>
                <Select value={paymentStatus} onValueChange={(value) => setPaymentStatus(value as RentalPaymentStatus)}>
                  <SelectTrigger id="rental-payment-status">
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
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_8rem]">
              <DatePickerField
                valueType="string"
                label={t("Pickup")}
                value={pickupDate}
                onChange={setPickupDate}
                required
                placeholder={t("Pick a date")}
              />
              <Field>
                <FieldLabel htmlFor="rental-pickup-time">{t("Pickup Time")}</FieldLabel>
                {timeSelect("rental-pickup-time", pickupTime, setPickupTime)}
              </Field>
              <DatePickerField
                valueType="string"
                label={t("Expected Return")}
                value={returnDate}
                onChange={(value) => {
                  setReturnDate(value);
                  clearError("expectedReturnAt");
                }}
                required
                placeholder={t("Pick a date")}
              />
              <Field>
                <FieldLabel htmlFor={FIELD_IDS.expectedReturnAt}>{t("Return Time")}</FieldLabel>
                {timeSelect(
                  FIELD_IDS.expectedReturnAt,
                  returnTime,
                  (value) => {
                    setReturnTime(value);
                    clearError("expectedReturnAt");
                  },
                  errorProps("expectedReturnAt"),
                )}
              </Field>
              {errors.expectedReturnAt ? <div className="md:col-span-2">{fieldError("expectedReturnAt")}</div> : null}
            </div>
            <Field className="md:max-w-[50%]">
              <FieldLabel htmlFor="rental-pickup-mileage">{t("Pickup Mileage")}</FieldLabel>
              <Input
                id="rental-pickup-mileage"
                type="number"
                inputMode="numeric"
                value={pickupMileage}
                onChange={(event) => setPickupMileage(event.target.value)}
              />
            </Field>
          </FieldSection>

          <FieldSection title={t("Pricing")}>
            <div className="grid gap-4 md:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="rental-daily-rate">
                  {t("Daily Rate")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <MoneyInput
                  id="rental-daily-rate"
                  currencyCode={currencyCode}
                  min="0"
                  step="0.01"
                  value={dailyRate}
                  onChange={(event) => setDailyRate(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rental-deposit">{t("Deposit")}</FieldLabel>
                <MoneyInput
                  id="rental-deposit"
                  currencyCode={currencyCode}
                  min="0"
                  step="0.01"
                  value={depositAmount}
                  onChange={(event) => setDepositAmount(event.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rental-tax-group">{t("Tax group")}</FieldLabel>
                <TaxGroupSelect
                  id="rental-tax-group"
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
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="rental-pickup-location">{t("Pickup Location")}</FieldLabel>
                <Input
                  id="rental-pickup-location"
                  value={pickupLocation}
                  onChange={(event) => setPickupLocation(event.target.value)}
                  maxLength={255}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="rental-return-location">{t("Return Location")}</FieldLabel>
                <Input
                  id="rental-return-location"
                  value={returnLocation}
                  onChange={(event) => setReturnLocation(event.target.value)}
                  maxLength={255}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="rental-damage-notes">{t("Damage Notes")}</FieldLabel>
              <Textarea
                id="rental-damage-notes"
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
            <Button type="button" onClick={() => void onSubmit()} loading={submitting}>
              {isEdit ? <FloppyDiskIcon /> : <PlusIcon />}
              {isEdit ? t("Update Rental") : t("Add Rental")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default RentalAgreementDialog;
