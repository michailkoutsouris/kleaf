import { useState, useId } from "react";

import { type SidecarAction } from "@/components/ui/dialog-sidecar";
import { filesSidecarAction } from "@/components/files/RecordFiles";
import { Field, FieldLabel, FieldRow, FieldSection, FieldWarning, NotesSection, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input, NumberInput } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { labelValue, t } from "@/lib/i18n";
import { maxLengths } from "@/lib/validation";
import { rentalAgreementSchema } from "./form-schemas";
import { saveRentalAgreement, type RentalAgreementRecord } from "./vehicles-storage";
import { EntityPicker } from "@/components/ui/entity-picker";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { useCustomerPicker } from "@/features/customers/customer-picker";
import { useVehiclePicker } from "./vehicle-picker";
import { vehicleClashText } from "./vehicle-clashes";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { rentalClashes } from "@/shared/double-bookings";
import {
  RENTAL_PAYMENT_STATUS,
  RENTAL_STATUS,
} from "./vehicle-ui";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday, businessTodayDate, dateTimeValueOf, numberOrUndefined, toDateValue } from "@/lib/formats";
import { statusesOutOfReach } from "@/shared/vocabulary";
import {
  DEFAULT_RENTAL_PAYMENT_STATUS,
  DEFAULT_RENTAL_STATUS,
  RENTAL_MACHINE,
  RENTAL_STATUSES,
  type RentalPaymentStatus,
  type RentalStatus,
} from "@/shared/vocabularies";
import { useSave } from "@/hooks/use-save";
import { RENTAL_DEFAULT_TIME } from "@/shared/calendar";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(rentalAgreementSchema);

interface RentalAgreementDialogProps {
  open: boolean;
  onClose: () => void;
  rental?: RentalAgreementRecord;
  onSaved?: (rental: RentalAgreementRecord) => void;
}

type RentalField = "vehicleId" | "customerId" | "expectedReturnAt";

const RentalAgreementDialog = ({ open, onClose, rental, onSaved }: RentalAgreementDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  const form = useFormErrors<RentalField>();
  const { fields, errors } = form;
  const { saving: submitting, save, conflictDialog } = useSave();
  const isEdit = Boolean(rental);

  const [vehicleId, setVehicleId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [pickupAt, setPickupAt] = useState("");
  const [expectedReturnAt, setExpectedReturnAt] = useState("");
  const [pickupMileage, setPickupMileage] = useState("");
  const [dailyRate, setDailyRate] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [paymentStatus, setPaymentStatus] = useState<RentalPaymentStatus>(DEFAULT_RENTAL_PAYMENT_STATUS);
  const [agreementStatus, setAgreementStatus] = useState<RentalStatus>(DEFAULT_RENTAL_STATUS);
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
      form.clear("vehicleId");
    },
    ownership: "rental_fleet",
  });
  const customer = useCustomerPicker({
    value: customerId,
    onChange: (id) => {
      setCustomerId(id);
      form.clear("customerId");
    },
  });
  const allCustomers = customer.records;

  // Not read while it saves: the rental just saved would show as a clash with itself.
  const reads = { enabled: open && !submitting };
  const { data: rentals } = useRpcQuery(api.rentalAgreements.listRentalAgreements, {}, reads);
  const { data: orders } = useRpcQuery(api.repairOrders.listRepairOrders, {}, reads);
  const today = businessToday(timeZone);
  const clash = vehicleClashText(
    rentalClashes({ publicId: rental?.publicId, vehicleId, agreementStatus, pickupAt, expectedReturnAt }, { rentals: rentals ?? [], orders: orders ?? [] }, today),
    allCustomers,
    today,
  );
  const clashId = `${uid}-rental-clash`;

  useFormFill(open, [rental], () => {
    form.reset();
    if (rental) {
      setVehicleId(rental.vehicleId ?? "");
      setCustomerId(rental.customerId ?? "");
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
      const start = businessTodayDate(timeZone);
      const end = new Date(start);
      end.setDate(end.getDate() + 3);
      setVehicleId("");
      setCustomerId("");
      // A new rental runs three days.
      setPickupAt(`${toDateValue(start)}T${RENTAL_DEFAULT_TIME}`);
      setExpectedReturnAt(`${toDateValue(end)}T${RENTAL_DEFAULT_TIME}`);
      setPickupMileage("");
      setDailyRate("");
      setDepositAmount("");
      setPaymentStatus(DEFAULT_RENTAL_PAYMENT_STATUS);
      setAgreementStatus(DEFAULT_RENTAL_STATUS);
      setPickupLocation("");
      setReturnLocation("");
      setDamageNotes("");
      setNotes("");
      setTaxGroupId("");
    }
  });

  const onSubmit = async () => {
    const data = form.check(rentalAgreementSchema, {
      vehicleId,
      customerId,
      pickupAt,
      expectedReturnAt,
      pickupMileage: numberOrUndefined(pickupMileage),
      dailyRate: Number(dailyRate),
      depositAmount: numberOrUndefined(depositAmount),
      paymentStatus,
      agreementStatus,
      pickupLocation: pickupLocation.trim() || undefined,
      returnLocation: returnLocation.trim() || undefined,
      damageNotes: damageNotes.trim() || undefined,
      notes: notes.trim() || undefined,
      taxGroupId: taxGroupId || null,
    });
    if (!data) return;
    await save(
      async (atVersion) => {
        const saved = await saveRentalAgreement(
          data,
          rental ? (atVersion != null ? { ...rental, version: atVersion } : rental) : undefined,
        );
        recordSavedToast("rental_agreement", { isNew: !rental, name: saved.publicId });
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

  const sidecarActions: SidecarAction[] = [...filesSidecarAction(rental?.publicId), vehicle.quickAdd, customer.quickAdd];

  return (
    <>
    <FormDialogShell showsMoney fields={fields} open={open} onClose={onClose} quickAdd={sidecarActions} size="3xl" title={dialogWording("rental_agreement", !isEdit).title}>
      <div>
        <FieldSection title={t("Rental")}>
          <FieldRow>
            <EntityPicker
              {...vehicle.picker}
              id={`${uid}-rental-vehicle`}
              name="vehicleId"
              label={t("Vehicle")}
              required
              error={errors.vehicleId}
              disabled={isEdit}
            />
            <EntityPicker
              {...customer.picker}
              id={`${uid}-rental-customer`}
              name="customerId"
              label={t("Customer")}
              required
              error={errors.customerId}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-status`}>{t("Status")}</FieldLabel>
              <Select
                value={agreementStatus}
                onValueChange={(value) => setAgreementStatus(value as RentalStatus)}
              >
                <SelectTrigger id={`${uid}-rental-status`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* Returning a rental is its own action, Close rental. */}
                  <SelectOptions
                    options={RENTAL_STATUS.options(
                      statusesOutOfReach(RENTAL_MACHINE, RENTAL_STATUSES.values, rental?.agreementStatus ?? null),
                    )}
                  />
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-payment-status`}>{t("Payment status")}</FieldLabel>
              <Select value={paymentStatus} onValueChange={(value) => setPaymentStatus(value as RentalPaymentStatus)}>
                <SelectTrigger id={`${uid}-rental-payment-status`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={RENTAL_PAYMENT_STATUS.options()} />
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Schedule")}>
          <FieldRow>
            <DateTimePickerField
              label={t("Pickup")}
              required
              value={pickupAt}
              onChange={setPickupAt}
              aria-describedby={clash ? clashId : undefined}
            />
            <DateTimePickerField
              id={`${uid}-rental-return-time`}
              name="expectedReturnAt"
              label={t("Expected return")}
              required
              error={errors.expectedReturnAt}
              value={expectedReturnAt}
              onChange={(value) => {
                setExpectedReturnAt(value);
                form.clear("expectedReturnAt");
              }}
              aria-describedby={clash ? clashId : undefined}
            />
          </FieldRow>
          {clash ? <FieldWarning id={clashId} role="status">{clash}</FieldWarning> : null}
          <Field className="max-w-[50%]">
            <FieldLabel htmlFor={`${uid}-rental-pickup-mileage`}>{t("Pickup mileage")}</FieldLabel>
            <NumberInput
              id={`${uid}-rental-pickup-mileage`}
              inputMode="numeric"
              value={pickupMileage}
              onChange={(event) => setPickupMileage(event.target.value)}
            />
          </Field>
        </FieldSection>

        <FieldSection title={t("Pricing")}>
          <FieldRow columns={3}>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-daily-rate`} required>
                {t("Daily rate")}
              </FieldLabel>
              <MoneyInput
                id={`${uid}-rental-daily-rate`}
                value={dailyRate}
                onChange={(event) => setDailyRate(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-deposit`}>{t("Deposit")}</FieldLabel>
              <MoneyInput
                id={`${uid}-rental-deposit`}
                value={depositAmount}
                onChange={(event) => setDepositAmount(event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-tax-group`}>{t("Tax group")}</FieldLabel>
              <TaxGroupPicker
                id={`${uid}-rental-tax-group`}
                value={taxGroupId}
                onChange={setTaxGroupId}
                inheritLabel={labelValue(
                  t("Automatic"),
                  groupLabel(allCustomers.find((c) => c.id === customerId)?.taxGroupId || taxSettings.defaultTaxGroup || null),
                )}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Handover")}>
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-pickup-location`}>{t("Pickup location")}</FieldLabel>
              <Input
                id={`${uid}-rental-pickup-location`}
                value={pickupLocation}
                onChange={(event) => setPickupLocation(event.target.value)}
                maxLength={MAX.pickupLocation}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-rental-return-location`}>{t("Return location")}</FieldLabel>
              <Input
                id={`${uid}-rental-return-location`}
                value={returnLocation}
                onChange={(event) => setReturnLocation(event.target.value)}
                maxLength={MAX.returnLocation}
              />
            </Field>
          </FieldRow>
          <Field>
            <FieldLabel htmlFor={`${uid}-rental-damage-notes`}>{t("Damage notes")}</FieldLabel>
            <Textarea
              id={`${uid}-rental-damage-notes`}
              rows={3}
              value={damageNotes}
              onChange={(event) => setDamageNotes(event.target.value)}
              maxLength={MAX.damageNotes}
            />
          </Field>
        </FieldSection>

        <NotesSection value={notes} onChange={setNotes} />

        <FormDialogFooter cancel="Cancel" busy={submitting}>
          <SaveButton isNew={!isEdit} onClick={() => void onSubmit()} loading={submitting}>
            {dialogWording("rental_agreement", !isEdit).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default RentalAgreementDialog;
