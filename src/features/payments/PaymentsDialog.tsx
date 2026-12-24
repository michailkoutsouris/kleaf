import { useId, useState, type FormEvent, type ReactElement } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { DatePickerField } from "@/components/ui/date-picker-field";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { Input } from "@/components/ui/input";
import { LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { MoneyInput } from "@/components/ui/money-input";
import { PencilIcon, TrashIcon, WalletIcon } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useBusiness } from "@/context/BusinessContext";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useRowDelete } from "@/hooks/use-row-delete";
import { useSave } from "@/hooks/use-save";
import { afterBusinessToday, businessToday, formatDate, formatMoney } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { PAYMENT_METHOD } from "@/lib/payment-vocabularies";
import { recordSavedToast } from "@/lib/record-toasts";
import { RECORD_WORDING } from "@/lib/record-wording";
import { maxLengths } from "@/lib/validation";
import { roundMoney } from "@/shared/rounding";
import type { PaymentMethod } from "@/shared/vocabularies";
import { paymentSchema } from "./form-schemas";
import { PaymentList } from "./PaymentList";
import { deletePayment, recordPayment, usePaidRecord, type OnPaid, type PaidRecord, type Payment } from "./payments-storage";

const MAX = maxLengths(paymentSchema);

/** What a new payment is made by when nothing else says so: the till for a sale, the bank for a bill. */
const usualMethod = (record: PaidRecord): PaymentMethod => record.paymentMethod ?? (record.kind === "customer_sale" ? "cash" : "transfer");

interface PaymentsDialogProps {
  open: boolean;
  onClose: () => void;
  record: PaidRecord;
  /** What is paid after each change here, for the dialog that opened this one. */
  onPaid?: OnPaid;
}

/** The payments of a sale, an order or an expense: listed, recorded, corrected and deleted, each saved at once. */
export function PaymentsDialog({ open, onClose, record: opened, onPaid }: PaymentsDialogProps) {
  const uid = useId();
  const { timeZone, currencyCode } = useBusiness();
  // Here the record is only its payments, so it is always shown and changed as the last answer left it.
  const paid = usePaidRecord(opened);
  const record = paid.record ?? opened;
  const currency = record.currency ?? currencyCode;
  const money = (value: number) => formatMoney(value, currency);
  const form = useFormErrors<"date" | "amount">();
  const { errors } = form;
  const [editing, setEditing] = useState<Payment | null>(null);
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const { saving, save, conflictDialog } = useSave();

  const owedNow = roundMoney(Math.max(0, record.total - record.paidAmount), currency);
  const mostAllowed = roundMoney(owedNow + (editing?.amount ?? 0), currency);

  /** The form for `payment`, or for the next one: opened, it offers to settle what is owed. */
  const fill = (payment: Payment | null, offered: number | "" = owedNow) => {
    setEditing(payment);
    setDate(payment?.date ?? businessToday(timeZone));
    setAmount(String(payment?.amount ?? offered));
    setMethod(payment?.paymentMethod ?? usualMethod(record));
    setReference(payment?.reference ?? "");
    form.reset();
  };
  useFormFill(open, [opened.id], () => fill(null));

  const changed: OnPaid = (saved, reapplied) => {
    paid.onPaid(saved, false);
    onPaid?.(saved, reapplied);
    // No amount: a second Enter or click right after a save must not record the rest as paid too.
    fill(null, "");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const tooMuch = Number(amount) > mostAllowed ? t("The payment is more than the {{open}} still owed", { open: money(mostAllowed) }) : undefined;
    const data = form.check(paymentSchema, { date, amount, paymentMethod: method, reference: reference.trim() }, { also: { amount: tooMuch } });
    if (!data) return;
    await save(
      async (atVersion) => {
        const saved = await recordPayment(record, atVersion ?? record.version, { ...(editing ? { paymentId: editing.id } : {}), date: data.date, amount: data.amount, paymentMethod: method, reference: reference.trim() });
        recordSavedToast("payment", { isNew: !editing, name: money(data.amount), link: { to: record.kind === "customer_sale" ? "sales" : "expenses" } });
        changed(saved, atVersion != null);
      },
      { silent: true, onReload: onClose },
    );
  };

  const removal = useRowDelete(
    null,
    async (payment: Payment) => changed(await deletePayment(record, record.version, payment.id), false),
    { kind: "payment", rowId: (payment) => payment.id, name: (payment) => `${formatDate(payment.date)}, ${money(payment.amount)}` },
  );

  // Nothing is entered on a record that is paid in full or cancelled; its payments can still be put right.
  const canEnter = editing != null || (owedNow > 0 && !record.closed);

  return (
    <>
      <FormDialogShell
        showsMoney
        fields={form.fields}
        open={open}
        onClose={onClose}
        onBack={editing ? () => fill(null) : undefined}
        title={t("Payments")}
        description={record.name || record.id}
        size="2xl"
      >
        <div>
          <FieldSection title={t("Recorded")} stacked>
            <PaymentList
              payments={record.payments}
              refunds={record.refunds}
              currency={currency}
              selectedId={editing?.id}
              actions={(payment) => (
                <>
                  <IconActionButton type="button" aria-label={t(RECORD_WORDING.payment.edit)} onClick={() => fill(payment)}>
                    <PencilIcon />
                  </IconActionButton>
                  <IconActionButton type="button" tone="danger" aria-label={t(RECORD_WORDING.payment.delete)} onClick={() => removal.ask(payment)}>
                    <TrashIcon />
                  </IconActionButton>
                </>
              )}
            />
            <LineItemTotals>
              <LineItemTotalRow label={t("Total")} value={money(record.total)} />
              <LineItemTotalRow label={t("Paid")} value={money(record.paidAmount)} />
              <LineItemTotalRow total label={t("Remaining")} value={money(record.closed ? 0 : owedNow)} />
            </LineItemTotals>
          </FieldSection>

          {canEnter ? (
            <FieldSection title={t(editing ? RECORD_WORDING.payment.edit : RECORD_WORDING.payment.add)} stacked>
              <FieldRow>
                <DatePickerField
                  name="date"
                  label={t("Date")}
                  required
                  error={errors.date}
                  value={date}
                  onChange={(value) => {
                    setDate(value);
                    form.clear("date");
                  }}
                  disabledDates={afterBusinessToday(timeZone)}
                />
                <Field name="amount">
                  <FieldLabel htmlFor={`${uid}-payment-amount`} required>
                    {t("Amount")}
                  </FieldLabel>
                  <MoneyInput
                    id={`${uid}-payment-amount`}
                    currencyCode={currency}
                    value={amount}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      form.clear("amount");
                    }}
                    aria-required="true"
                    aria-invalid={errors.amount ? true : undefined}
                    aria-describedby={errors.amount ? `${uid}-payment-amount-error` : undefined}
                  />
                  {errors.amount ? <FieldError id={`${uid}-payment-amount-error`}>{errors.amount}</FieldError> : null}
                </Field>
              </FieldRow>
              <FieldRow>
                <Field>
                  <FieldLabel htmlFor={`${uid}-payment-method`}>{t("Payment method")}</FieldLabel>
                  <Select value={method} onValueChange={(value) => setMethod(value as PaymentMethod)}>
                    <SelectTrigger id={`${uid}-payment-method`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectOptions options={PAYMENT_METHOD.options()} />
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${uid}-payment-reference`}>{t("Reference")}</FieldLabel>
                  <Input
                    id={`${uid}-payment-reference`}
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    maxLength={MAX.reference}
                    placeholder={t("e.g. a bank transfer number")}
                  />
                </Field>
              </FieldRow>
            </FieldSection>
          ) : null}

          <FormDialogFooter cancel={editing ? "Cancel" : "Close"} onCancel={editing ? () => fill(null) : onClose} busy={saving}>
            {canEnter ? (
              <SaveButton isNew={!editing} onClick={submit} loading={saving}>
                {editing ? t("Save changes") : t(RECORD_WORDING.payment.add)}
              </SaveButton>
            ) : null}
          </FormDialogFooter>
        </div>
        <DeleteConfirmDialog
          title={t(RECORD_WORDING.payment.delete)}
          description={t("What it paid is owed again.")}
          {...removal.dialogProps}
        />
      </FormDialogShell>
      {conflictDialog}
    </>
  );
}

/** The sidecar Payments button of a saved record's dialog (none for a new one). */
export function paymentsSidecarAction({ record, onPaid }: ReturnType<typeof usePaidRecord>): SidecarAction[] {
  if (!record) return [];
  return [{
    id: "payments",
    label: t("Payments"),
    icon: WalletIcon,
    render: ({ close }) => <PaymentsDialog open onClose={close} record={record} onPaid={onPaid} />,
  }];
}

/** A table row's payments button. */
export function PaymentsButton({ record }: { record: PaidRecord }): ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconActionButton aria-label={t("Payments")} onClick={() => setOpen(true)}>
        <WalletIcon />
      </IconActionButton>
      {open ? <PaymentsDialog open onClose={() => setOpen(false)} record={record} /> : null}
    </>
  );
}
