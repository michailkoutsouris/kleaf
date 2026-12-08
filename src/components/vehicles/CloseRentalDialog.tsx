import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel, FieldSection } from "@/components/ui/field";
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
import { Textarea } from "@/components/ui/textarea";
import { XIcon, CheckIcon, EyeIcon } from "@/components/ui/phosphor-icons";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { getLanguage, t } from "@/lib/i18n";
import {
  createVehicleRentalInvoice,
  type InvoiceLanguage,
  type InvoiceRecord,
} from "@/lib/invoices-storage";
import { rentalAgreementCloseSchema, validateInput } from "@/lib/validation";
import {
  type CustomerSalePaymentMethod,
  type RentalAgreementRecord,
} from "@/lib/vehicles-storage";
import { businessToday } from "@/lib/formats";
import { DOCUMENT_LANGUAGE_OPTIONS } from "@/lib/invoice-format";
import { TIME_SLOT_OPTIONS, combineDateTime } from "./vehicle-ui";


interface CloseRentalDialogProps {
  open: boolean;
  onClose: () => void;
  rental: RentalAgreementRecord | null;
  onClosed?: () => void;
}

function toNumberOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const CloseRentalDialog = ({
  open,
  onClose,
  rental,
  onClosed,
}: CloseRentalDialogProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const [submitting, setSubmitting] = useState(false);
  const [createdInvoice, setCreatedInvoice] = useState<InvoiceRecord | null>(
    null,
  );
  const [returnDate, setReturnDate] = useState("");
  const [returnTime, setReturnTime] = useState("10:00");
  const [returnMileage, setReturnMileage] = useState("");
  const [finalAmount, setFinalAmount] = useState("");
  const [damageNotes, setDamageNotes] = useState("");
  const [paymentMethod, setPaymentMethod] =
    useState<CustomerSalePaymentMethod>("card");
  const [language, setLanguage] = useState<InvoiceLanguage>("el");
  const [invoiceNotes, setInvoiceNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setReturnDate(businessToday());
    setReturnTime("10:00");
    setReturnMileage("");
    setFinalAmount(
      typeof rental?.totalAmount === "number"
        ? String(rental.totalAmount)
        : "",
    );
    setDamageNotes(rental?.damageNotes ?? "");
    setPaymentMethod("card");
    setLanguage(getLanguage());
    setInvoiceNotes("");
    setCreatedInvoice(null);
  }, [open, rental]);

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!rental) return;
    const actualReturnAt = combineDateTime(returnDate, returnTime);
    const validation = validateInput(rentalAgreementCloseSchema, {
      actualReturnAt,
      returnMileage: toNumberOrUndefined(returnMileage),
      finalAmount: toNumberOrUndefined(finalAmount),
      damageNotes: damageNotes.trim() || undefined,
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
      const invoice = await createVehicleRentalInvoice(rental.publicId, {
        actualReturnAt: validation.data.actualReturnAt,
        returnMileage: validation.data.returnMileage,
        finalAmount: validation.data.finalAmount,
        damageNotes: validation.data.damageNotes,
        paymentMethod,
        language,
        issueDate: validation.data.actualReturnAt.split("T")[0],
        notes: invoiceNotes.trim() || undefined,
      });
      setCreatedInvoice(invoice);
      toast({
        title: t("Invoice created"),
        description: t("The invoice has been created successfully."),
        actions: [toastLinks.invoice(invoice.publicId)],
      });
      onClosed?.();
    } catch (error) {
      toast({
        title: t("Couldn't create invoice"),
        description:
          error instanceof Error ? error.message : t("Failed to create invoice."),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleViewInvoice = () => {
    if (!createdInvoice) return;
    navigate(`/operations/invoicing?invoice=${createdInvoice.publicId}`);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <FormDialogShell
        title={createdInvoice ? t("Invoice created") : t("Send for invoicing")}
        description={createdInvoice ? t("The invoice is ready for preview and download.") : undefined}
        contentClassName={createdInvoice ? "sm:max-w-4xl" : "sm:max-w-3xl"}
        bodyClassName={createdInvoice ? "gap-4" : undefined}
        scrollBody={!createdInvoice}
      >
        {createdInvoice ? (
          <>
            <InvoicePreview invoice={createdInvoice} scale="compact" />
            <FormDialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                <XIcon />
                {t("Close")}
              </Button>
              <Button type="button" onClick={handleViewInvoice}>
                <EyeIcon />
                {t("View invoice")}
              </Button>
            </FormDialogFooter>
          </>
        ) : (
          <form onSubmit={onSubmit} noValidate>
            <FieldSection title={t("Return")}>
              <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1fr)]">
                <DatePickerField
                  valueType="string"
                  label={t("Actual Return")}
                  value={returnDate}
                  onChange={setReturnDate}
                  required
                  placeholder={t("Pick a date")}
                />
                <Field>
                  <FieldLabel htmlFor="close-rental-time">{t("Return Time")}</FieldLabel>
                  <Select value={returnTime} onValueChange={setReturnTime}>
                    <SelectTrigger id="close-rental-time">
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
                <Field>
                  <FieldLabel htmlFor="close-rental-mileage">{t("Return Mileage")}</FieldLabel>
                  <Input
                    id="close-rental-mileage"
                    type="number"
                    inputMode="numeric"
                    value={returnMileage}
                    onChange={(event) => setReturnMileage(event.target.value)}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="close-rental-damage">{t("Damage Notes")}</FieldLabel>
                <Textarea
                  id="close-rental-damage"
                  rows={2}
                  value={damageNotes}
                  onChange={(event) => setDamageNotes(event.target.value)}
                  maxLength={2000}
                />
              </Field>
            </FieldSection>

            <FieldSection title={t("Invoice")}>
              <div className="grid gap-4 md:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="close-rental-amount">{t("Total Amount")}</FieldLabel>
                  <MoneyInput
                    id="close-rental-amount"
                    currencyCode={currencyCode}
                    min="0"
                    step="0.01"
                    value={finalAmount}
                    onChange={(event) => setFinalAmount(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="close-rental-payment">{t("Payment Method")}</FieldLabel>
                  <Select value={paymentMethod} onValueChange={(value) => setPaymentMethod(value as CustomerSalePaymentMethod)}>
                    <SelectTrigger id="close-rental-payment">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="cash">{t("Cash")}</SelectItem>
                      <SelectItem value="card">{t("Card")}</SelectItem>
                      <SelectItem value="transfer">{t("Transfer")}</SelectItem>
                      <SelectItem value="other">{t("Other")}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="close-rental-language">{t("Invoice language")}</FieldLabel>
                  <Select value={language} onValueChange={(value) => setLanguage(value as InvoiceLanguage)}>
                    <SelectTrigger id="close-rental-language">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DOCUMENT_LANGUAGE_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="close-rental-notes">{t("Invoice notes")}</FieldLabel>
                <Textarea
                  id="close-rental-notes"
                  rows={2}
                  value={invoiceNotes}
                  onChange={(event) => setInvoiceNotes(event.target.value)}
                  maxLength={2000}
                />
              </Field>
            </FieldSection>

            <FormDialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                <XIcon />
                {t("Cancel")}
              </Button>
              <Button type="submit" loading={submitting}>
                <CheckIcon />
                {t("Create Invoice")}
              </Button>
            </FormDialogFooter>
          </form>
        )}
      </FormDialogShell>
    </Dialog>
  );
};

export default CloseRentalDialog;
