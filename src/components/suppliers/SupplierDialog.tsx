import { useState, useEffect, useRef } from "react";
import { Dialog } from "@/components/ui/dialog";
import { AddressFields } from "@/components/ui/address-fields";
import { Button } from "@/components/ui/button";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PhoneInput } from "@/components/ui/phone-input";
import { DataTableErrorState } from "@/components/ui/data-table-state";
import { Field, FieldError, FieldLabel, FieldSection, FieldToggle, FieldWarning } from "@/components/ui/field";
import { LineItemActions, LineItemList, LineItemRow } from "@/components/ui/line-items";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  saveInventorySupplier,
  getInventorySupplierById,
  type InventorySupplier,
  type InventorySupplierContact,
  type InventorySupplierType,
  type InventorySupplierPaymentMethod,
  type InventorySupplierPaymentTerms,
} from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { businessCountryAlpha3 } from "@/lib/business-countries";
import { t } from "@/lib/i18n";
import { measureAsync } from "@/lib/performanceMarks";
import { PlusIcon, TrashIcon, StarIcon, XIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { taxIdWarning } from "@/lib/tax-id-warning";
import { inventorySupplierProfileSchema, validateInput } from "@/lib/validation";
import { cn } from "@/lib/utils";
import { resolveDefaultPhoneCountryAlpha2 } from "@/shared/phone";

interface SupplierDialogProps {
  open: boolean;
  onClose: () => void;
  supplier?: InventorySupplier;
  /** Receives the created/updated supplier so callers (sidecar quick-add) can
   *  flow it back into a host form. */
  onUpdate: (supplier?: InventorySupplier) => void;
}

const SUPPLIER_TYPES: InventorySupplierType[] = [
  "manufacturer",
  "distributor",
  "wholesaler",
  "retailer",
  "service_provider",
  "other",
];

const PAYMENT_METHODS: {
  value: InventorySupplierPaymentMethod;
  label: string;
}[] = [
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "cash", label: "Cash" },
  { value: "check", label: "Check" },
  { value: "credit_card", label: "Credit Card" },
  { value: "other", label: "Other" },
];

const PAYMENT_TERMS: {
  value: InventorySupplierPaymentTerms;
  label: string;
}[] = [
  { value: "immediate", label: "Immediate" },
  { value: "net_7", label: "Net 7 days" },
  { value: "net_15", label: "Net 15 days" },
  { value: "net_30", label: "Net 30 days" },
  { value: "net_45", label: "Net 45 days" },
  { value: "net_60", label: "Net 60 days" },
  { value: "net_90", label: "Net 90 days" },
  { value: "custom", label: "Custom" },
];

const SupplierDialog = ({
  open,
  onClose,
  supplier,
  onUpdate,
}: SupplierDialogProps) => {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [contactsFor, setContactsFor] = useState<string | null>(null);
  const [contactsFailed, setContactsFailed] = useState(false);
  const [contactsAttempt, setContactsAttempt] = useState(0);
  // Shown under the name once a save is refused for it, and cleared as it is typed.
  const [nameError, setNameError] = useState<string>();
  const formRef = useRef<HTMLFormElement>(null);

  // Form state - Basic Info
  const [name, setName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [taxOffice, setTaxOffice] = useState("");
  const [supplierType, setSupplierType] =
    useState<InventorySupplierType>("wholesaler");
  const [notes, setNotes] = useState("");
  const [rating, setRating] = useState<number>(0);

  // Form state - Contact
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [mobile, setMobile] = useState("");
  const [website, setWebsite] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [country, setCountry] = useState(businessCountryAlpha3);

  // Form state - Financial
  const [paymentTerms, setPaymentTerms] =
    useState<InventorySupplierPaymentTerms>("net_30");
  const [paymentMethod, setPaymentMethod] =
    useState<InventorySupplierPaymentMethod>("bank_transfer");
  const [creditLimit, setCreditLimit] = useState<string>("");
  const [currency, setCurrency] = useState<string | null>(null);
  const [bankName, setBankName] = useState("");
  const [bankIban, setBankIban] = useState("");

  // Form state - Contacts
  const [contacts, setContacts] = useState<InventorySupplierContact[]>([]);

  // The form is filled while rendering, not in an effect, so each field mounts
  // with the supplier's value: a phone field writes a calling code into an
  // empty value as it mounts, which an effect's later fill would lose to.
  // Keyed on the supplier's id, not the object: the list reading it again in the
  // background must not take what is being typed.
  const [filledFor, setFilledFor] = useState<{ open: boolean; id?: string }>({ open: false });
  if (filledFor.open !== open || filledFor.id !== supplier?.id) {
    setFilledFor({ open, id: supplier?.id });
    if (open) {
      setNameError(undefined);
      // The people are read separately below; the previous supplier's must not stay.
      setContacts([]);
      setContactsFor(null);
      setContactsFailed(false);
      setName(supplier?.name ?? "");
      setLegalName(supplier?.legalName || "");
      setTaxId(supplier?.taxId || "");
      setTaxOffice(supplier?.taxOffice || "");
      // A record made outside this form (an import, an older file) can carry a
      // value the lists below lack: it opens on the neutral choice and can be saved.
      setSupplierType(
        supplier ? (SUPPLIER_TYPES.includes(supplier.supplierType) ? supplier.supplierType : "other") : "wholesaler",
      );
      setNotes(supplier?.notes || "");
      setRating(supplier?.rating || 0);
      setEmail(supplier?.email || "");
      setPhone(supplier?.phone || "");
      setMobile(supplier?.mobile || "");
      setWebsite(supplier?.website || "");
      setAddress(supplier?.address || "");
      setCity(supplier?.city || "");
      setPostalCode(supplier?.postalCode || "");
      setCountry(supplier?.country || businessCountryAlpha3());
      setPaymentTerms(
        supplier && PAYMENT_TERMS.some((term) => term.value === supplier.paymentTerms) ? supplier.paymentTerms : "net_30",
      );
      setPaymentMethod(
        supplier && PAYMENT_METHODS.some((method) => method.value === supplier.paymentMethod)
          ? supplier.paymentMethod
          : "bank_transfer",
      );
      setCreditLimit(supplier?.creditLimit?.toString() || "");
      setCurrency(supplier?.currency || organizationCurrency);
      setBankName(supplier?.bankName || "");
      setBankIban(supplier?.bankIban || "");
    }
  }

  // A supplier being edited has its people read here. Until they are in, the
  // save waits; if they cannot be read it stays off, since a save writes them.
  const supplierId = supplier?.id;
  const isLoadingDetails = open && Boolean(supplierId) && contactsFor !== supplierId && !contactsFailed;
  useEffect(() => {
    if (!open || !supplierId) return;
    let cancelled = false;
    setContactsFailed(false);
    getInventorySupplierById(supplierId)
      .then((details) => {
        if (cancelled) return;
        setContacts(details?.contacts ?? []);
        setContactsFor(supplierId);
      })
      .catch((error) => {
        console.error("Error loading supplier details:", error);
        if (!cancelled) setContactsFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, supplierId, contactsAttempt]);

  const handleAddContact = () => {
    setContacts([
      ...contacts,
      {
        name: "",
        role: "",
        email: "",
        phone: "",
        mobile: "",
        isPrimary: contacts.length === 0,
        notes: "",
      },
    ]);
  };

  const handleRemoveContact = (index: number) => {
    const newContacts = contacts.filter((_, i) => i !== index);
    // If removed contact was primary, make first contact primary
    if (contacts[index].isPrimary && newContacts.length > 0) {
      newContacts[0].isPrimary = true;
    }
    setContacts(newContacts);
  };

  const handleContactChange = <K extends keyof InventorySupplierContact>(
    index: number,
    field: K,
    value: InventorySupplierContact[K]
  ) => {
    const newContacts = [...contacts];
    if (field === "isPrimary" && value === true) {
      // Only one contact can be primary
      newContacts.forEach((c, i) => {
        c.isPrimary = i === index;
      });
    } else {
      newContacts[index] = {
        ...newContacts[index],
        [field]: value,
      };
    }
    setContacts(newContacts);
  };

  const taxIdHint = taxIdWarning(country, taxId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      setNameError(t("Supplier name is required"));
      formRef.current?.querySelector<HTMLElement>("#name")?.focus();
      return;
    }

    setIsSubmitting(true);

    try {
      const validation = validateInput(inventorySupplierProfileSchema, {
        name: sanitizeText(name, 100),
        legalName: sanitizeText(legalName, 200) || undefined,
        // Saved as typed: the tax-ID check only warns (taxIdHint).
        taxId: taxId.trim() || undefined,
        taxOffice: sanitizeText(taxOffice, 100) || undefined,
        supplierType,
        notes: sanitizeText(notes, 2000) || undefined,
        rating: rating || undefined,
        email: sanitizeEmail(email, 255) || undefined,
        phone: sanitizeText(phone, 30) || undefined,
        mobile: sanitizeText(mobile, 30) || undefined,
        website: sanitizeText(website, 255) || undefined,
        address: sanitizeText(address, 255) || undefined,
        city: sanitizeText(city, 100) || undefined,
        postalCode: sanitizeText(postalCode, 20) || undefined,
        country: sanitizeText(country, 100) || undefined,
        paymentTerms,
        paymentMethod,
        creditLimit: creditLimit ? parseFloat(creditLimit) : undefined,
        currency: sanitizeText(currency ?? "", 10) || organizationCurrency || undefined,
        bankName: sanitizeText(bankName, 200) || undefined,
        bankIban: sanitizeText(bankIban.toUpperCase(), 50) || undefined,
        contacts: contacts
          .filter((c) => c.name.trim())
          .map((c) => ({
            name: sanitizeText(c.name, 100),
            role: sanitizeText(c.role || "", 100) || undefined,
            email: sanitizeEmail(c.email || "", 255) || undefined,
            phone: sanitizeText(c.phone || "", 30) || undefined,
            mobile: sanitizeText(c.mobile || "", 30) || undefined,
            isPrimary: c.isPrimary,
            notes: sanitizeText(c.notes || "", 500) || undefined,
          })),
      });

      if (!validation.success) {
        toast({
          title: t("Couldn't save changes"),
          description: validation.error || t("Please review supplier details"),
          variant: "destructive",
        });
        return;
      }

      const supplierData: Partial<InventorySupplier> = {
        id: supplier?.id,
        version: supplier?.version,
        name: validation.data.name,
        legalName: validation.data.legalName,
        taxId: validation.data.taxId,
        taxOffice: validation.data.taxOffice,
        supplierType: validation.data.supplierType,
        notes: validation.data.notes,
        rating: validation.data.rating,
        email: validation.data.email,
        phone: validation.data.phone,
        mobile: validation.data.mobile,
        website: validation.data.website,
        address: validation.data.address,
        city: validation.data.city,
        postalCode: validation.data.postalCode,
        country: validation.data.country,
        paymentTerms: validation.data.paymentTerms,
        paymentMethod: validation.data.paymentMethod,
        creditLimit: validation.data.creditLimit,
        currency: validation.data.currency,
        bankName: validation.data.bankName,
        bankIban: validation.data.bankIban,
        contacts: validation.data.contacts.map((contact) => ({
          name: contact.name,
          role: contact.role,
          email: contact.email,
          phone: contact.phone,
          mobile: contact.mobile,
          isPrimary: contact.isPrimary,
          notes: contact.notes,
        })),
      };

      const savedSupplier = await measureAsync("suppliers.save", () =>
        saveInventorySupplier(supplierData),
      );

      toast({
        title: t("Changes saved"),
        description: supplier
          ? t("Supplier updated successfully")
          : t("Supplier added successfully"),
          actions: [toastLinks.supplier(savedSupplier.id)],
      });

      onUpdate(savedSupplier);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t(supplier ? "Failed to update supplier" : "Failed to add supplier"),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderRatingStars = () => {
    return (
      <div className="flex h-[var(--control-h)] items-center gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <Button
            key={star}
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setRating(rating === star ? 0 : star)}
            className="h-8 w-8 rounded-sm p-1"
            aria-label={t("Rate") + ` ${star}`}
          >
            <StarIcon
              className={cn(
                "h-5 w-5",
                star <= rating
                  ? "kleaf-dialog-rating-active"
                  : "text-muted-foreground/70 hover:text-foreground",
              )}
            />
          </Button>
        ))}
        {rating > 0 && (
          <span className="ml-2 text-sm text-muted-foreground">{rating}/5</span>
        )}
      </div>
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
    >
      <FormDialogShell
        contentClassName="max-w-3xl"
        title={supplier ? t("Edit Supplier") : t("Add Supplier")}
      >
        {/* noValidate: the fields report their own errors, in the interface language. */}
        <form ref={formRef} onSubmit={handleSubmit} noValidate>
          <FieldSection title={t("Basic Info")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="name">
                  {t("Supplier Name")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (nameError) setNameError(undefined);
                  }}
                  placeholder={t("Enter supplier name")}
                  maxLength={100}
                  aria-required="true"
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? "name-error" : undefined}
                />
                {nameError && <FieldError id="name-error">{nameError}</FieldError>}
              </Field>

              <Field>
                <FieldLabel>{t("Supplier Type")}</FieldLabel>
                <Select
                  value={supplierType}
                  onValueChange={(value: InventorySupplierType) => setSupplierType(value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manufacturer">{t("Manufacturer")}</SelectItem>
                    <SelectItem value="distributor">{t("Distributor")}</SelectItem>
                    <SelectItem value="wholesaler">{t("Wholesaler")}</SelectItem>
                    <SelectItem value="retailer">{t("Retailer")}</SelectItem>
                    <SelectItem value="service_provider">{t("Service Provider")}</SelectItem>
                    <SelectItem value="other">{t("Other")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="legalName">{t("Legal Name")}</FieldLabel>
              <Input
                id="legalName"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder={t("Enter legal/registered name if different")}
                maxLength={200}
              />
            </Field>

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
          </FieldSection>

          <FieldSection title={t("Contact Details")}>
            <div className="grid gap-4 md:grid-cols-2">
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

              <Field>
                <FieldLabel htmlFor="website">{t("Website")}</FieldLabel>
                <Input
                  id="website"
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder={t("https://example.com")}
                  maxLength={255}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="phone">{t("Phone")}</FieldLabel>
                <PhoneInput
                  id="phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t("Enter phone number")}
                  defaultCountry={resolveDefaultPhoneCountryAlpha2({
                    country,
                    rawInput: phone,
                  })}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="mobile">{t("Mobile")}</FieldLabel>
                <PhoneInput
                  id="mobile"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder={t("Enter mobile number")}
                  defaultCountry={resolveDefaultPhoneCountryAlpha2({
                    country,
                    rawInput: mobile,
                  })}
                />
              </Field>
            </div>

            <AddressFields
              idPrefix="supplier"
              value={{ address, city, postalCode, country }}
              onChange={(patch) => {
                if (patch.address !== undefined) setAddress(patch.address);
                if (patch.city !== undefined) setCity(patch.city);
                if (patch.postalCode !== undefined) setPostalCode(patch.postalCode);
                if (patch.country !== undefined) setCountry(patch.country);
              }}
            />
          </FieldSection>

          <FieldSection title={t("People")} description={t("Add contact people for this supplier")}>
            {contactsFailed ? (
              <DataTableErrorState onRetry={() => setContactsAttempt((attempt) => attempt + 1)} />
            ) : isLoadingDetails ? (
              <div aria-busy="true" className="space-y-2">
                <Skeleton className="h-8" />
                <Skeleton className="h-8" />
              </div>
            ) : (
              <>
                {contacts.length > 0 ? (
                  <LineItemList>
                    {contacts.map((contact, index) => (
                      <LineItemRow key={index}>
                        <div className="grid items-start gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                          <Field>
                            <FieldLabel htmlFor={`contact-name-${index}`}>{t("Name")}</FieldLabel>
                            <Input
                              id={`contact-name-${index}`}
                              value={contact.name}
                              onChange={(e) => handleContactChange(index, "name", e.target.value)}
                              placeholder={t("Contact name")}
                              maxLength={100}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor={`contact-role-${index}`}>{t("Role")}</FieldLabel>
                            <Input
                              id={`contact-role-${index}`}
                              value={contact.role || ""}
                              onChange={(e) => handleContactChange(index, "role", e.target.value)}
                              placeholder={t("e.g., Sales Manager")}
                              maxLength={100}
                            />
                          </Field>
                          <LineItemActions>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => handleRemoveContact(index)}
                              className="kleaf-dialog-danger-action"
                              aria-label={t("Remove contact")}
                            >
                              <TrashIcon />
                            </Button>
                          </LineItemActions>
                        </div>
                        <div className="grid gap-3 md:grid-cols-3">
                          <Field>
                            <FieldLabel htmlFor={`contact-email-${index}`}>{t("Email")}</FieldLabel>
                            <Input
                              id={`contact-email-${index}`}
                              type="email"
                              value={contact.email || ""}
                              onChange={(e) => handleContactChange(index, "email", e.target.value)}
                              maxLength={255}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor={`contact-phone-${index}`}>{t("Phone")}</FieldLabel>
                            <PhoneInput
                              id={`contact-phone-${index}`}
                              value={contact.phone || ""}
                              onChange={(e) => handleContactChange(index, "phone", e.target.value)}
                              defaultCountry={resolveDefaultPhoneCountryAlpha2({
                                country,
                                rawInput: contact.phone,
                              })}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor={`contact-mobile-${index}`}>{t("Mobile")}</FieldLabel>
                            <PhoneInput
                              id={`contact-mobile-${index}`}
                              value={contact.mobile || ""}
                              onChange={(e) => handleContactChange(index, "mobile", e.target.value)}
                              defaultCountry={resolveDefaultPhoneCountryAlpha2({
                                country,
                                rawInput: contact.mobile,
                              })}
                            />
                          </Field>
                        </div>
                        <FieldToggle htmlFor={`primary-${index}`} label={t("Primary Contact")}>
                          <Switch
                            id={`primary-${index}`}
                            checked={contact.isPrimary || false}
                            onCheckedChange={(checked) => handleContactChange(index, "isPrimary", checked)}
                          />
                        </FieldToggle>
                      </LineItemRow>
                    ))}
                  </LineItemList>
                ) : null}
                <div>
                  <Button type="button" variant="outline" onClick={handleAddContact}>
                    <PlusIcon />
                    {t("Add Contact")}
                  </Button>
                </div>
              </>
            )}
          </FieldSection>

          <FieldSection title={t("Financial")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Payment Terms")}</FieldLabel>
                <Select
                  value={paymentTerms}
                  onValueChange={(value: InventorySupplierPaymentTerms) => setPaymentTerms(value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_TERMS.map((term) => (
                      <SelectItem key={term.value} value={term.value}>
                        {t(term.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel>{t("Payment Method")}</FieldLabel>
                <Select
                  value={paymentMethod}
                  onValueChange={(value: InventorySupplierPaymentMethod) => setPaymentMethod(value)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAYMENT_METHODS.map((method) => (
                      <SelectItem key={method.value} value={method.value}>
                        {t(method.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="creditLimit">{t("Credit Limit")}</FieldLabel>
                <MoneyInput
                  id="creditLimit"
                  currencyCode={currency}
                  min={0}
                  max="99999999.99"
                  step="0.01"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  placeholder={t("Enter credit limit")}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="currency">{t("Currency")}</FieldLabel>
                <CurrencySelect
                  id="currency"
                  value={currency ?? undefined}
                  onValueChange={setCurrency}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="bankName">{t("Bank Name")}</FieldLabel>
                <Input
                  id="bankName"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder={t("Enter bank name")}
                  maxLength={200}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="bankIban">{t("IBAN")}</FieldLabel>
                <Input
                  id="bankIban"
                  value={bankIban}
                  onChange={(e) => setBankIban(e.target.value.toUpperCase())}
                  placeholder={t("Enter IBAN")}
                  maxLength={50}
                />
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Notes")}>
            <Field>
              <FieldLabel>{t("Rating")}</FieldLabel>
              {renderRatingStars()}
            </Field>

            <Field>
              <FieldLabel htmlFor="notes">{t("Notes")}</FieldLabel>
              <Textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("Enter any additional notes")}
                maxLength={2000}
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
            {/* Its contacts are saved with it, so it waits for them to be read. */}
            <Button type="submit" loading={isSubmitting} disabled={isLoadingDetails || contactsFailed}>
              {supplier ? <FloppyDiskIcon /> : <PlusIcon />}
              {supplier ? t("Update Supplier") : t("Add Supplier")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
};

export default SupplierDialog;
