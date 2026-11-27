import { useEffect, useMemo, useState } from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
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
import { Input } from "@/components/ui/input";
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
import {
  Car,
  CalendarGlyph,
  Wallet,
  TruckTrailer,
  X,
  Save,
  Plus,
} from "@/components/ui/phosphor-icons";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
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

const TIME_SLOT_OPTIONS: string[] = (() => {
  const slots: string[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    for (const minute of [0, 30]) {
      slots.push(
        `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      );
    }
  }
  return slots;
})();

function combineDateTime(date: string, time: string): string {
  if (!date) return "";
  const safeTime = time && /^\d{2}:\d{2}$/.test(time) ? time : "10:00";
  return `${date}T${safeTime}`;
}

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

const RentalAgreementDialog = ({
  open,
  onClose,
  rental,
  vehicles,
  customers,
  onSaved,
}: RentalAgreementDialogProps) => {
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const [submitting, setSubmitting] = useState(false);
  const isEdit = Boolean(rental);

  const [vehicleId, setVehicleId] = useState("");
  const [customerId, setCustomerId] = useState("");
  // Customers created via the sidecar quick-add, merged into the renter picker.
  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const [pickupDate, setPickupDate] = useState("");
  const [pickupTime, setPickupTime] = useState("10:00");
  const [returnDate, setReturnDate] = useState("");
  const [returnTime, setReturnTime] = useState("10:00");
  const [pickupMileage, setPickupMileage] = useState("");
  const [dailyRate, setDailyRate] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [paymentStatus, setPaymentStatus] =
    useState<RentalPaymentStatus>("unpaid");
  const [agreementStatus, setAgreementStatus] =
    useState<RentalAgreementStatus>("reserved");
  const [pickupLocation, setPickupLocation] = useState("");
  const [returnLocation, setReturnLocation] = useState("");
  const [damageNotes, setDamageNotes] = useState("");
  const [notes, setNotes] = useState("");
  /** The agreement's own tax group; "" takes the customer's, else the business default. */
  const [taxGroupId, setTaxGroupId] = useState("");
  const { settings: taxSettings, groupLabel } = useTaxSettings();

  const fleetVehicles = useMemo(
    () => vehicles.filter((vehicle) => vehicle.ownership === "rental_fleet"),
    [vehicles],
  );

  const vehicleOptions = useMemo(
    () =>
      fleetVehicles.map((vehicle) => ({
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
    [fleetVehicles],
  );

  const allCustomers = useMemo(
    () => [
      ...customers,
      ...extraCustomers.filter((e) => !customers.some((c) => c.id === e.id)),
    ],
    [customers, extraCustomers],
  );

  const customerOptions = useMemo(
    () =>
      allCustomers.map((customer) => ({
        value: customer.id,
        label: customer.full_name,
        description: customer.phone ?? customer.email ?? "",
        keywords: [
          customer.full_name,
          customer.phone ?? "",
          customer.email ?? "",
        ],
      })),
    [allCustomers],
  );

  useEffect(() => {
    if (!open) return;
    if (rental) {
      setVehicleId(rental.vehiclePublicId ?? "");
      setCustomerId(rental.customerPublicId ?? "");
      const pickup = splitDateTime(rental.pickupAt);
      setPickupDate(pickup.date);
      setPickupTime(pickup.time || "10:00");
      const ret = splitDateTime(rental.expectedReturnAt);
      setReturnDate(ret.date);
      setReturnTime(ret.time || "10:00");
      setPickupMileage(
        typeof rental.pickupMileage === "number"
          ? String(rental.pickupMileage)
          : "",
      );
      setDailyRate(String(rental.dailyRate ?? 0));
      setDepositAmount(
        typeof rental.depositAmount === "number"
          ? String(rental.depositAmount)
          : "",
      );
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

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const pickupAt = combineDateTime(pickupDate, pickupTime);
    const expectedReturnAt = combineDateTime(returnDate, returnTime);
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

  const handleCustomerCreated = (created?: Customer) => {
    if (!created) return;
    setExtraCustomers((prev) =>
      prev.some((c) => c.id === created.id) ? prev : [...prev, created],
    );
    setCustomerId(created.id);
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => (
        <CustomerDialog open onClose={close} onUpdate={handleCustomerCreated} />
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
        title={isEdit ? t("Edit Rental") : t("Add Rental")}
      >
        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <TabbedFormShell
            defaultValue="vehicle"
            listClassName="grid w-full flex-shrink-0 grid-cols-2 sm:grid-cols-4"
            triggers={
              <>
                <TabsTrigger value="vehicle">
                  <Car />
                  {t("Vehicle")}
                </TabsTrigger>
                <TabsTrigger value="schedule">
                  <CalendarGlyph />
                  {t("Schedule")}
                </TabsTrigger>
                <TabsTrigger value="pricing">
                  <Wallet />
                  {t("Pricing")}
                </TabsTrigger>
                <TabsTrigger value="logistics">
                  <TruckTrailer />
                  {t("Pickup")} / {t("Return")}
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
              <Field>
                <FieldLabel>
                  {t("Customer")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <EntityPicker
                  options={customerOptions}
                  value={customerId || undefined}
                  onChange={(next) => setCustomerId(next ?? "")}
                  placeholder={t("Pick a customer")}
                  searchPlaceholder={t("Search customers")}
                  emptyLabel={t("No customers found")}
                  allowClear={false}
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>{t("Status")}</FieldLabel>
                  <Select
                    value={agreementStatus}
                    onValueChange={(value) =>
                      setAgreementStatus(value as RentalAgreementStatus)
                    }
                  >
                    <SelectTrigger>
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
                  <FieldLabel>{t("Payment Status")}</FieldLabel>
                  <Select
                    value={paymentStatus}
                    onValueChange={(value) =>
                      setPaymentStatus(value as RentalPaymentStatus)
                    }
                  >
                    <SelectTrigger>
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
              <Field>
                <FieldLabel>{t("Notes")}</FieldLabel>
                <Textarea
                  rows={3}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </Field>
            </TabbedFormContent>

            <TabbedFormContent value="schedule" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <DatePickerField
                  valueType="string"
                  label={t("Pickup")}
                  value={pickupDate}
                  onChange={setPickupDate}
                  required
                  placeholder={t("Pick a date")}
                />
                <Field>
                  <FieldLabel>{t("Pickup Time")}</FieldLabel>
                  <Select value={pickupTime} onValueChange={setPickupTime}>
                    <SelectTrigger>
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
                </Field>
                <DatePickerField
                  valueType="string"
                  label={t("Expected Return")}
                  value={returnDate}
                  onChange={setReturnDate}
                  required
                  placeholder={t("Pick a date")}
                />
                <Field>
                  <FieldLabel>{t("Return")}</FieldLabel>
                  <Select value={returnTime} onValueChange={setReturnTime}>
                    <SelectTrigger>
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
                </Field>
              </div>
              <Field>
                <FieldLabel>{t("Pickup Mileage")}</FieldLabel>
                <Input
                  type="number"
                  inputMode="numeric"
                  value={pickupMileage}
                  onChange={(event) => setPickupMileage(event.target.value)}
                />
              </Field>
            </TabbedFormContent>

            <TabbedFormContent value="pricing" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>
                    {t("Daily Rate")}{" "}
                    <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <MoneyInput
                    currencyCode={currencyCode}
                    min="0"
                    step="0.01"
                    value={dailyRate}
                    onChange={(event) => setDailyRate(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel>{t("Deposit")}</FieldLabel>
                  <MoneyInput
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
            </TabbedFormContent>

            <TabbedFormContent value="logistics" className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel>{t("Pickup Location")}</FieldLabel>
                  <Input
                    value={pickupLocation}
                    onChange={(event) => setPickupLocation(event.target.value)}
                    maxLength={255}
                  />
                </Field>
                <Field>
                  <FieldLabel>{t("Return Location")}</FieldLabel>
                  <Input
                    value={returnLocation}
                    onChange={(event) => setReturnLocation(event.target.value)}
                    maxLength={255}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel>{t("Damage Notes")}</FieldLabel>
                <Textarea
                  rows={4}
                  value={damageNotes}
                  onChange={(event) => setDamageNotes(event.target.value)}
                  maxLength={2000}
                />
              </Field>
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
                  ? t("Update Rental")
                  : t("Add Rental")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default RentalAgreementDialog;
