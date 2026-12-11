// Closing a rental invoices it: the return (when, mileage, damage) and the
// final amount, asked inside the one invoicing flow (InvoiceDraftDialog).
import { useId, useState } from "react";

import InvoiceDraftDialog from "@/components/invoicing/InvoiceDraftDialog";
import { DateTimePickerField } from "@/components/ui/datetime-picker-field";
import { Field, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { NOTES_MAX } from "@/shared/field-limits";
import { NumberInput } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { toast } from "@/lib/toast";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { createVehicleRentalInvoice } from "@/lib/invoices-storage";
import { rentalAgreementCloseSchema, validateInput } from "@/lib/validation";
import type { RentalAgreementRecord } from "@/lib/vehicles-storage";
import { SOURCE_PAYMENT_METHOD } from "@/shared/business-documents";

interface CloseRentalDialogProps {
  open: boolean;
  onClose: () => void;
  rental: RentalAgreementRecord | null;
}

function toNumberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const CloseRentalDialog = ({ open, onClose, rental }: CloseRentalDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  const { currencyCode } = useOrganizationCurrency();
  const [actualReturnAt, setActualReturnAt] = useState("");
  const [returnMileage, setReturnMileage] = useState("");
  const [finalAmount, setFinalAmount] = useState("");
  const [damageNotes, setDamageNotes] = useState("");

  useFormFill(open, [rental], () => {
    setActualReturnAt(`${businessToday(timeZone)}T10:00`);
    setReturnMileage("");
    setFinalAmount(typeof rental?.totalAmount === "number" ? String(rental.totalAmount) : "");
    setDamageNotes(rental?.damageNotes ?? "");
  });

  return (
    <InvoiceDraftDialog
      open={open}
      onClose={onClose}
      title={t("Close rental")}
      issueDate={actualReturnAt.split("T")[0]}
      paymentMethod={SOURCE_PAYMENT_METHOD.vehicle_rental}
      onConfirm={async (values) => {
        if (!rental) return null;
        const validation = validateInput(rentalAgreementCloseSchema, {
          actualReturnAt,
          returnMileage: toNumberOrUndefined(returnMileage),
          finalAmount: toNumberOrUndefined(finalAmount),
          damageNotes: damageNotes.trim() || undefined,
        });
        if (!validation.success || !validation.data) {
          toast({ title: t("Couldn't save changes"), description: validation.error, variant: "destructive" });
          return null;
        }
        return createVehicleRentalInvoice(rental.publicId, { ...values, ...validation.data });
      }}
    >
      <FieldSection title={t("Return")}>
        <FieldRow columns={3}>
          <DateTimePickerField label={t("Actual Return")} required value={actualReturnAt} onChange={setActualReturnAt} />
          <Field>
            <FieldLabel htmlFor={`${uid}-mileage`}>{t("Return Mileage")}</FieldLabel>
            <NumberInput
              id={`${uid}-mileage`}
              inputMode="numeric"
              value={returnMileage}
              onChange={(event) => setReturnMileage(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${uid}-amount`}>{t("Total Amount")}</FieldLabel>
            <MoneyInput
              id={`${uid}-amount`}
              currencyCode={currencyCode}
              min="0"
              step="0.01"
              value={finalAmount}
              onChange={(event) => setFinalAmount(event.target.value)}
            />
          </Field>
        </FieldRow>
        <Field>
          <FieldLabel htmlFor={`${uid}-damage`}>{t("Damage Notes")}</FieldLabel>
          <Textarea id={`${uid}-damage`} rows={2} value={damageNotes} onChange={(event) => setDamageNotes(event.target.value)} maxLength={NOTES_MAX} />
        </Field>
      </FieldSection>
    </InvoiceDraftDialog>
  );
};

export default CloseRentalDialog;
