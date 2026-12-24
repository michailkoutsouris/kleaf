import { useState, useId } from "react";

import { useSupplierPicker } from "@/features/suppliers/supplier-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { LoweredPaymentsWarning, paidAtTotal } from "@/features/payments/LoweredPayments";
import { filesSidecarAction } from "@/components/files/RecordFiles";
import { paymentsSidecarAction } from "@/features/payments/PaymentsDialog";
import { usePaidRecord } from "@/features/payments/payments-storage";
import { paidBill, type BillTarget } from "./OrderPayment";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { t } from "@/lib/i18n";
import { saveBill } from "./purchase-orders-storage";
import { billSchema } from "./form-schemas";
import { useBusiness } from "@/context/BusinessContext";
import { afterBusinessToday, businessToday, dateValueOf } from "@/lib/formats";
import { useSave } from "@/hooks/use-save";
import { dueDateByTerms } from "@/shared/balances";
import { roundMoney } from "@/shared/rounding";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

interface BillDialogProps {
  open: boolean;
  onClose: () => void;
  /** The expense (or an order seen as a bill) to edit; none for a new expense. */
  bill?: BillTarget;
}

const BillDialog = ({ open, onClose, bill }: BillDialogProps) => {
  const { timeZone, currencyCode: businessCurrency } = useBusiness();
  const billCurrency = bill?.currency ?? businessCurrency;
  const uid = useId();
  // An order's amount is the sum of its lines and it has no title of its own.
  const fromOrder = bill?.kind === "order";
  const [supplierId, setSupplierId] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [billDate, setBillDate] = useState("");
  // As chosen or cleared by hand; null while a new expense's follows its supplier's payment terms.
  const [chosenDueDate, setChosenDueDate] = useState<string | null>(null);
  const { saving, save, conflictDialog } = useSave();
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const supplier = useSupplierPicker({
    value: supplierId,
    onChange: (id) => {
      setSupplierId(id);
      form.clear("supplierId");
    },
  });
  const dueDate = chosenDueDate ?? dueDateByTerms(supplier.records.find(({ id }) => id === supplierId)?.paymentTerms, billDate);
  const form = useFormErrors<"supplierId" | "amount" | "date">();
  const { fields, errors } = form;

  useFormFill(open, [bill], () => {
    form.reset();

    if (bill) {
      setSupplierId(bill.supplierId);
      setName(bill.name ?? "");
      setAmount(bill.amount.toString());
      setBillDate(dateValueOf(bill.date));
      setChosenDueDate(bill.dueDate ?? "");
      return;
    }

    setSupplierId("");
    setName("");
    setAmount("");
    setBillDate(businessToday(timeZone));
    setChosenDueDate(null);
  });

  const handleSaveBill = async () => {
    const data = form.check(billSchema, { supplierId, date: billDate, amount });
    if (!data) return;

    await save(
      async (atVersion) => {
        await saveBill({
          ...(bill ? { id: bill.id, version: atVersion ?? paid.record?.version ?? bill.version } : {}),
          supplierId,
          name: name.trim() || undefined,
          amount: roundMoney(data.amount, billCurrency),
          date: data.date,
          dueDate: dueDate || null,
          kind: bill?.kind,
          ...paidAtTotal(paid.record, data.amount),
        });
        recordSavedToast("purchase_order", { isNew: !bill, name: name.trim() || null, recordKind: "expense", link: { to: "expenses" } });
      },
      {
        silent: true,
        onSaved: onClose,
        onReload: onClose,
      },
    );
  };

  const paid = usePaidRecord(bill ? paidBill(bill) : null);
  const sidecarActions: SidecarAction[] = [
    ...paymentsSidecarAction(paid),
    ...filesSidecarAction(bill?.id),
    supplier.quickAdd,
  ];

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="2xl"
      title={dialogWording("bill", !bill).title}
    >
      <div>
        <FieldSection title={t("Details")}>
          <EntityPicker
            {...supplier.picker}
            id={`${uid}-supplier`}
            name="supplierId"
            label={t("Supplier")}
            required
            error={errors.supplierId}
          />
          {fromOrder ? null : (
            <Field>
              <FieldLabel htmlFor={`${uid}-bill-name`}>{t("Name")}</FieldLabel>
              <Input
                id={`${uid}-bill-name`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("e.g. Office rent")}
              />
            </Field>
          )}
        </FieldSection>

        <FieldSection title={t("Amount")}>
          <FieldRow>
            <Field name="amount">
              <FieldLabel htmlFor={`${uid}-amount`} required>{t("Amount")}</FieldLabel>
              <MoneyInput
                id={`${uid}-amount`}
                currencyCode={billCurrency}
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  form.clear("amount");
                }}
                disabled={fromOrder}
                aria-required="true"
                aria-invalid={errors.amount ? true : undefined}
                aria-describedby={errors.amount ? `${uid}-amount-error` : fromOrder ? `${uid}-amount-help` : undefined}
              />
              {errors.amount && <FieldError id={`${uid}-amount-error`}>{errors.amount}</FieldError>}
            </Field>

            <DatePickerField
              name="date"
              label={t("Expense date")}
              required
              error={errors.date}
              value={billDate}
              onChange={(value) => {
                setBillDate(value);
                form.clear("date");
              }}
              disabledDates={afterBusinessToday(timeZone)}
            />
            <DatePickerField label={t("Due date")} value={dueDate} onChange={setChosenDueDate} clearable />
          </FieldRow>
          <LoweredPaymentsWarning record={paid.record} total={Number(amount) || 0} currency={billCurrency} />
          {fromOrder ? (
            <FieldHint id={`${uid}-amount-help`}>
              {t("Amount is managed from Suppliers & Orders for item-based orders.")}
            </FieldHint>
          ) : null}
        </FieldSection>

        <FormDialogFooter cancel="Cancel" busy={saving}>
          <SaveButton isNew={!bill} onClick={() => void handleSaveBill()} loading={saving}>
            {dialogWording("bill", !bill).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default BillDialog;
