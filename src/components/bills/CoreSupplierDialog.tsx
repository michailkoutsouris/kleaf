import { useEffect, useRef, useState } from "react";

import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { businessCountryAlpha2 } from "@/lib/business-countries";
import { t } from "@/lib/i18n";
import { sanitizeEmail, sanitizeTaxId, sanitizeText } from "@/lib/sanitize";
import { saveSupplier, type Supplier } from "@/lib/storage";
import { supplierEditSchema, supplierSchema, validateInput } from "@/lib/validation";

interface CoreSupplierDialogProps {
  open: boolean;
  onClose: () => void;
  /** Receives the created/updated supplier so callers (sidecar quick-add) can
   *  flow it back into a host form. */
  onSaved: (supplier?: Supplier) => void;
  supplier?: Supplier;
}

const CoreSupplierDialog = ({
  open,
  onClose,
  onSaved,
  supplier,
}: CoreSupplierDialogProps) => {
  const { toast } = useToast();
  const isEditMode = Boolean(supplier);

  const [name, setName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<{ name?: string; taxId?: string; email?: string }>({});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setErrors({});

    if (supplier) {
      setName(supplier.name);
      setTaxId(supplier.taxId);
      setPhone(supplier.phone || "");
      setEmail(supplier.email || "");
      return;
    }

    setName("");
    setTaxId("");
    setPhone("");
    setEmail("");
  }, [open, supplier]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    const sanitizedPhone = sanitizeText(phone, 30);
    const sanitizedEmail = sanitizeEmail(email, 255);

    // An existing supplier's name and tax ID are fixed here, so only its contact fields can be wrong.
    const refused = {
      name: isEditMode
        ? undefined
        : !name.trim()
          ? t("Supplier name is required")
          : name.trim().length < 2
            ? t("Supplier name must be at least 2 characters")
            : undefined,
      taxId: isEditMode || sanitizeTaxId(taxId).length >= 6 ? undefined : t("Tax ID must be at least 6 characters"),
      email: !email.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? undefined : t("Invalid email format"),
    };
    setErrors(refused);
    if (refused.name || refused.taxId || refused.email) {
      const first = refused.name ? "#coreSupplierName" : refused.taxId ? "#coreSupplierTaxId" : "#coreSupplierEmail";
      formRef.current?.querySelector<HTMLElement>(first)?.focus();
      return;
    }

    if (isEditMode && supplier) {
      const validation = validateInput(supplierEditSchema, {
        phone: sanitizedPhone || undefined,
        email: sanitizedEmail || undefined,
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
        const savedSupplier = await saveSupplier({
          ...supplier,
          phone: validation.data.phone,
          email: validation.data.email || "",
        });

        toast({
          title: t("Supplier updated"),
          description: t("The supplier has been updated successfully."),
          actions: [toastLinks.supplier(String(savedSupplier.id))],
        });
        onSaved(savedSupplier);
        onClose();
      } catch (error) {
        console.error("Error updating supplier:", error);
        toast({
          title: t("Couldn't save changes"),
          description: t("Failed to save supplier. Please try again."),
          variant: "destructive",
        });
      } finally {
        setIsSubmitting(false);
      }

      return;
    }

    const validation = validateInput(supplierSchema, {
      name: sanitizeText(name, 100),
      taxId: sanitizeTaxId(taxId),
      phone: sanitizedPhone || undefined,
      email: sanitizedEmail || undefined,
    });

    if (!validation.success) {
      toast({
        title: t("Validation error"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    const supplierPayload: Supplier = {
      id: 0,
      name: validation.data.name,
      taxId: validation.data.taxId,
      phone: validation.data.phone,
      email: validation.data.email || "",
    };

    setIsSubmitting(true);
    try {
      const savedSupplier = await saveSupplier(supplierPayload);
      toast({
        title: t("Supplier created"),
        description: t("The supplier has been created successfully."),
        actions: [toastLinks.supplier(String(savedSupplier.id))],
      });
      onSaved(savedSupplier);
      onClose();
    } catch (error) {
      console.error("Error creating supplier:", error);
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to create supplier. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
    >
      <FormDialogShell
        title={isEditMode ? t("Edit Supplier") : t("Add Supplier")}
        contentClassName="max-w-2xl"
      >
        {/* noValidate: the fields report their own errors, in the interface language. */}
        <form ref={formRef} onSubmit={handleSave} noValidate>
          <FieldSection title={t("Details")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="coreSupplierName">
                  {t("Supplier Name")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="coreSupplierName"
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
                  }}
                  maxLength={100}
                  placeholder={t("Enter supplier name")}
                  disabled={isEditMode}
                  aria-required="true"
                  aria-invalid={errors.name ? true : undefined}
                  aria-describedby={errors.name ? "coreSupplierName-error" : undefined}
                />
                {errors.name && <FieldError id="coreSupplierName-error">{errors.name}</FieldError>}
              </Field>

              <Field>
                <FieldLabel htmlFor="coreSupplierTaxId">
                  {t("Tax ID")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="coreSupplierTaxId"
                  value={taxId}
                  onChange={(event) => {
                    setTaxId(event.target.value);
                    if (errors.taxId) setErrors((current) => ({ ...current, taxId: undefined }));
                  }}
                  maxLength={30}
                  placeholder={t("Enter tax ID")}
                  disabled={isEditMode}
                  aria-required="true"
                  aria-invalid={errors.taxId ? true : undefined}
                  aria-describedby={errors.taxId ? "coreSupplierTaxId-error" : undefined}
                />
                {errors.taxId && <FieldError id="coreSupplierTaxId-error">{errors.taxId}</FieldError>}
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Contact Details")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="coreSupplierPhone">
                  {t("Phone")}
                </FieldLabel>
                <PhoneInput
                  id="coreSupplierPhone"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder={t("Phone number")}
                  defaultCountry={businessCountryAlpha2()}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="coreSupplierEmail">{t("Email")}</FieldLabel>
                <Input
                  id="coreSupplierEmail"
                  type="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (errors.email) setErrors((current) => ({ ...current, email: undefined }));
                  }}
                  placeholder={t("Enter email address")}
                  maxLength={255}
                  aria-invalid={errors.email ? true : undefined}
                  aria-describedby={errors.email ? "coreSupplierEmail-error" : undefined}
                />
                {errors.email && <FieldError id="coreSupplierEmail-error">{errors.email}</FieldError>}
              </Field>
            </div>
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
            <Button type="submit" loading={isSubmitting}>
              {isEditMode ? <FloppyDiskIcon /> : <PlusIcon />}
              {isEditMode ? t("Update Supplier") : t("Add Supplier")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
};

export default CoreSupplierDialog;
