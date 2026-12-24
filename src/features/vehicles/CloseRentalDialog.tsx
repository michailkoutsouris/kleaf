// Closing a rental invoices it: the return (when, mileage, damage) and the
// final amount, asked inside the one invoicing flow (InvoiceDraftDialog).
import { useId, useState } from "react";

import InvoiceDraftDialog from "@/features/invoicing/InvoiceDraftDialog";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldHint, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday, formatMoney, numberOrUndefined } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { createVehicleRentalInvoice } from "@/features/invoicing/invoices-storage";
import { maxLengths } from "@/lib/validation";
import { rentalAgreementCloseSchema } from "./form-schemas";
import { useFormErrors } from "@/hooks/use-form-errors";
import type { RentalAgreementRecord } from "./vehicles-storage";
import { SOURCE_PAYMENT_METHOD } from "@/shared/business-documents";
import { rentalDays } from "@/shared/business-dates";
import { RENTAL_DEFAULT_TIME } from "@/shared/calendar";

const MAX = maxLengths(rentalAgreementCloseSchema);

interface CloseRentalDialogProps {
  open: boolean;
  onClose: () => void;
  rental: RentalAgreementRecord | null;
}

const CloseRentalDialog = ({ open, onClose, rental }: CloseRentalDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  const [actualReturnAt, setActualReturnAt] = useState("");
  const [returnMileage, setReturnMileage] = useState("");
  const [finalAmount, setFinalAmount] = useState("");
  const [damageNotes, setDamageNotes] = useState("");
  // No field here shows a refusal: what the schema refuses is said in a toast.
  const form = useFormErrors();

  useFormFill(open, [rental], () => {
    setActualReturnAt(`${businessToday(timeZone)}T${RENTAL_DEFAULT_TIME}`);
    setReturnMileage("");
    // The total stored at pickup is for the expected return: a late return would be charged too little.
    setFinalAmount("");
    setDamageNotes(rental?.damageNotes ?? "");
  });

  const daysAmount = rental && actualReturnAt ? rentalDays(rental.pickupAt, actualReturnAt) * (rental.dailyRate ?? 0) : 0;

  return (
    <InvoiceDraftDialog
      open={open}
      onClose={onClose}
      title={t("Close rental")}
      issueDate={actualReturnAt.split("T")[0]}
      paymentMethod={SOURCE_PAYMENT_METHOD.vehicle_rental}
      customerId={rental?.customerId}
      onConfirm={async (values) => {
        if (!rental) return null;
        const data = form.check(rentalAgreementCloseSchema, {
          actualReturnAt,
          returnMileage: numberOrUndefined(returnMileage),
          finalAmount: numberOrUndefined(finalAmount),
          damageNotes: damageNotes.trim() || undefined,
        });
        if (!data) return null;
        // Left out, the rental would keep the notes emptied here.
        return createVehicleRentalInvoice(rental.publicId, rental.version, { ...values, ...data, damageNotes: data.damageNotes ?? null });
      }}
    >
      <FieldSection title={t("Return")}>
        <FieldRow columns={3}>
          <DateTimePickerField label={t("Actual return")} required value={actualReturnAt} onChange={setActualReturnAt} />
          <Field>
            <FieldLabel htmlFor={`${uid}-mileage`}>{t("Return mileage")}</FieldLabel>
            <NumberInput
              id={`${uid}-mileage`}
              inputMode="numeric"
              value={returnMileage}
              onChange={(event) => setReturnMileage(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${uid}-amount`}>{t("Total amount")}</FieldLabel>
            <MoneyInput
              id={`${uid}-amount`}
              currencyCode={rental?.currency}
              value={finalAmount}
              onChange={(event) => setFinalAmount(event.target.value)}
            />
            <FieldHint>
              {t("Leave empty to charge the days until the return at the daily rate: {{amount}}", {
                amount: formatMoney(daysAmount, rental?.currency),
              })}
            </FieldHint>
          </Field>
        </FieldRow>
        <Field>
          <FieldLabel htmlFor={`${uid}-damage`}>{t("Damage notes")}</FieldLabel>
          <Textarea id={`${uid}-damage`} rows={2} value={damageNotes} onChange={(event) => setDamageNotes(event.target.value)} maxLength={MAX.damageNotes} />
        </Field>
      </FieldSection>
    </InvoiceDraftDialog>
  );
};

export default CloseRentalDialog;
