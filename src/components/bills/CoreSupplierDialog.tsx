import { useEffect, useMemo, useState } from "react";

import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Plus, Save, X } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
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

  useEffect(() => {
    if (!open) {
      return;
    }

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

  const dialogTitle = useMemo(
    () => (isEditMode ? t("Edit Supplier") : t("Add Supplier")),
    [isEditMode]
  );

  const handleSave = async () => {
    const sanitizedPhone = sanitizeText(phone, 30);
    const sanitizedEmail = sanitizeEmail(email, 255);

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
        module="suppliers-orders"
        title={dialogTitle}
        contentClassName="max-w-xl"
      >

        <div className="space-y-4">
          <Field>
            <FieldLabel htmlFor="coreSupplierName">
              {t("Supplier Name")} <span className="korvin-dialog-required">*</span>
            </FieldLabel>
            <Input
              id="coreSupplierName"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder={t("Enter supplier name")}
              disabled={isEditMode}
              required
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="coreSupplierTaxId">
              {t("Tax ID")} <span className="korvin-dialog-required">*</span>
            </FieldLabel>
            <Input
              id="coreSupplierTaxId"
              value={taxId}
              onChange={(event) => setTaxId(event.target.value)}
              maxLength={30}
              placeholder={t("Enter tax ID")}
              disabled={isEditMode}
              required
            />
          </Field>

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
              onChange={(event) => setEmail(event.target.value)}
              placeholder={t("Enter email address")}
              maxLength={255}
            />
          </Field>
        </div>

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
            type="button"
            onClick={handleSave}
            disabled={isSubmitting}
          >
            {isEditMode ? <Save /> : <Plus />}
            {isSubmitting
              ? t("Saving...")
              : isEditMode
              ? t("Update Supplier")
              : t("Add Supplier")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

export default CoreSupplierDialog;
