import { useRef, useState, useId } from "react";

import { useSupplierPicker } from "@/components/suppliers/supplier-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { paymentSidecarAction, usePaymentActions } from "@/components/purchase-orders/OrderPayment";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow, FieldSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { sanitizeNumber } from "@/lib/sanitize";
import { saveBill, type Bill } from "@/lib/purchase-orders-storage";
import type { InventorySupplier } from "@/lib/suppliers-storage";
import { billSchema, validateInput } from "@/lib/validation";
import { useBusiness } from "@/context/BusinessContext";
import { afterBusinessToday, businessToday } from "@/lib/formats";

const parseDateString = (dateStr: string): string | null => {
  if (!dateStr || !dateStr.trim()) {
    return null;
  }

  const match = dateStr.match(/(\d{4})-(\d{2})-(\d{2})/);
  return match ? match[0] : null;
};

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
  const [errors, setErrors] = useState<{ supplier?: string; amount?: string; date?: string }>({});
  const supplier = useSupplierPicker({
    value: supplierId,
    onChange: (id) => {
      setSupplierId(id);
      setErrors((current) => (current.supplier ? { ...current, supplier: undefined } : current));
    },
    records: suppliers,
  });
  const fields = useFieldRegistry();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();

  useFormFill(open, [bill], () => {
    setErrors({});

    if (bill) {
      setSupplierId(String(bill.supplierId));
      setName(bill.name ?? "");
      setAmount(bill.amount.toString());
      setBillDate(parseDateString(bill.date) || "");
      return;
    }

    setSupplierId("");
    setName("");
    setAmount("");
    setBillDate(businessToday(timeZone));
  });

  const handleSaveBill = async () => {
    const amt = sanitizeNumber(amount);
    const refused = {
      supplier: supplierId ? undefined : t("Supplier is required"),
      amount: !amount ? t("Amount is required") : amt > 0 ? undefined : t("Amount must be greater than 0"),
      date: billDate ? undefined : t("Bill date is required"),
    };
    setErrors(refused);
    if (refused.supplier || refused.amount || refused.date) {
      fields.focusFirstInvalid(refused);
      return;
    }

    // The header only: payment is saved from its own sidecar.
    const validation = validateInput(billSchema.innerType().pick({ supplierId: true, date: true, amount: true }), {
      supplierId,
      date: billDate,
      amount: amt,
    });

    if (!validation.success || !validation.data) {
      toast({
        title: t("Validation error"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      await saveBill({
        ...(bill ? { id: bill.id, version: bill.version } : {}),
        supplierId,
        name: name.trim() || undefined,
        amount: validation.data.amount,
        date: validation.data.date,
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
      console.error("Error saving bill:", error);
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to save bill. Please try again."),
        variant: "destructive",
      });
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
            name="supplier"
            label={t("Supplier")}
            required
            error={errors.supplier}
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
                currencyCode={organizationCurrency}
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  if (errors.amount) setErrors((current) => ({ ...current, amount: undefined }));
                }}
                min="0"
                step="0.01"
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
                if (errors.date) setErrors((current) => ({ ...current, date: undefined }));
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
