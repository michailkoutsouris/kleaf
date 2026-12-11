import { useState, useEffect, useRef, useId } from "react";
import { Button } from "@/components/ui/button";
import { AddressFields } from "@/components/ui/address-fields";
import { TaxIdFields } from "@/components/ui/tax-id-fields";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, FieldToggle, useFormFill } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CUSTOMER_TYPE } from "@/components/customers/customer-ui";
import { Switch } from "@/components/ui/switch";
import { XIcon, FloppyDiskIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { saveCustomer, updateCustomer, type Customer } from "@/lib/customers-storage";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { useBusiness } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { customerSchema, maxLengths } from "@/lib/validation";
import { useFormErrors } from "@/hooks/use-form-errors";
import { MoneyInput } from "@/components/ui/money-input";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { PriceListRecord } from "@/lib/price-lists-storage";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { api } from "@/lib/rpc-api";
import { errorToast } from "@/lib/errors";
import { CUSTOMER_DEFAULTS } from "@/shared/vocabularies";

const MAX = maxLengths(customerSchema);

interface CustomerDialogProps {
  open: boolean;
  onClose: () => void;
  customer?: Customer;
  /** Called after a successful save. The created/updated customer is passed so
   *  callers (e.g. the sidecar quick-add) can flow it back into a host form. */
  onSaved?: (customer?: Customer) => void;
}

const CustomerDialog = ({
  open,
  onClose,
  customer,
  onSaved,
}: CustomerDialogProps) => {
  const uid = useId();
  const form = useFormErrors<"fullName" | "email">();
  const { fields, errors } = form;
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form state
  const [customerType, setCustomerType] = useState<"individual" | "business">(
    CUSTOMER_DEFAULTS.customerType
  );
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [taxOffice, setTaxOffice] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const business = useBusiness();
  const [country, setCountry] = useState(business.countryAlpha3);
  const [preferredContact, setPreferredContact] = useState<
    "email" | "phone" | "sms"
  >(CUSTOMER_DEFAULTS.preferredContactMethod);
  const [marketingConsent, setMarketingConsent] = useState<boolean>(CUSTOMER_DEFAULTS.marketingConsent);
  const [notes, setNotes] = useState("");
  const [priceListId, setPriceListId] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  // "" leaves each catalog item's own tax group; a group (an exempt one, say) overrides it.
  const [taxGroupId, setTaxGroupId] = useState("");
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  
  // Price lists are an optional assignment, read while the dialog is open.
  const { data: priceListRows } = useRpcQuery<PriceListRecord[]>(api.priceLists.listPriceLists, {}, { enabled: open });
  const priceLists = priceListRows ?? [];

  useFormFill(open, [customer], () => {
    form.reset();
    if (customer) {
      // Editing existing customer
      setCustomerType(customer.customerType);
      setFullName(customer.fullName);
      setCompanyName(customer.companyName || "");
      setTaxId(customer.taxId || "");
      setTaxOffice(customer.taxOffice || "");
      setEmail(customer.email || "");
      setPhone(customer.phone || "");
      setAddress(customer.address || "");
      setCity(customer.city || "");
      setPostalCode(customer.postalCode || "");
      setCountry(customer.country || business.countryAlpha3);
      setPreferredContact(customer.preferredContactMethod);
      setMarketingConsent(customer.marketingConsent);
      setNotes(customer.notes || "");
      setPriceListId(customer.priceListId || "");
      setCreditLimit(customer.creditLimit == null ? "" : String(customer.creditLimit));
      setTaxGroupId(customer.taxGroupId || "");
    } else {
      // Adding new customer - reset form
      setCustomerType(CUSTOMER_DEFAULTS.customerType);
      setFullName("");
      setCompanyName("");
      setTaxId("");
      setTaxOffice("");
      setEmail("");
      setPhone("");
      setAddress("");
      setCity("");
      setPostalCode("");
      setCountry(business.countryAlpha3);
      setPreferredContact(CUSTOMER_DEFAULTS.preferredContactMethod);
      setMarketingConsent(CUSTOMER_DEFAULTS.marketingConsent);
      setNotes("");
      setPriceListId("");
      setCreditLimit("");
      setTaxGroupId("");
    }
  });


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const data = form.check(customerSchema, {
      businessCountry: business.countryAlpha2,
      customerType: customerType,
      fullName: fullName.trim(),
      companyName: companyName.trim() || undefined,
      // Saved as typed: the tax-ID check only warns (TaxIdFields).
      taxId: taxId.trim() || undefined,
      taxOffice: taxOffice.trim() || undefined,
      email: email.trim().toLowerCase() || undefined,
      phone: phone.trim() || undefined,
      address: address.trim() || undefined,
      city: city.trim() || undefined,
      postalCode: postalCode.trim() || undefined,
      country: country.trim(),
      preferredContactMethod: preferredContact,
      marketingConsent: marketingConsent,
      notes: notes.trim() || undefined,
    });

    if (!data) return;

    setIsSubmitting(true);

    try {
      const customerData = {
        customerType: data.customerType,
        fullName: data.fullName,
        companyName: data.companyName || null,
        taxId: data.taxId || null,
        taxOffice: data.taxOffice || null,
        email: data.email || null,
        phone: data.phone || null,
        address: data.address || null,
        city: data.city || null,
        postalCode: data.postalCode || null,
        country: data.country,
        preferredContactMethod: data.preferredContactMethod,
        marketingConsent: data.marketingConsent,
        notes: data.notes || null,
        priceListId: priceListId || null,
        creditLimit: creditLimit.trim() === "" ? null : Number(creditLimit),
        taxGroupId: taxGroupId || null,
      };

      let savedCustomer: Customer | undefined;
      if (customer) {
        await updateCustomer(customer, customerData);
        toast({
          title: t("Changes saved"),
          description: t("Customer updated successfully"),
          actions: [toastLinks.customer(String(customer.id))],
        });
      } else {
        savedCustomer = await saveCustomer(customerData);
        toast({
          title: t("Changes saved"),
          description: t("Customer added successfully"),
          actions: [toastLinks.customer(String(savedCustomer.id))],
        });
      }

      onSaved?.(savedCustomer);
      onClose();
    } catch (error) {
      errorToast(t("Couldn't save changes"), error, customer ? "Failed to update customer" : "Failed to add customer");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      size="3xl"
      title={customer ? t("Edit customer") : t("Add Customer")}
    >
      <div>
        <FieldSection title={t("Basic Info")}>
          <FieldRow>
            <Field>
              <FieldLabel>{t("Customer Type")}</FieldLabel>
              <Select
                value={customerType}
                onValueChange={(value: "individual" | "business") =>
                  setCustomerType(value)
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={CUSTOMER_TYPE.options()} />
                </SelectContent>
              </Select>
            </Field>

            <Field name="fullName">
              <FieldLabel htmlFor={`${uid}-fullName`} required>
                {t("Full Name")}
              </FieldLabel>
              <Input
                id={`${uid}-fullName`}
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  form.clear("fullName");
                }}
                placeholder={t("Enter customer name")}
                maxLength={MAX.fullName}
                aria-required="true"
                aria-invalid={errors.fullName ? true : undefined}
                aria-describedby={errors.fullName ? `${uid}-fullName-error` : undefined}
              />
              {errors.fullName && <FieldError id={`${uid}-fullName-error`}>{errors.fullName}</FieldError>}
            </Field>
          </FieldRow>

          {customerType === "business" && (
            <Field>
              <FieldLabel htmlFor={`${uid}-companyName`}>{t("Company Name")}</FieldLabel>
              <Input
                id={`${uid}-companyName`}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder={t("Enter company name")}
                maxLength={MAX.companyName}
              />
            </Field>
          )}

          <TaxIdFields
            country={country}
            taxId={taxId}
            taxOffice={taxOffice}
            onChange={(patch) => {
              if (patch.taxId !== undefined) setTaxId(patch.taxId);
              if (patch.taxOffice !== undefined) setTaxOffice(patch.taxOffice);
            }}
          />
        </FieldSection>

        <FieldSection title={t("Contact details")}>
          <FieldRow>
            <Field name="email">
              <FieldLabel htmlFor={`${uid}-email`}>{t("Email")}</FieldLabel>
              <Input
                id={`${uid}-email`}
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  form.clear("email");
                }}
                placeholder={t("Enter email address")}
                maxLength={MAX.email}
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? `${uid}-email-error` : undefined}
              />
              {errors.email && <FieldError id={`${uid}-email-error`}>{errors.email}</FieldError>}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-phone`}>{t("Phone")}</FieldLabel>
              <PhoneInput
                id={`${uid}-phone`}
                value={phone}
                onChange={setPhone}
                placeholder={t("Enter phone number")}
                country={country}
              />
            </Field>
          </FieldRow>

          <AddressFields
            idPrefix="customer"
            value={{ address, city, postalCode, country }}
            onChange={(patch) => {
              if (patch.address !== undefined) setAddress(patch.address);
              if (patch.city !== undefined) setCity(patch.city);
              if (patch.postalCode !== undefined) setPostalCode(patch.postalCode);
              if (patch.country !== undefined) setCountry(patch.country || business.countryAlpha3);
            }}
            countryRequired
          />
        </FieldSection>

        <FieldSection title={t("Pricing")}>
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-priceListId`}>{t("Price list")}</FieldLabel>
              <Select none={t("Default prices")} value={priceListId} onValueChange={setPriceListId}>
                <SelectTrigger id={`${uid}-priceListId`}>
                  <SelectValue placeholder={t("Default prices")} />
                </SelectTrigger>
                <SelectContent>
                  {priceLists.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-creditLimit`}>{t("Credit limit")}</FieldLabel>
              <MoneyInput
                id={`${uid}-creditLimit`}
                inputMode="decimal"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                placeholder={t("No limit")}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-customerTaxGroupId`}>{t("Tax group")}</FieldLabel>
              <TaxGroupSelect
                id={`${uid}-customerTaxGroupId`}
                value={taxGroupId}
                onChange={setTaxGroupId}
                inheritLabel={t("Each item's own tax group")}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Preferences")}>
          <FieldRow>
            <Field>
              <FieldLabel>{t("Preferred Contact Method")}</FieldLabel>
              <Select
                value={preferredContact}
                onValueChange={(value: "email" | "phone" | "sms") =>
                  setPreferredContact(value)
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="email">{t("Email")}</SelectItem>
                  <SelectItem value="phone">{t("Phone")}</SelectItem>
                  <SelectItem value="sms">{t("SMS")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>

          <FieldToggle label={t("Marketing Consent")} htmlFor={`${uid}-marketingConsent`}>
            <Switch
              id={`${uid}-marketingConsent`}
              checked={marketingConsent}
              onCheckedChange={setMarketingConsent}
            />
          </FieldToggle>

          <Field>
            <FieldLabel htmlFor={`${uid}-notes`}>{t("Notes")}</FieldLabel>
            <Textarea
              id={`${uid}-notes`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t(
                "Enter any additional notes about this customer"
              )}
              maxLength={MAX.notes}
              rows={3}
            />
          </Field>
        </FieldSection>

        <FormDialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSubmitting}
          >
            <XIcon />
            {t("Cancel")}
          </Button>
          {/* While it saves the button keeps its label and width; only its icon turns into the spinner. */}
          <Button onClick={handleSubmit} type="submit" loading={isSubmitting} loadingLabel={t("Saving…")}>
            {customer ? <FloppyDiskIcon /> : <PlusIcon />}
            {customer ? t("Update Customer") : t("Add Customer")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default CustomerDialog;
