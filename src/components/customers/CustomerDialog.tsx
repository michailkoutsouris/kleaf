import { useState, useEffect } from "react";
import {
  Dialog,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AddressFields } from "@/components/ui/address-fields";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldLabel, FieldWarning } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { TabsTrigger } from "@/components/ui/tabs";
import { Info, Phone, SlidersHorizontal, X, Save, Plus } from "@/components/ui/phosphor-icons";
import { ExternalChangeBanner } from "@/components/ui/external-change-banner";
import { saveCustomer, updateCustomer, type Customer } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { businessCountryAlpha3 } from "@/lib/business-countries";
import { t } from "@/lib/i18n";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { TabbedFormContent, TabbedFormShell } from "@/components/ui/tabbed-form-shell";
import { sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { taxIdWarning } from "@/lib/tax-id-warning";
import { markLocalFirstTiming } from "@/lib/local-first-timing";
import { customerSchema, validateInput } from "@/lib/validation";
import { resolveDefaultPhoneCountryAlpha2 } from "@/shared/phone";
import { MoneyInput } from "@/components/ui/money-input";
import { rpcApi, rpcQuery } from "@/lib/rpc-client";
import type { PriceListRecord } from "@/lib/price-lists-storage";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";

interface CustomerDialogProps {
  open: boolean;
  onClose: () => void;
  customer?: Customer;
  /** Called after a successful save. The created/updated customer is passed so
   *  callers (e.g. the sidecar quick-add) can flow it back into a host form. */
  onUpdate: (customer?: Customer) => void;
  externalChange?: boolean;
}

const CustomerDialog = ({
  open,
  onClose,
  customer,
  onUpdate,
  externalChange,
}: CustomerDialogProps) => {
  const { toast } = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form state
  const [customerType, setCustomerType] = useState<"individual" | "business">(
    "individual"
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
  const [country, setCountry] = useState(businessCountryAlpha3);
  const [preferredContact, setPreferredContact] = useState<
    "email" | "phone" | "sms"
  >("email");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [notes, setNotes] = useState("");
  const [priceListId, setPriceListId] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  // "" leaves each catalog item's own tax group; a group (an exempt one, say) overrides it.
  const [taxGroupId, setTaxGroupId] = useState("");
  const [priceLists, setPriceLists] = useState<PriceListRecord[]>([]);

  // Reset form when dialog opens/closes or customer changes
  // Price lists are an optional assignment — load them when the dialog opens
  // (imperative read; the dialog is also rendered without an AuthProvider in tests).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void rpcQuery<PriceListRecord[]>(rpcApi.priceLists.listPriceLists, {})
      .then((lists) => {
        if (!cancelled) setPriceLists(lists ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      if (customer) {
        // Editing existing customer
        setCustomerType(customer.customer_type);
        setFullName(customer.full_name);
        setCompanyName(customer.company_name || "");
        setTaxId(customer.tax_id || "");
        setTaxOffice(customer.tax_office || "");
        setEmail(customer.email || "");
        setPhone(customer.phone || "");
        setAddress(customer.address || "");
        setCity(customer.city || "");
        setPostalCode(customer.postal_code || "");
        setCountry(customer.country);
        setPreferredContact(customer.preferred_contact_method);
        setMarketingConsent(customer.marketing_consent);
        setNotes(customer.notes || "");
        setPriceListId(customer.price_list_id || "");
        setCreditLimit(customer.credit_limit == null ? "" : String(customer.credit_limit));
        setTaxGroupId(customer.tax_group_id || "");
      } else {
        // Adding new customer - reset form
        setCustomerType("individual");
        setFullName("");
        setCompanyName("");
        setTaxId("");
        setTaxOffice("");
        setEmail("");
        setPhone("");
        setAddress("");
        setCity("");
        setPostalCode("");
        setCountry(businessCountryAlpha3());
        setPreferredContact("email");
        setMarketingConsent(false);
        setNotes("");
        setPriceListId("");
        setCreditLimit("");
        setTaxGroupId("");
      }
    }
  }, [open, customer]);

  const taxIdHint = taxIdWarning(country, taxId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    markLocalFirstTiming("CustomerDialog submit start", {
      mode: customer ? "edit" : "create",
    });

    const validation = validateInput(customerSchema, {
      customer_type: customerType,
      full_name: sanitizeText(fullName, 200),
      company_name: sanitizeText(companyName, 200) || undefined,
      // Saved as typed: the tax-ID check only warns (taxIdHint).
      tax_id: taxId.trim() || undefined,
      tax_office: sanitizeText(taxOffice, 100) || undefined,
      email: sanitizeEmail(email, 255) || undefined,
      phone: sanitizeText(phone, 30) || undefined,
      address: sanitizeText(address, 255) || undefined,
      city: sanitizeText(city, 100) || undefined,
      postal_code: sanitizeText(postalCode, 20) || undefined,
      country: sanitizeText(country, 100),
      preferred_contact_method: preferredContact,
      marketing_consent: marketingConsent,
      notes: sanitizeText(notes, 2000) || undefined,
    });

    if (!validation.success) {
      toast({
        title: t("Validation error"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const customerData = {
        customer_type: validation.data.customer_type,
        full_name: validation.data.full_name,
        company_name: validation.data.company_name || null,
        tax_id: validation.data.tax_id || null,
        tax_office: validation.data.tax_office || null,
        email: validation.data.email || null,
        phone: validation.data.phone || null,
        address: validation.data.address || null,
        city: validation.data.city || null,
        postal_code: validation.data.postal_code || null,
        country: validation.data.country,
        preferred_contact_method: validation.data.preferred_contact_method,
        marketing_consent: validation.data.marketing_consent,
        notes: validation.data.notes || null,
        price_list_id: priceListId || null,
        credit_limit: creditLimit.trim() === "" ? null : Number(creditLimit),
        tax_group_id: taxGroupId || null,
      };

      let savedCustomer: Customer | undefined;
      if (customer) {
        await updateCustomer(customer.id, { ...customerData, version: customer.version });
        toast({
          title: t("Changes saved"),
          description: t("Customer updated successfully"),
        });
      } else {
        savedCustomer = await saveCustomer(customerData);
        toast({
          title: t("Changes saved"),
          description: t("Customer added successfully"),
        });
      }

      onUpdate(savedCustomer);
      markLocalFirstTiming("CustomerDialog close", {
        mode: customer ? "edit" : "create",
      });
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: customer
          ? t("Failed to update customer")
          : t("Failed to add customer"),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
    >
      <FormDialogShell
        module="customers"
        contentClassName="max-w-3xl"
        title={customer ? t("Edit Customer") : t("Add Customer")}
      >
        <form onSubmit={handleSubmit}>
          {externalChange && <ExternalChangeBanner />}
          <TabbedFormShell
            defaultValue="basic"
            listClassName="grid w-full flex-shrink-0 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
            triggers={
              <>
                <TabsTrigger value="basic"><Info />{t("Basic Info")}</TabsTrigger>
                <TabsTrigger value="contact"><Phone />{t("Contact Details")}</TabsTrigger>
                <TabsTrigger value="preferences"><SlidersHorizontal />{t("Preferences")}</TabsTrigger>
              </>
            }
          >
            {/* Basic Info Tab */}
            <TabbedFormContent
              value="basic"
              className="space-y-4"
            >
              {/* Customer Type */}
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
                    <SelectItem value="individual">
                      {t("Individual")}
                    </SelectItem>
                    <SelectItem value="business">{t("Business")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>

              {/* Full Name */}
              <Field>
                <FieldLabel htmlFor="fullName">
                  {t("Full Name")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="fullName"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t("Enter customer name")}
                  maxLength={200}
                  required
                />
              </Field>

              {/* Company Name (for business) */}
              {customerType === "business" && (
                <Field>
                  <FieldLabel htmlFor="companyName">{t("Company Name")}</FieldLabel>
                  <Input
                    id="companyName"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder={t("Enter company name")}
                    maxLength={200}
                  />
                </Field>
              )}

              {/* Tax ID */}
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="taxId">{t("Tax ID (ΑΦΜ)")}</FieldLabel>
                  <Input
                    id="taxId"
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value)}
                    placeholder={t("Enter tax ID")}
                    maxLength={30}
                    aria-describedby={taxIdHint ? "taxId-warning" : undefined}
                  />
                  {taxIdHint && <FieldWarning id="taxId-warning">{taxIdHint}</FieldWarning>}
                </Field>

                {/* Tax Office */}
                <Field>
                  <FieldLabel htmlFor="taxOffice">{t("Tax Office (Δ.Ο.Υ.)")}</FieldLabel>
                  <Input
                    id="taxOffice"
                    value={taxOffice}
                    onChange={(e) => setTaxOffice(e.target.value)}
                    placeholder={t("Enter tax office")}
                    maxLength={100}
                  />
                </Field>
              </div>
            </TabbedFormContent>

            {/* Contact Details Tab */}
            <TabbedFormContent
              value="contact"
              className="space-y-4"
            >
              {/* Email */}
              <Field>
                <FieldLabel htmlFor="email">{t("Email")}</FieldLabel>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("Enter email address")}
                  maxLength={255}
                />
              </Field>

              {/* Phone */}
              <Field>
                <FieldLabel htmlFor="phone">{t("Phone")}</FieldLabel>
                <PhoneInput
                  id="phone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder={t("Enter phone number")}
                  defaultCountry={resolveDefaultPhoneCountryAlpha2({
                    country,
                    rawInput: phone,
                  })}
                />
              </Field>

              <AddressFields
                idPrefix="customer"
                value={{ address, city, postalCode, country }}
                onChange={(patch) => {
                  if (patch.address !== undefined) setAddress(patch.address);
                  if (patch.city !== undefined) setCity(patch.city);
                  if (patch.postalCode !== undefined) setPostalCode(patch.postalCode);
                  if (patch.country !== undefined) setCountry(patch.country || businessCountryAlpha3());
                }}
                countryRequired
              />
            </TabbedFormContent>

            {/* Preferences Tab */}
            <TabbedFormContent
              value="preferences"
              className="space-y-4"
            >
              {/* Preferred Contact Method + Marketing Consent */}
              <div className="grid gap-4 md:grid-cols-2">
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

                <Field className="flex items-center justify-between space-x-2 md:self-end md:pb-1">
                  <FieldLabel
                    htmlFor="marketingConsent"
                    className="cursor-pointer"
                  >
                    {t("Marketing Consent")}
                  </FieldLabel>
                  <Switch
                    id="marketingConsent"
                    checked={marketingConsent}
                    onCheckedChange={setMarketingConsent}
                  />
                </Field>
              </div>

              {/* Pricing & credit */}
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="priceListId">{t("Price list")}</FieldLabel>
                  <Select
                    value={priceListId || "__none__"}
                    onValueChange={(v) => setPriceListId(v === "__none__" ? "" : v)}
                  >
                    <SelectTrigger id="priceListId">
                      <SelectValue placeholder={t("Default prices")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{t("Default prices")}</SelectItem>
                      {priceLists.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="creditLimit">{t("Credit limit")}</FieldLabel>
                  <MoneyInput
                    id="creditLimit"
                    inputMode="decimal"
                    value={creditLimit}
                    onChange={(e) => setCreditLimit(e.target.value)}
                    placeholder={t("No limit")}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="customerTaxGroupId">{t("Tax group")}</FieldLabel>
                  <TaxGroupSelect
                    id="customerTaxGroupId"
                    value={taxGroupId}
                    onChange={setTaxGroupId}
                    inheritLabel={t("Each item's own tax group")}
                  />
                </Field>
              </div>

              {/* Notes */}
              <Field>
                <FieldLabel htmlFor="notes">{t("Notes")}</FieldLabel>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t(
                    "Enter any additional notes about this customer"
                  )}
                  maxLength={2000}
                  rows={5}
                />
              </Field>
            </TabbedFormContent>

          </TabbedFormShell>

          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
            >
              <X />
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
            >
              {customer ? <Save /> : <Plus />}
              {isSubmitting
                ? t("Saving...")
                : customer
                ? t("Update Customer")
                : t("Add Customer")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
};

export default CustomerDialog;
