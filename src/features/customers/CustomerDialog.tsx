import { useState, useId } from "react";
import { AddressFields } from "@/components/ui/address-fields";
import { TaxIdFields } from "@/components/ui/tax-id-fields";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, FieldToggle, NotesSection, useFormFill } from "@/components/ui/field";
import { EntityPicker } from "@/components/ui/entity-picker";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CUSTOMER_TYPE, CONTACT_METHOD } from "./customer-ui";
import { Switch } from "@/components/ui/switch";
import { saveCustomer, updateCustomer, type Customer } from "./customers-storage";
import { useBusiness } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { maxLengths } from "@/lib/validation";
import { customerSchema } from "./form-schemas";
import { useFormErrors } from "@/hooks/use-form-errors";
import { MoneyInput } from "@/components/ui/money-input";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { api } from "@/lib/rpc-api";
import { useSave } from "@/hooks/use-save";
import { customerDisplayName } from "@/shared/customer-name";
import { CUSTOMER_DEFAULTS, defaultContactMethod, type ContactMethod } from "@/shared/vocabularies";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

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
  const { saving: isSubmitting, save, conflictDialog } = useSave();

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
  const [region, setRegion] = useState("");
  const business = useBusiness();
  const [country, setCountry] = useState(business.countryAlpha3);
  // null until chosen: a new customer's contact then follows defaultContactMethod.
  const [chosenContact, setPreferredContact] = useState<ContactMethod | null>(null);
  const preferredContact = chosenContact ?? defaultContactMethod(phone);
  const [marketingConsent, setMarketingConsent] = useState<boolean>(CUSTOMER_DEFAULTS.marketingConsent);
  const [notes, setNotes] = useState("");
  const [priceListId, setPriceListId] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  // "" leaves each catalog item's own tax group; a group (an exempt one, say) overrides it.
  const [taxGroupId, setTaxGroupId] = useState("");
  // Price lists are an optional assignment, read while the dialog is open.
  const { data: priceListRows } = useRpcQuery(api.priceLists.listPriceLists, {}, { enabled: open });
  const priceLists = priceListRows ?? [];

  useFormFill(open, [customer], () => {
    form.reset();
    if (customer) {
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
      setRegion(customer.region || "");
      setCountry(customer.country || business.countryAlpha3);
      setPreferredContact(customer.preferredContactMethod);
      setMarketingConsent(customer.marketingConsent);
      setNotes(customer.notes || "");
      setPriceListId(customer.priceListId || "");
      setCreditLimit(customer.creditLimit == null ? "" : String(customer.creditLimit));
      setTaxGroupId(customer.taxGroupId || "");
    } else {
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
      setRegion("");
      setCountry(business.countryAlpha3);
      setPreferredContact(null);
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
      region: region.trim() || undefined,
      country: country.trim(),
      preferredContactMethod: preferredContact,
      marketingConsent: marketingConsent,
      notes: notes.trim() || undefined,
    });

    if (!data) return;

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
      region: data.region || null,
      country: data.country,
      preferredContactMethod: data.preferredContactMethod,
      marketingConsent: data.marketingConsent,
      notes: data.notes || null,
      priceListId: priceListId || null,
      creditLimit: creditLimit.trim() === "" ? null : Number(creditLimit),
      taxGroupId: taxGroupId || null,
    };

    await save(
      async (atVersion) => {
        if (customer) {
          const updated = await updateCustomer(
            atVersion != null ? { ...customer, version: atVersion } : customer,
            customerData,
          );
          recordSavedToast("customer", { isNew: false, name: customerDisplayName(updated), id: customer.id });
          return undefined;
        }
        const created = await saveCustomer(customerData);
        recordSavedToast("customer", { isNew: true, name: customerDisplayName(created), id: created.id });
        return created;
      },
      {
        silent: true,
        onSaved: (savedCustomer) => {
          onSaved?.(savedCustomer);
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      size="3xl"
      title={dialogWording("customer", !customer).title}
    >
      <div>
        <FieldSection title={t("Basic info")}>
          <FieldRow>
            <Field>
              <FieldLabel>{t("Customer type")}</FieldLabel>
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
                {t("Full name")}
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
              <FieldLabel htmlFor={`${uid}-companyName`}>{t("Company name")}</FieldLabel>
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
            value={{ address, city, postalCode, region, country }}
            onChange={(patch) => {
              if (patch.address !== undefined) setAddress(patch.address);
              if (patch.city !== undefined) setCity(patch.city);
              if (patch.postalCode !== undefined) setPostalCode(patch.postalCode);
              if (patch.region !== undefined) setRegion(patch.region);
              if (patch.country !== undefined) setCountry(patch.country || business.countryAlpha3);
            }}
            countryRequired
          />
        </FieldSection>

        <FieldSection title={t("Pricing")}>
          <FieldRow>
            <EntityPicker
              id={`${uid}-priceListId`}
              label={t("Price list")}
              options={priceLists.map((list) => ({ value: list.id, label: list.name }))}
              value={priceListId}
              onChange={setPriceListId}
              clearable
              noneLabel={t("Default prices")}
              placeholder={t("Default prices")}
            />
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
              <TaxGroupPicker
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
              <FieldLabel>{t("Preferred contact method")}</FieldLabel>
              <Select
                value={preferredContact}
                onValueChange={(value: ContactMethod) => setPreferredContact(value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={CONTACT_METHOD.options()} />
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>

          <FieldToggle label={t("Marketing consent")} htmlFor={`${uid}-marketingConsent`}>
            <Switch
              id={`${uid}-marketingConsent`}
              checked={marketingConsent}
              onCheckedChange={setMarketingConsent}
            />
          </FieldToggle>
        </FieldSection>

        <NotesSection value={notes} onChange={setNotes} maxLength={MAX.notes} />

        <FormDialogFooter cancel="Cancel" busy={isSubmitting}>
          {/* While it saves the button keeps its label and width; only its icon turns into the spinner. */}
          <SaveButton isNew={!customer} onClick={handleSubmit} loading={isSubmitting}>
            {dialogWording("customer", !customer).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default CustomerDialog;
