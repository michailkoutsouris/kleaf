import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import InvoicePreview from "@/components/invoicing/InvoicePreview";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import CustomerDialog from "@/components/customers/CustomerDialog";
import { DialogSidecarHost, type SidecarAction } from "@/components/ui/dialog-sidecar";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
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
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { getLanguage, t } from "@/lib/i18n";
import {
  createVehicleSaleInvoice,
  type InvoiceLanguage,
  type InvoiceRecord,
} from "@/lib/invoices-storage";
import type { Customer } from "@/lib/storage";
import {
  validateInput,
  vehicleSalesListingMarkSoldSchema,
} from "@/lib/validation";
import {
  type CustomerSalePaymentMethod,
  type VehicleSalesListingRecord,
} from "@/lib/vehicles-storage";
import { EntityPicker } from "./EntityPicker";
import { businessToday } from "@/lib/formats";
import { DOCUMENT_LANGUAGE_OPTIONS } from "@/lib/invoice-format";


interface MarkSoldDialogProps {
  open: boolean;
  onClose: () => void;
  listing: VehicleSalesListingRecord | null;
  customers: Customer[];
  onSold?: () => void;
}

const MarkSoldDialog = ({
  open,
  onClose,
  listing,
  customers,
  onSold,
}: MarkSoldDialogProps) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const [submitting, setSubmitting] = useState(false);
  const [customerError, setCustomerError] = useState(false);
  const [createdInvoice, setCreatedInvoice] = useState<InvoiceRecord | null>(
    null,
  );
  const [customerId, setCustomerId] = useState("");
  const [soldPrice, setSoldPrice] = useState("");
  const [soldAt, setSoldAt] = useState(
    businessToday(),
  );
  const [paymentMethod, setPaymentMethod] =
    useState<CustomerSalePaymentMethod>("transfer");
  const [language, setLanguage] = useState<InvoiceLanguage>("el");
  const [notes, setNotes] = useState("");
  /** The sale's tax group, starting from the listing's; "" takes the buyer's, else the business default. */
  const [taxGroupId, setTaxGroupId] = useState("");
  const { settings: taxSettings, groupLabel } = useTaxSettings();

  const [extraCustomers, setExtraCustomers] = useState<Customer[]>([]);
  const allCustomers = useMemo(
    () => [...customers, ...extraCustomers.filter((extra) => !customers.some((c) => c.id === extra.id))],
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
    setCustomerId("");
    setCustomerError(false);
    setSoldPrice(
      typeof listing?.askingPrice === "number"
        ? String(listing.askingPrice)
        : "",
    );
    setSoldAt(businessToday());
    setPaymentMethod("transfer");
    setLanguage(getLanguage());
    setNotes("");
    setTaxGroupId(listing?.taxGroupId ?? "");
    setCreatedInvoice(null);
  }, [open, listing]);

  const onSubmit = async () => {
    if (!listing) return;
    if (!customerId) {
      setCustomerError(true);
      document.getElementById("mark-sold-customer")?.focus();
      return;
    }
    const validation = validateInput(vehicleSalesListingMarkSoldSchema, {
      soldToCustomerId: customerId,
      soldPrice: Number(soldPrice),
      soldAt,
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
      const invoice = await createVehicleSaleInvoice(listing.publicId, {
        language,
        soldToCustomerId: validation.data.soldToCustomerId,
        soldPrice: validation.data.soldPrice,
        soldAt: validation.data.soldAt,
        issueDate: validation.data.soldAt,
        paymentMethod,
        taxGroupId: validation.data.taxGroupId ?? null,
        notes: notes.trim() || undefined,
      });
      setCreatedInvoice(invoice);
      toast({
        title: t("Invoice created"),
        description: t("The invoice has been created successfully."),
        actions: [toastLinks.invoice(invoice.publicId)],
      });
      onSold?.();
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

  const sidecarActions: SidecarAction[] = [
    {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => (
        <CustomerDialog
          open
          onClose={close}
          onUpdate={(created?: Customer) => {
            if (!created) return;
            setExtraCustomers((prev) => (prev.some((c) => c.id === created.id) ? prev : [...prev, created]));
            setCustomerId(created.id);
            setCustomerError(false);
          }}
        />
      ),
    },
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => (next ? null : onClose())}
      actions={createdInvoice ? [] : sidecarActions}
    >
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
          // Not a <form>: inside one, a Radix Select mirrors itself in a native select and
          // resets a value whose option has not loaded yet (the listing's tax group).
          <div>
            <FieldSection title={t("Sale")}>
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="mark-sold-customer">
                    {t("Sold To")} <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  <EntityPicker
                    id="mark-sold-customer"
                    invalid={customerError}
                    describedBy={customerError ? "mark-sold-customer-error" : undefined}
                    options={customerOptions}
                    value={customerId || undefined}
                    onChange={(next) => {
                      setCustomerId(next ?? "");
                      setCustomerError(false);
                    }}
                    placeholder={t("Pick a customer")}
                    searchPlaceholder={t("Search customers")}
                    emptyLabel={t("No customers found")}
                    allowClear={false}
                  />
                  {customerError ? <FieldError id="mark-sold-customer-error">{t("Customer is required")}</FieldError> : null}
                </Field>
                <Field>
                  <FieldLabel htmlFor="mark-sold-price">
                    {t("Sold Price")} <span className="kleaf-dialog-required">*</span>
                  </FieldLabel>
                  <MoneyInput
                    id="mark-sold-price"
                    currencyCode={currencyCode}
                    min="0"
                    step="0.01"
                    value={soldPrice}
                    onChange={(event) => setSoldPrice(event.target.value)}
                  />
                </Field>
                <DatePickerField
                  valueType="string"
                  label={t("Sold On")}
                  value={soldAt}
                  onChange={setSoldAt}
                  required
                  placeholder={t("Pick a date")}
                />
              </div>
            </FieldSection>

            <FieldSection title={t("Invoice")}>
              <div className="grid gap-4 md:grid-cols-3">
                <Field>
                  <FieldLabel htmlFor="mark-sold-payment">{t("Payment Method")}</FieldLabel>
                  <Select value={paymentMethod} onValueChange={(value) => setPaymentMethod(value as CustomerSalePaymentMethod)}>
                    <SelectTrigger id="mark-sold-payment">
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
                  <FieldLabel htmlFor="mark-sold-language">{t("Invoice language")}</FieldLabel>
                  <Select value={language} onValueChange={(value) => setLanguage(value as InvoiceLanguage)}>
                    <SelectTrigger id="mark-sold-language">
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
                <Field>
                  <FieldLabel htmlFor="mark-sold-tax-group">{t("Tax group")}</FieldLabel>
                  <TaxGroupSelect
                    id="mark-sold-tax-group"
                    value={taxGroupId}
                    onChange={setTaxGroupId}
                    inheritLabel={`${t("Automatic")}: ${groupLabel(
                      allCustomers.find((c) => c.id === customerId)?.tax_group_id || taxSettings.defaultTaxGroup || null,
                    )}`}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="mark-sold-notes">{t("Invoice notes")}</FieldLabel>
                <Textarea
                  id="mark-sold-notes"
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  maxLength={2000}
                />
              </Field>
            </FieldSection>

            <FormDialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                <XIcon />
                {t("Cancel")}
              </Button>
              <Button type="button" onClick={() => void onSubmit()} loading={submitting}>
                <CheckIcon />
                {t("Create Invoice")}
              </Button>
            </FormDialogFooter>
          </div>
        )}
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default MarkSoldDialog;
