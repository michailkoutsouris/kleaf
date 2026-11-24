import { useState, useEffect } from "react";
import { Dialog } from "@/components/ui/dialog";
import { AddressAutocomplete } from "@/components/ui/address-autocomplete";
import { Button } from "@/components/ui/button";
import { CurrencySelect } from "@/components/ui/currency-select";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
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
import { getLanguage, t } from "@/lib/i18n";
import { measureAsync } from "@/lib/performanceMarks";
import {
  Plus,
  Trash2,
  Star,
  User,
  Users,
  Info,
  Phone,
  Wallet,
  X,
  Save,
} from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { TabbedFormContent, TabbedFormShell } from "@/components/ui/tabbed-form-shell";
import { EditableCollectionSection } from "@/components/ui/editable-collection-section";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { sanitizeEmail, sanitizeTaxId, sanitizeText } from "@/lib/sanitize";
import { inventorySupplierProfileSchema, validateInput } from "@/lib/validation";
import { cn } from "@/lib/utils";
import {
  addressValueToSupplierFields,
  buildSupplierAddressValue,
} from "@/shared/address";
import { resolveDefaultPhoneCountryAlpha2 } from "@/shared/phone";

interface SupplierDialogProps {
  open: boolean;
  onClose: () => void;
  supplier?: InventorySupplier;
  /** Receives the created/updated supplier so callers (sidecar quick-add) can
   *  flow it back into a host form. */
  onUpdate: (supplier?: InventorySupplier) => void;
}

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
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);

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
  const [addressSearchInput, setAddressSearchInput] = useState("");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [country, setCountry] = useState("GRC");
  const addressLanguage = getLanguage() === "el" ? "el" : "en";

  // Form state - Financial
  const [paymentTerms, setPaymentTerms] =
    useState<InventorySupplierPaymentTerms>("net_30");
  const [paymentMethod, setPaymentMethod] =
    useState<InventorySupplierPaymentMethod>("bank_transfer");
  const [creditLimit, setCreditLimit] = useState<string>("");
  const [currency, setCurrency] = useState("EUR");
  const [bankName, setBankName] = useState("");
  const [bankIban, setBankIban] = useState("");

  // Form state - Contacts
  const [contacts, setContacts] = useState<InventorySupplierContact[]>([]);

  // Load supplier details when editing (to get contacts)
  useEffect(() => {
    const loadSupplierDetails = async () => {
      if (open && supplier?.id) {
        setIsLoadingDetails(true);
        try {
          const details = await getInventorySupplierById(supplier.id);
          if (details?.contacts) {
            setContacts(details.contacts);
          }
        } catch (error) {
          console.error("Error loading supplier details:", error);
        } finally {
          setIsLoadingDetails(false);
        }
      }
    };

    loadSupplierDetails();
  }, [open, supplier?.id]);

  // Reset form when dialog opens/closes or supplier changes
  useEffect(() => {
    if (open) {
      if (supplier) {
        // Editing existing supplier
        setName(supplier.name);
        setLegalName(supplier.legalName || "");
        setTaxId(supplier.taxId || "");
        setTaxOffice(supplier.taxOffice || "");
        setSupplierType(supplier.supplierType);
        setNotes(supplier.notes || "");
        setRating(supplier.rating || 0);
        setEmail(supplier.email || "");
        setPhone(supplier.phone || "");
        setMobile(supplier.mobile || "");
        setWebsite(supplier.website || "");
        setAddress(supplier.address || "");
        setAddressSearchInput("");
        setCity(supplier.city || "");
        setPostalCode(supplier.postalCode || "");
        setCountry(supplier.country || "GRC");
        setPaymentTerms(supplier.paymentTerms);
        setPaymentMethod(supplier.paymentMethod);
        setCreditLimit(supplier.creditLimit?.toString() || "");
        setCurrency(supplier.currency || organizationCurrency);
        setBankName(supplier.bankName || "");
        setBankIban(supplier.bankIban || "");
        // Contacts loaded separately
      } else {
        // Adding new supplier - reset form
        setName("");
        setLegalName("");
        setTaxId("");
        setTaxOffice("");
        setSupplierType("wholesaler");
        setNotes("");
        setRating(0);
        setEmail("");
        setPhone("");
        setMobile("");
        setWebsite("");
        setAddress("");
        setAddressSearchInput("");
        setCity("");
        setPostalCode("");
        setCountry("GRC");
        setPaymentTerms("net_30");
        setPaymentMethod("bank_transfer");
        setCreditLimit("");
        setCurrency(organizationCurrency);
        setBankName("");
        setBankIban("");
        setContacts([]);
      }
    }
  }, [open, organizationCurrency, supplier]);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      toast({
        title: t("Couldn't save changes"),
        description: t("Supplier name is required"),
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);

    try {
      const validation = validateInput(inventorySupplierProfileSchema, {
        name: sanitizeText(name, 100),
        legalName: sanitizeText(legalName, 200) || undefined,
        taxId: sanitizeTaxId(taxId) || undefined,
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
        currency: sanitizeText(currency, 10) || organizationCurrency,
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
            <Star
              className={cn(
                "h-5 w-5",
                star <= rating
                  ? "korvin-dialog-rating-active"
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
        module="suppliers-orders"
        contentClassName="max-w-4xl"
        title={supplier ? t("Edit Supplier") : t("Add Supplier")}
      >
        <form onSubmit={handleSubmit}>
          <TabbedFormShell
            defaultValue="basic"
            listClassName="grid w-full flex-shrink-0 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
            triggers={
              <>
                <TabsTrigger value="basic">
                  <Info />
                  {t("Basic Info")}
                </TabsTrigger>
                <TabsTrigger value="contact">
                  <Phone />
                  {t("Contact")}
                </TabsTrigger>
                <TabsTrigger value="financial">
                  <Wallet />
                  {t("Financial")}
                </TabsTrigger>
                <TabsTrigger value="contacts">
                  <Users />
                  {t("People")} ({contacts.length})
                </TabsTrigger>
              </>
            }
          >
            {/* Basic Info Tab */}
            <TabbedFormContent
              value="basic"
              className="space-y-4"
            >
              {/* Name */}
              <Field>
                <FieldLabel htmlFor="name">
                  {t("Supplier Name")}{" "}
                  <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("Enter supplier name")}
                  maxLength={100}
                  required
                />
              </Field>

              {/* Legal Name */}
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
                {/* Tax ID */}
                <Field>
                  <FieldLabel htmlFor="taxId">{t("Tax ID (ΑΦΜ)")}</FieldLabel>
                  <Input
                    id="taxId"
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value)}
                    placeholder={t("Enter tax ID")}
                    maxLength={30}
                  />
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

              <div className="grid gap-4 md:grid-cols-2">
                {/* Supplier Type */}
                <Field>
                  <FieldLabel>{t("Supplier Type")}</FieldLabel>
                  <Select
                    value={supplierType}
                    onValueChange={(value: InventorySupplierType) =>
                      setSupplierType(value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manufacturer">
                        {t("Manufacturer")}
                      </SelectItem>
                      <SelectItem value="distributor">
                        {t("Distributor")}
                      </SelectItem>
                      <SelectItem value="wholesaler">
                        {t("Wholesaler")}
                      </SelectItem>
                      <SelectItem value="retailer">{t("Retailer")}</SelectItem>
                      <SelectItem value="service_provider">
                        {t("Service Provider")}
                      </SelectItem>
                      <SelectItem value="other">{t("Other")}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                {/* Rating */}
                <Field>
                  <FieldLabel>{t("Rating")}</FieldLabel>
                  {renderRatingStars()}
                </Field>
              </div>

              {/* Notes */}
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
            </TabbedFormContent>

            {/* Contact Tab */}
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

              <div className="grid gap-4 md:grid-cols-2">
                {/* Phone */}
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

                {/* Mobile */}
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

              {/* Website */}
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

              {/* Address */}
              <Field>
                <FieldLabel htmlFor="supplier-address-autocomplete">{t("Address")}</FieldLabel>
                <AddressAutocomplete
                  id="supplier-address-autocomplete"
                  address={buildSupplierAddressValue(
                    {
                      address,
                      city,
                      postalCode,
                      country,
                    },
                    addressLanguage,
                  )}
                  setAddress={(nextAddress) => {
                    const nextFields = addressValueToSupplierFields(nextAddress);
                    setAddress(nextFields.address);
                    setCity(nextFields.city);
                    setPostalCode(nextFields.postalCode);
                    setCountry(nextFields.country);
                  }}
                  searchInput={addressSearchInput}
                  setSearchInput={setAddressSearchInput}
                  dialogTitle={t("Address details")}
                  placeholder={t("Enter street address")}
                  preserveCountryOnClear
                />
              </Field>
            </TabbedFormContent>

            {/* Financial Tab */}
            <TabbedFormContent
              value="financial"
              className="space-y-4"
            >
              <div className="grid gap-4 md:grid-cols-2">
                {/* Payment Terms */}
                <Field>
                  <FieldLabel>{t("Payment Terms")}</FieldLabel>
                  <Select
                    value={paymentTerms}
                    onValueChange={(value: InventorySupplierPaymentTerms) =>
                      setPaymentTerms(value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_TERMS.map((term) => (
                        <SelectItem
                          key={term.value}
                          value={term.value}
                        >
                          {t(term.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                {/* Payment Method */}
                <Field>
                  <FieldLabel>{t("Payment Method")}</FieldLabel>
                  <Select
                    value={paymentMethod}
                    onValueChange={(value: InventorySupplierPaymentMethod) =>
                      setPaymentMethod(value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((method) => (
                        <SelectItem
                          key={method.value}
                          value={method.value}
                        >
                          {t(method.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {/* Credit Limit */}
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

                {/* Currency */}
                <Field>
                  <FieldLabel htmlFor="currency">{t("Currency")}</FieldLabel>
                  <CurrencySelect
                    id="currency"
                    value={currency}
                    onValueChange={setCurrency}
                  />
                </Field>
              </div>

              {/* Bank Details */}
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
            </TabbedFormContent>

            {/* Contacts/People Tab */}
            <TabbedFormContent
              value="contacts"
              className="space-y-4"
            >
              {isLoadingDetails ? (
                <div className="text-center py-4 text-muted-foreground">
                  {t("Loading contacts...")}
                </div>
              ) : (
                <EditableCollectionSection
                  description={t("Add contact people for this supplier")}
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleAddContact}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      {t("Add Contact")}
                    </Button>
                  }
                  isEmpty={contacts.length === 0}
                  emptyState={
                    <div className="korvin-dialog-empty py-8 text-center">
                      <User className="h-12 w-12 mx-auto mb-2 opacity-50" />
                      <p>{t("No contacts added yet")}</p>
                      <p className="text-sm">
                        {t("Click 'Add Contact' to add supplier contacts")}
                      </p>
                    </div>
                  }
                  bodyClassName="space-y-4"
                >
                  {contacts.map((contact, index) => (
                    <Card key={index}>
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <CardTitle className="text-sm font-medium flex items-center gap-2 font-heading">
                            {contact.name || t("Contact")}
                            {contact.isPrimary ? (
                              <Badge icon={Star} variant="default">
                                {t("Primary")}
                              </Badge>
                            ) : (
                              <Badge variant="secondary">{t("Secondary")}</Badge>
                            )}
                          </CardTitle>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveContact(index)}
                            className="korvin-dialog-danger-action"
                            aria-label={t("Remove contact")}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <div className="grid gap-3 md:grid-cols-2">
                          <Field>
                            <FieldLabel>{t("Name")}</FieldLabel>
                            <Input
                              value={contact.name}
                              onChange={(e) =>
                                handleContactChange(index, "name", e.target.value)
                              }
                              placeholder={t("Contact name")}
                              maxLength={100}
                              className="h-8"
                            />
                          </Field>
                          <Field>
                            <FieldLabel>{t("Role")}</FieldLabel>
                            <Input
                              value={contact.role || ""}
                              onChange={(e) =>
                                handleContactChange(index, "role", e.target.value)
                              }
                              placeholder={t("e.g., Sales Manager")}
                              maxLength={100}
                              className="h-8"
                            />
                          </Field>
                        </div>

                        <div className="grid gap-3 md:grid-cols-3">
                          <Field>
                            <FieldLabel>{t("Email")}</FieldLabel>
                            <Input
                              type="email"
                              value={contact.email || ""}
                              onChange={(e) =>
                                handleContactChange(index, "email", e.target.value)
                              }
                              placeholder={t("Email")}
                              maxLength={255}
                              className="h-8"
                            />
                          </Field>
                          <Field>
                            <FieldLabel>{t("Phone")}</FieldLabel>
                            <PhoneInput
                              value={contact.phone || ""}
                              onChange={(e) =>
                                handleContactChange(index, "phone", e.target.value)
                              }
                              placeholder={t("Phone")}
                              defaultCountry={resolveDefaultPhoneCountryAlpha2({
                                country,
                                rawInput: contact.phone,
                              })}
                              className="h-8"
                            />
                          </Field>
                          <Field>
                            <FieldLabel>{t("Mobile")}</FieldLabel>
                            <PhoneInput
                              value={contact.mobile || ""}
                              onChange={(e) =>
                                handleContactChange(index, "mobile", e.target.value)
                              }
                              placeholder={t("Mobile")}
                              defaultCountry={resolveDefaultPhoneCountryAlpha2({
                                country,
                                rawInput: contact.mobile,
                              })}
                              className="h-8"
                            />
                          </Field>
                        </div>

                        <div className="flex items-center justify-between pt-1">
                          <div className="flex items-center space-x-2">
                            <Switch
                              id={`primary-${index}`}
                              checked={contact.isPrimary || false}
                              onCheckedChange={(checked) =>
                                handleContactChange(index, "isPrimary", checked)
                              }
                            />
                            <FieldLabel
                              htmlFor={`primary-${index}`}
                              className="cursor-pointer"
                            >
                              {t("Primary Contact")}
                            </FieldLabel>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </EditableCollectionSection>
              )}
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
              disabled={isSubmitting || isLoadingDetails}
            >
              {supplier ? <Save /> : <Plus />}
              {isSubmitting
                ? t("Saving...")
                : supplier
                ? t("Update Supplier")
                : t("Add Supplier")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
};

export default SupplierDialog;
