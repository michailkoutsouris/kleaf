import { useEffect, useMemo, useRef, useState } from "react";

import CoreSupplierDialog from "@/components/bills/CoreSupplierDialog";
import { ExpenseActionsDialog } from "@/components/bills/ExpenseActionsDialog";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Save, Wallet, X } from "@/components/ui/phosphor-icons";
import { Switch } from "@/components/ui/switch";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { sanitizeNumber } from "@/lib/sanitize";
import { saveBill, type Bill, type Supplier } from "@/lib/storage";
import { billSchema, validateInput } from "@/lib/validation";
import { businessToday } from "@/lib/formats";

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
  suppliers: Supplier[];
}

const BillDialog = ({ open, onClose, bill, suppliers }: BillDialogProps) => {
  const [supplierId, setSupplierId] = useState("");
  // Suppliers created via the sidecar quick-add, merged into the dropdown.
  const [extraSuppliers, setExtraSuppliers] = useState<Supplier[]>([]);
  const allSuppliers = useMemo(
    () => [
      ...suppliers,
      ...extraSuppliers.filter((e) => !suppliers.some((s) => s.id === e.id)),
    ],
    [suppliers, extraSuppliers],
  );
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [billDate, setBillDate] = useState("");
  // A new bill can be recorded as paid in the same step; a saved one changes payment under "Manage payment".
  const [paidNow, setPaidNow] = useState(false);
  const [saving, setSaving] = useState(false);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<{ supplier?: string; amount?: string; date?: string }>({});
  const formRef = useRef<HTMLFormElement>(null);
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrors({});
    setPaidNow(false);

    if (bill) {
      setSupplierId(String(bill.supplierId));
      // The wire `name` falls back to the id when there's no title — treat that
      // as an empty title in the input.
      setName(bill.name && bill.name !== String(bill.id) ? bill.name : "");
      setAmount(bill.amount.toString());
      setBillDate(parseDateString(bill.date) || "");
      return;
    }

    setSupplierId("");
    setName("");
    setAmount("");
    setBillDate(businessToday());
  }, [bill, open]);

  const handleSaveBill = async (event: React.FormEvent) => {
    event.preventDefault();
    const amt = sanitizeNumber(amount);
    const refused = {
      supplier: supplierId ? undefined : t("Supplier is required"),
      amount: !amount ? t("Amount is required") : amt > 0 ? undefined : t("Amount must be greater than 0"),
      date: billDate ? undefined : t("Bill date is required"),
    };
    setErrors(refused);
    if (refused.supplier || refused.amount || refused.date) {
      const first = refused.supplier ? "#supplier" : refused.amount ? "#amount" : "#bill-date button";
      formRef.current?.querySelector<HTMLElement>(first)?.focus();
      return;
    }

    // A saved bill's payment is managed only via "Manage payment" (sidecar):
    // editing never writes payment, so the server's payment stays authoritative.
    // Validate the invoice fields with a schema-consistent unpaid stand-in.
    const validation = validateInput(billSchema, {
      supplierId,
      date: billDate,
      amount: amt,
      paidAmount: 0,
      status: "unpaid",
    });

    if (!validation.success) {
      toast({
        title: t("Validation error"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      // For NEW bills we leave `id` out entirely so `hasPersistedId` treats
      // this as a create. The canonical purchase-order mutation then allocates
      // a stable public id server-side; the prior `id: bill?.id || 0` produced
      // `id: "0"` on submit, which hit `Invalid public ID at normalizePublicId`.
      // An edit's status/paidAmount only satisfy the `Bill` type: skipPayment
      // keeps them off the wire. A new bill is unpaid unless marked paid here.
      const billData: Bill = bill
        ? {
            id: bill.id,
            supplierId,
            name: name.trim() || undefined,
            amount: validation.data.amount,
            status: bill.status,
            paidAmount: bill.paidAmount,
            date: validation.data.date,
            createdAt: bill.createdAt ?? new Date().toISOString(),
            hasItemLines: bill.hasItemLines,
          }
        : ({
            supplierId,
            name: name.trim() || undefined,
            amount: validation.data.amount,
            status: paidNow ? "paid" : "unpaid",
            paidAmount: paidNow ? validation.data.amount : 0,
            date: validation.data.date,
            createdAt: new Date().toISOString(),
          } as Bill);

      await saveBill(billData, bill || !paidNow ? { skipPayment: true } : undefined);
      toast({
        title: bill ? t("Bill updated") : t("Bill created"),
        description: t("The bill has been saved successfully."),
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

  const handleSupplierCreated = (created?: Supplier) => {
    if (!created) return;
    setExtraSuppliers((prev) =>
      prev.some((s) => s.id === created.id) ? prev : [...prev, created],
    );
    setSupplierId(String(created.id));
  };

  const sidecarActions: SidecarAction[] = [
    // Payment lives in its own pane — offered only for an already-saved bill.
    ...(bill
      ? [
          {
            id: "payment",
            label: t("Manage payment"),
            icon: Wallet,
            render: ({ close }) => (
              <ExpenseActionsDialog open onClose={close} bill={bill} />
            ),
          } as SidecarAction,
        ]
      : []),
    {
      id: "supplier",
      label: t("New supplier"),
      icon: OPERATION_MODULE_ICONS["suppliers-orders"],
      render: ({ close }) => (
        <CoreSupplierDialog open onClose={close} onSaved={handleSupplierCreated} />
      ),
    },
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          onClose();
        }
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        contentClassName="max-w-2xl"
        title={bill ? t("Edit Bill") : t("Add Bill")}
      >
        {/* noValidate: the fields report their own errors, in the interface language. */}
        <form ref={formRef} onSubmit={handleSaveBill} noValidate>
          <FieldSection title={t("Details")}>
            <Field>
              <FieldLabel htmlFor="supplier">{t("Supplier")} <span className="korvin-dialog-required">*</span></FieldLabel>
              <Select
                value={supplierId}
                onValueChange={(value) => {
                  setSupplierId(value);
                  if (errors.supplier) setErrors((current) => ({ ...current, supplier: undefined }));
                }}
              >
                <SelectTrigger
                  id="supplier"
                  aria-required="true"
                  aria-invalid={errors.supplier ? true : undefined}
                  aria-describedby={errors.supplier ? "supplier-error" : undefined}
                >
                  <SelectValue placeholder={t("Select supplier")} />
                </SelectTrigger>
                <SelectContent>
                  {allSuppliers.map((supplier) => (
                    <SelectItem
                      key={supplier.id}
                      value={String(supplier.id)}
                    >
                      {supplier.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.supplier && <FieldError id="supplier-error">{errors.supplier}</FieldError>}
            </Field>
            {bill?.hasItemLines ? null : (
              <Field>
                <FieldLabel htmlFor="bill-name">{t("Name")}</FieldLabel>
                <Input
                  id="bill-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("e.g. Office rent")}
                />
              </Field>
            )}
          </FieldSection>

          <FieldSection title={t("Amount")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="amount">{t("Amount")} <span className="korvin-dialog-required">*</span></FieldLabel>
                <MoneyInput
                  id="amount"
                  currencyCode={organizationCurrency}
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    if (errors.amount) setErrors((current) => ({ ...current, amount: undefined }));
                  }}
                  min="0"
                  step="0.01"
                  disabled={Boolean(bill?.hasItemLines)}
                  aria-required="true"
                  aria-invalid={errors.amount ? true : undefined}
                  aria-describedby={errors.amount ? "amount-error" : bill?.hasItemLines ? "amount-help" : undefined}
                />
                {errors.amount && <FieldError id="amount-error">{errors.amount}</FieldError>}
              </Field>

              <div id="bill-date">
                <DatePickerField
                  label={t("Bill Date")}
                  valueType="string"
                  value={billDate}
                  onChange={(value) => {
                    setBillDate(value);
                    if (errors.date) setErrors((current) => ({ ...current, date: undefined }));
                  }}
                  disabledDates={(date) => date > new Date()}
                  required
                />
                {errors.date && <FieldError className="mt-1.5">{errors.date}</FieldError>}
              </div>
            </div>
            {bill?.hasItemLines ? (
              <p id="amount-help" className="text-xs text-muted-foreground">
                {t(
                  "Amount is managed from Suppliers & Orders for item-based orders.",
                )}
              </p>
            ) : null}
          </FieldSection>

          {bill ? null : (
            <FieldSection title={t("Payment")}>
              <Field className="flex-row items-center justify-between gap-4">
                <div className="min-w-0 space-y-0.5">
                  <FieldLabel htmlFor="bill-paid" className="cursor-pointer">{t("Mark as paid")}</FieldLabel>
                  <p id="bill-paid-help" className="text-xs text-muted-foreground">
                    {t("Turn on for a bill you have already paid in full. Leave off to track it as unpaid.")}
                  </p>
                </div>
                <Switch id="bill-paid" checked={paidNow} onCheckedChange={setPaidNow} aria-describedby="bill-paid-help" />
              </Field>
            </FieldSection>
          )}

          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={saving}
            >
              <X />
              {t("Cancel")}
            </Button>
            <Button type="submit" loading={saving}>
              {bill ? <Save /> : <Plus />}
              {bill ? t("Update Bill") : t("Add Bill")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default BillDialog;
