import { useState, useId } from "react";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { AddressFields } from "@/components/ui/address-fields";
import { TaxIdFields } from "@/components/ui/tax-id-fields";
import { Button } from "@/components/ui/button";
import { CurrencyPicker } from "@/components/ui/currency-picker";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { PhoneInput } from "@/components/ui/phone-input";
import {
  Field,
  FieldError,
  FieldLabel,
  FieldRow,
  FieldSection,
  FieldToggle,
  NotesSection,
  useFormFill,
} from "@/components/ui/field";
import { LineItemActions, LineItemFields, LineItemList, LineItemRow } from "@/components/ui/line-items";
import { LinesSkeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  saveInventorySupplier,
  type InventorySupplier,
  type InventorySupplierContact,
} from "./suppliers-storage";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { t } from "@/lib/i18n";
import { chooseOnly, removeKeepingChoice } from "@/lib/single-choice";
import { PlusIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { maxLengths } from "@/lib/validation";
import { SUPPLIER_CONTACT_MAX as CONTACT_MAX, inventorySupplierProfileSchema } from "./form-schemas";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useLineRows } from "@/hooks/use-line-rows";
import {
  SUPPLIER_PAYMENT_METHOD,
  SUPPLIER_PAYMENT_TERMS,
  SUPPLIER_TYPE,
  SupplierRating,
} from "./supplier-ui";
import {
  SUPPLIER_DEFAULTS,
  type SupplierPaymentMethod,
  type SupplierPaymentTerms,
  type SupplierType,
} from "@/shared/vocabularies";
import { ErrorState } from "@/components/ui/state";
import { useSave } from "@/hooks/use-save";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(inventorySupplierProfileSchema);
const emptyContact = (): InventorySupplierContact => ({
  name: "",
  role: "",
  email: "",
  phone: "",
  mobile: "",
  isPrimary: false,
  notes: "",
});

interface SupplierDialogProps {
  open: boolean;
  onClose: () => void;
  supplier?: InventorySupplier;
  /** Receives the created/updated supplier so callers (sidecar quick-add) can
   *  flow it back into a host form. */
  onSaved?: (supplier?: InventorySupplier) => void;
}

const SupplierDialog = ({
  open,
  onClose,
  supplier,
  onSaved,
}: SupplierDialogProps) => {
  const uid = useId();
  const form = useFormErrors();
  const { fields } = form;
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const { saving: isSubmitting, save, conflictDialog } = useSave();
  
  const [name, setName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [taxOffice, setTaxOffice] = useState("");
  const [supplierType, setSupplierType] =
    useState<SupplierType>(SUPPLIER_DEFAULTS.type);
  const [notes, setNotes] = useState("");
  const [rating, setRating] = useState<number>(0);

  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [mobile, setMobile] = useState("");
  const [website, setWebsite] = useState("");
  const [address, setAddress] = useState("");
  const [city, setCity] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [region, setRegion] = useState("");
  const business = useBusiness();
  const [country, setCountry] = useState(business.countryAlpha3);

  const [paymentTerms, setPaymentTerms] =
    useState<SupplierPaymentTerms>(SUPPLIER_DEFAULTS.paymentTerms);
  const [paymentMethod, setPaymentMethod] =
    useState<SupplierPaymentMethod>(SUPPLIER_DEFAULTS.paymentMethod);
  const [creditLimit, setCreditLimit] = useState<string>("");
  const [currency, setCurrency] = useState<string | null>(null);
  const [bankName, setBankName] = useState("");
  const [bankIban, setBankIban] = useState("");

  const contactRows = useLineRows(emptyContact, { keepOne: false });
  const contacts = contactRows.rows;
  // The version the form was filled at: a change made elsewhere meanwhile is a conflict, not overwritten.
  const [version, setVersion] = useState<number>();

  useFormFill(open, [supplier?.id], () => {
    form.reset();
    // The people are read separately below; the previous supplier's must not stay.
    contactRows.reset([]);
    setVersion(supplier?.version);
    setName(supplier?.name ?? "");
    setLegalName(supplier?.legalName || "");
    setTaxId(supplier?.taxId || "");
    setTaxOffice(supplier?.taxOffice || "");
    setSupplierType(supplier?.supplierType ?? SUPPLIER_DEFAULTS.type);
    setNotes(supplier?.notes || "");
    setRating(supplier?.rating || 0);
    setEmail(supplier?.email || "");
    setPhone(supplier?.phone || "");
    setMobile(supplier?.mobile || "");
    setWebsite(supplier?.website || "");
    setAddress(supplier?.address || "");
    setCity(supplier?.city || "");
    setPostalCode(supplier?.postalCode || "");
    setRegion(supplier?.region || "");
    setCountry(supplier?.country || business.countryAlpha3);
    setPaymentTerms(supplier?.paymentTerms ?? SUPPLIER_DEFAULTS.paymentTerms);
    setPaymentMethod(supplier?.paymentMethod ?? SUPPLIER_DEFAULTS.paymentMethod);
    setCreditLimit(supplier?.creditLimit?.toString() || "");
    setCurrency(supplier?.currency || businessCurrency);
    setBankName(supplier?.bankName || "");
    setBankIban(supplier?.bankIban || "");
  });

  // A supplier being edited has its people read here. Until they are in, the
  // save waits; if they cannot be read it stays off, since a save writes them.
  const supplierId = supplier?.id;
  const detailsQuery = useRpcQuery(
    api.suppliers.getSupplier,
    { id: supplierId ?? "" },
    { enabled: open && Boolean(supplierId) },
  );
  const details = supplierId ? detailsQuery.data : undefined;
  const contactsFailed = Boolean(supplierId) && detailsQuery.isError && details === undefined;
  const isLoadingDetails = open && Boolean(supplierId) && details === undefined && !contactsFailed;
  useFormFill(open, [details], () => {
    if (details !== undefined) contactRows.reset(details?.contacts ?? []);
  });

  const handleAddContact = () => {
    contactRows.add({
      ...emptyContact(),
      isPrimary: contacts.length === 0,
    });
  };

  const handleRemoveContact = (index: number) =>
    contactRows.transform((rows) => removeKeepingChoice(rows, index, "isPrimary"));

  const handleContactChange = <K extends keyof InventorySupplierContact>(
    index: number,
    field: K,
    value: InventorySupplierContact[K]
  ) => {
    if (field === "isPrimary" && value === true) {
      contactRows.transform((rows) => chooseOnly(rows, index, "isPrimary"));
      return;
    }
    contactRows.update(index, { [field]: value });
  };


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const data = form.check(inventorySupplierProfileSchema, {
        businessCountry: business.countryAlpha2,
        name: name.trim(),
        legalName: legalName.trim() || undefined,
        // Saved as typed: the tax-ID check only warns (TaxIdFields).
        taxId: taxId.trim() || undefined,
        taxOffice: taxOffice.trim() || undefined,
        supplierType,
        notes: notes.trim() || undefined,
        rating: rating || undefined,
        email: email.trim().toLowerCase() || undefined,
        phone: phone.trim() || undefined,
        mobile: mobile.trim() || undefined,
        website: website.trim() || undefined,
        address: address.trim() || undefined,
        city: city.trim() || undefined,
        postalCode: postalCode.trim() || undefined,
        region: region.trim() || undefined,
        country: country.trim() || undefined,
        paymentTerms,
        paymentMethod,
        creditLimit: creditLimit ? parseFloat(creditLimit) : undefined,
        currency: (currency ?? "").trim() || businessCurrency || undefined,
        bankName: bankName.trim() || undefined,
        bankIban: bankIban.trim() || undefined,
        contacts: contacts
          .filter((c) => c.name.trim())
          .map((c) => ({
            name: c.name.trim(),
            role: (c.role || "").trim() || undefined,
            email: (c.email || "").trim().toLowerCase() || undefined,
            phone: (c.phone || "").trim() || undefined,
            mobile: (c.mobile || "").trim() || undefined,
            isPrimary: c.isPrimary,
            notes: (c.notes || "").trim() || undefined,
          })),
      });

      if (!data) return;

      const supplierData: Parameters<typeof saveInventorySupplier>[0] = {
        id: supplier?.id,
        version,
        name: data.name,
        legalName: data.legalName,
        taxId: data.taxId,
        taxOffice: data.taxOffice,
        supplierType: data.supplierType,
        notes: data.notes,
        rating: data.rating,
        email: data.email,
        phone: data.phone,
        mobile: data.mobile,
        website: data.website,
        address: data.address,
        city: data.city,
        postalCode: data.postalCode,
        region: data.region,
        country: data.country,
        paymentTerms: data.paymentTerms,
        paymentMethod: data.paymentMethod,
        creditLimit: data.creditLimit,
        currency: data.currency,
        bankName: data.bankName,
        bankIban: data.bankIban,
        contacts: data.contacts.map((contact) => ({
          name: contact.name,
          role: contact.role,
          email: contact.email,
          phone: contact.phone,
          mobile: contact.mobile,
          isPrimary: contact.isPrimary,
          notes: contact.notes,
        })),
      };

      await save(
        async (atVersion) => {
          const savedSupplier = await saveInventorySupplier(
            atVersion != null ? { ...supplierData, version: atVersion } : supplierData,
          );
          recordSavedToast("inventory_supplier", { isNew: !supplier, name: savedSupplier.name, id: savedSupplier.id });
          return savedSupplier;
        },
        {
          silent: true,
          onSaved: (savedSupplier) => {
            onSaved?.(savedSupplier);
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
      title={dialogWording("inventory_supplier", !supplier).title}
    >
      <div>
        <FieldSection title={t("Basic info")}>
          <FieldRow>
            <Field name="name">
              <FieldLabel htmlFor={`${uid}-name`} required>
                {t("Supplier name")}
              </FieldLabel>
              <Input
                id={`${uid}-name`}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  form.clear("name");
                }}
                placeholder={t("Enter supplier name")}
                maxLength={MAX.name}
                aria-required="true"
                aria-invalid={form.errors.name ? true : undefined}
                aria-describedby={form.errors.name ? `${uid}-name-error` : undefined}
              />
              {form.errors.name && <FieldError id={`${uid}-name-error`}>{form.errors.name}</FieldError>}
            </Field>

            <Field>
              <FieldLabel>{t("Supplier type")}</FieldLabel>
              <Select
                value={supplierType}
                onValueChange={(value: SupplierType) => setSupplierType(value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={SUPPLIER_TYPE.options()} />
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>

          <Field>
            <FieldLabel htmlFor={`${uid}-legalName`}>{t("Legal name")}</FieldLabel>
            <Input
              id={`${uid}-legalName`}
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              placeholder={t("Enter legal/registered name if different")}
              maxLength={MAX.legalName}
            />
          </Field>

          <TaxIdFields
            country={country}
            taxId={taxId}
            taxOffice={taxOffice}
            onChange={(patch) => {
              if (patch.taxId !== undefined) setTaxId(patch.taxId);
              if (patch.taxOffice !== undefined) setTaxOffice(patch.taxOffice);
            }}
          />
          <Field>
            <FieldLabel>{t("Rating")}</FieldLabel>
            <SupplierRating rating={rating} onChange={setRating} />
          </Field>
        </FieldSection>

        <FieldSection title={t("Contact details")}>
          <FieldRow>
            <Field name="email" invalid={Boolean(form.errors.email)}>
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
                aria-invalid={form.errors.email ? true : undefined}
                aria-describedby={form.errors.email ? `${uid}-email-error` : undefined}
              />
              {form.errors.email && <FieldError id={`${uid}-email-error`}>{form.errors.email}</FieldError>}
            </Field>

            <Field name="website" invalid={Boolean(form.errors.website)}>
              <FieldLabel htmlFor={`${uid}-website`}>{t("Website")}</FieldLabel>
              <Input
                id={`${uid}-website`}
                type="url"
                value={website}
                onChange={(e) => {
                  setWebsite(e.target.value);
                  form.clear("website");
                }}
                placeholder="https://example.com"
                maxLength={MAX.website}
                aria-invalid={form.errors.website ? true : undefined}
                aria-describedby={form.errors.website ? `${uid}-website-error` : undefined}
              />
              {form.errors.website && <FieldError id={`${uid}-website-error`}>{form.errors.website}</FieldError>}
            </Field>

            <Field name="phone" invalid={Boolean(form.errors.phone)}>
              <FieldLabel htmlFor={`${uid}-phone`}>{t("Phone")}</FieldLabel>
              <PhoneInput
                id={`${uid}-phone`}
                value={phone}
                onChange={(value) => {
                  setPhone(value);
                  form.clear("phone");
                }}
                placeholder={t("Enter phone number")}
                country={country}
                aria-invalid={form.errors.phone ? true : undefined}
                aria-describedby={form.errors.phone ? `${uid}-phone-error` : undefined}
              />
              {form.errors.phone && <FieldError id={`${uid}-phone-error`}>{form.errors.phone}</FieldError>}
            </Field>

            <Field name="mobile" invalid={Boolean(form.errors.mobile)}>
              <FieldLabel htmlFor={`${uid}-mobile`}>{t("Mobile")}</FieldLabel>
              <PhoneInput
                id={`${uid}-mobile`}
                value={mobile}
                onChange={(value) => {
                  setMobile(value);
                  form.clear("mobile");
                }}
                placeholder={t("Enter mobile number")}
                country={country}
                aria-invalid={form.errors.mobile ? true : undefined}
                aria-describedby={form.errors.mobile ? `${uid}-mobile-error` : undefined}
              />
              {form.errors.mobile && <FieldError id={`${uid}-mobile-error`}>{form.errors.mobile}</FieldError>}
            </Field>
          </FieldRow>

          <AddressFields
            idPrefix="supplier"
            value={{ address, city, postalCode, region, country }}
            onChange={(patch) => {
              if (patch.address !== undefined) setAddress(patch.address);
              if (patch.city !== undefined) setCity(patch.city);
              if (patch.postalCode !== undefined) setPostalCode(patch.postalCode);
              if (patch.region !== undefined) setRegion(patch.region);
              if (patch.country !== undefined) setCountry(patch.country);
            }}
          />
        </FieldSection>

        <FieldSection title={t("People")} description={t("Add contact people for this supplier")}>
          {contactsFailed ? (
            <ErrorState onRetry={() => void detailsQuery.refetch()} />
          ) : isLoadingDetails ? (
            <LinesSkeleton controls count={2} />
          ) : (
            <>
              {contacts.length > 0 ? (
                <LineItemList>
                  {contacts.map((contact, index) => (
                    <LineItemRow key={contact.key}>
                      <LineItemFields className="grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                        <Field>
                          <FieldLabel htmlFor={`${uid}-contact-name-${contact.key}`}>{t("Name")}</FieldLabel>
                          <Input
                            id={`${uid}-contact-name-${contact.key}`}
                            value={contact.name}
                            onChange={(e) => handleContactChange(index, "name", e.target.value)}
                            placeholder={t("Contact name")}
                            maxLength={CONTACT_MAX.name}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-contact-role-${contact.key}`}>{t("Role")}</FieldLabel>
                          <Input
                            id={`${uid}-contact-role-${contact.key}`}
                            value={contact.role || ""}
                            onChange={(e) => handleContactChange(index, "role", e.target.value)}
                            placeholder={t("e.g., Sales manager")}
                            maxLength={CONTACT_MAX.role}
                          />
                        </Field>
                        <LineItemActions>
                          <Button
                            type="button"
                            variant="danger"
                            size="icon-sm"
                            onClick={() => handleRemoveContact(index)}
                            aria-label={t("Remove contact")}
                          >
                            <TrashIcon />
                          </Button>
                        </LineItemActions>
                      </LineItemFields>
                      <FieldRow columns={3}>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-contact-email-${contact.key}`}>{t("Email")}</FieldLabel>
                          <Input
                            id={`${uid}-contact-email-${contact.key}`}
                            type="email"
                            value={contact.email || ""}
                            onChange={(e) => handleContactChange(index, "email", e.target.value)}
                            maxLength={CONTACT_MAX.email}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-contact-phone-${contact.key}`}>{t("Phone")}</FieldLabel>
                          <PhoneInput
                            id={`${uid}-contact-phone-${contact.key}`}
                            value={contact.phone || ""}
                            onChange={(phone) => handleContactChange(index, "phone", phone)}
                            country={country}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-contact-mobile-${contact.key}`}>{t("Mobile")}</FieldLabel>
                          <PhoneInput
                            id={`${uid}-contact-mobile-${contact.key}`}
                            value={contact.mobile || ""}
                            onChange={(mobile) => handleContactChange(index, "mobile", mobile)}
                            country={country}
                          />
                        </Field>
                      </FieldRow>
                      <FieldToggle htmlFor={`${uid}-primary-${contact.key}`} label={t("Primary contact")}>
                        <Switch
                          id={`${uid}-primary-${contact.key}`}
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
                  {t("Add contact")}
                </Button>
              </div>
            </>
          )}
        </FieldSection>

        <FieldSection title={t("Financial")}>
          <FieldRow>
            <Field>
              <FieldLabel>{t("Payment terms")}</FieldLabel>
              <Select
                value={paymentTerms}
                onValueChange={(value: SupplierPaymentTerms) => setPaymentTerms(value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={SUPPLIER_PAYMENT_TERMS.options()} />
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel>{t("Payment method")}</FieldLabel>
              <Select
                value={paymentMethod}
                onValueChange={(value: SupplierPaymentMethod) => setPaymentMethod(value)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={SUPPLIER_PAYMENT_METHOD.options()} />
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-creditLimit`}>{t("Credit limit")}</FieldLabel>
              <MoneyInput
                id={`${uid}-creditLimit`}
                currencyCode={currency}
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                placeholder={t("Enter credit limit")}
              />
            </Field>

            <CurrencyPicker id={`${uid}-currency`} label={t("Currency")} value={currency ?? ""} onChange={setCurrency} />

            <Field>
              <FieldLabel htmlFor={`${uid}-bankName`}>{t("Bank name")}</FieldLabel>
              <Input
                id={`${uid}-bankName`}
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder={t("Enter bank name")}
                maxLength={MAX.bankName}
              />
            </Field>

            <Field name="bankIban" invalid={Boolean(form.errors.bankIban)}>
              <FieldLabel htmlFor={`${uid}-bankIban`}>{t("IBAN")}</FieldLabel>
              <Input
                id={`${uid}-bankIban`}
                value={bankIban}
                onChange={(e) => {
                  setBankIban(e.target.value.toUpperCase());
                  form.clear("bankIban");
                }}
                placeholder={t("Enter IBAN")}
                maxLength={MAX.bankIban}
                aria-invalid={form.errors.bankIban ? true : undefined}
                aria-describedby={form.errors.bankIban ? `${uid}-bankIban-error` : undefined}
              />
              {form.errors.bankIban && <FieldError id={`${uid}-bankIban-error`}>{form.errors.bankIban}</FieldError>}
            </Field>
          </FieldRow>
        </FieldSection>

        <NotesSection value={notes} onChange={setNotes} maxLength={MAX.notes} />

        <FormDialogFooter cancel="Cancel" busy={isSubmitting}>
          {/* Its contacts are saved with it, so it waits for them to be read. */}
          <SaveButton isNew={!supplier} onClick={handleSubmit} loading={isSubmitting} disabled={isLoadingDetails || contactsFailed}>
            {dialogWording("inventory_supplier", !supplier).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default SupplierDialog;
