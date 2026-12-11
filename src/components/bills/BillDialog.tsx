import { useRef, useState, useId } from "react";

import { useSupplierPicker } from "@/components/suppliers/supplier-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { paymentSidecarAction, usePaymentActions } from "@/components/purchase-orders/OrderPayment";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { saveBill, type Bill } from "@/lib/purchase-orders-storage";
import type { InventorySupplier } from "@/lib/suppliers-storage";
import { billSchema } from "@/lib/validation";
import { useBusiness } from "@/context/BusinessContext";
import { afterBusinessToday, businessToday, dateValueOf } from "@/lib/formats";
import { errorToast } from "@/lib/errors";
import { roundMoney } from "@/shared/tax-engine";

interface BillDialogProps {
  open: boolean;
  onClose: () => void;
  bill?: Bill;
  suppliers: InventorySupplier[];
}

const BillDialog = ({ open, onClose, bill, suppliers }: BillDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  // An order's amount is the sum of its lines and it has no title of its own.
  const fromOrder = bill?.kind === "order";
  const [supplierId, setSupplierId] = useState("");
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [billDate, setBillDate] = useState("");
  const [saving, setSaving] = useState(false);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const supplier = useSupplierPicker({
    value: supplierId,
    onChange: (id) => {
      setSupplierId(id);
      form.clear("supplierId");
    },
    records: suppliers,
  });
  const form = useFormErrors<"supplierId" | "amount" | "date">();
  const { fields, errors } = form;

  useFormFill(open, [bill], () => {
    form.reset();

    if (bill) {
      setSupplierId(String(bill.supplierId));
      setName(bill.name ?? "");
      setAmount(bill.amount.toString());
      setBillDate(dateValueOf(bill.date));
      return;
    }

    setSupplierId("");
    setName("");
    setAmount("");
    setBillDate(businessToday(timeZone));
  });

  const handleSaveBill = async () => {
    const data = form.check(billSchema, { supplierId, date: billDate, amount });
    if (!data) return;

    setSaving(true);
    try {
      await saveBill({
        ...(bill ? { id: bill.id, version: bill.version } : {}),
        supplierId,
        name: name.trim() || undefined,
        amount: roundMoney(data.amount),
        date: data.date,
        kind: bill?.kind,
        orderStatus: bill?.orderStatus,
      });
      toast({
        title: bill ? t("Bill updated") : t("Bill created"),
        description: t("The bill has been saved successfully."),
        actions: [toastLinks.expenses()],
      });
      onClose();
    } catch (error) {
      errorToast(t("Couldn't save changes"), error, "Failed to save bill. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const payment = usePaymentActions(bill ?? null);
  const sidecarActions: SidecarAction[] = [
    // Payment is a menu on its own button — offered only for an already-saved bill.
    ...(bill ? [paymentSidecarAction(bill, payment)] : []),
    supplier.quickAdd,
  ];

  return (
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="2xl"
      title={bill ? t("Edit Bill") : t("Add Bill")}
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
              label={t("Bill Date")}
              required
              error={errors.date}
              value={billDate}
              onChange={(value) => {
                setBillDate(value);
                form.clear("date");
              }}
              disabledDates={afterBusinessToday(timeZone)}
            />
          </FieldRow>
          {fromOrder ? (
            <FieldHint id={`${uid}-amount-help`}>
              {t("Amount is managed from Suppliers & Orders for item-based orders.")}
            </FieldHint>
          ) : null}
        </FieldSection>

        <FormDialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
          >
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button type="submit" onClick={() => void handleSaveBill()} loading={saving} loadingLabel={t("Saving…")}>
            {bill ? <FloppyDiskIcon /> : <PlusIcon />}
            {bill ? t("Update Bill") : t("Add Bill")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default BillDialog;
