import { useEffect, useState, useId } from "react";

import { Button } from "@/components/ui/button";
import { ExternalChangeBanner } from "@/components/ui/external-change-banner";
import { Field, FieldError, FieldLabel, useFieldRegistry } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { saveInventoryCategory, type InventoryCategory } from "@/lib/storage";
import { inventoryCategorySchema, validateInput } from "@/lib/validation";


interface CategoryDialogProps {
  open: boolean;
  onClose: () => void;
  /** Existing category to edit; omit to create a new one. */
  category?: InventoryCategory;
  /** Sort order assigned to a newly-created category. */
  sortOrder?: number;
  /** Receives the created/updated category so callers (incl. the sidecar
   *  quick-add) can flow it back into a host form. */
  onSaved?: (category?: InventoryCategory) => void;
  externalChange?: boolean;
}

const CategoryDialog = ({
  open,
  onClose,
  category,
  sortOrder = 0,
  onSaved,
  externalChange,
}: CategoryDialogProps) => {
  const uid = useId();
  const fields = useFieldRegistry();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  // Shown under the name once a save is refused for it, and cleared as it is typed.
  const [nameError, setNameError] = useState<string>();

  useEffect(() => {
    if (open) {
      setNameError(undefined);
      setName(category?.name ?? "");
      setDescription(category?.description ?? "");
    }
  }, [open, category]);

  const handleSave = async () => {
    if (!name.trim()) {
      setNameError(t("Category name is required"));
      fields.focus("categoryName");
      return;
    }
    const validation = validateInput(inventoryCategorySchema, {
      name,
      description: description || undefined,
      ...(category ? {} : { sortOrder }),
    });
    if (!validation.success) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error || t("Please review category details"),
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      const saved = await saveInventoryCategory({
        ...(category ? { id: category.id } : {}),
        name: validation.data.name,
        description: validation.data.description,
        ...(category ? {} : { sortOrder: validation.data.sortOrder }),
      });
      toast({
        title: t("Changes saved"),
        description: category
          ? t("Category updated successfully")
          : t("Category added successfully"),
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: category
          ? t("Failed to update category")
          : t("Failed to add category"),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialogShell fields={fields}
      open={open}
      onClose={onClose}
      size="xl"
      title={category ? t("Edit Category") : t("New Category")}
    >
      {externalChange ? <ExternalChangeBanner /> : null}

      <div className="space-y-4">
        <Field name="categoryName">
          <FieldLabel htmlFor={`${uid}-categoryName`}>
            {t("Category name")} <span className="kleaf-dialog-required">*</span>
          </FieldLabel>
          <Input
            id={`${uid}-categoryName`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError(undefined);
            }}
            placeholder={t("Category name")}
            maxLength={255}
            autoFocus
            aria-required="true"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${uid}-categoryName-error` : undefined}
          />
          {nameError && <FieldError id={`${uid}-categoryName-error`}>{nameError}</FieldError>}
        </Field>

        <Field>
          <FieldLabel htmlFor={`${uid}-categoryDescription`}>
            {t("Description (optional)")}
          </FieldLabel>
          <Textarea
            id={`${uid}-categoryDescription`}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t("Description (optional)")}
            rows={3}
            maxLength={500}
          />
        </Field>
      </div>

      <FormDialogFooter>
        <Button
          variant="outline"
          onClick={onClose}
          disabled={saving}
        >
          <XIcon />
          {t("Cancel")}
        </Button>
        <Button type="submit" onClick={handleSave} loading={saving} loadingLabel={t("Saving…")}>
          {category ? <FloppyDiskIcon /> : <PlusIcon />}
          {category ? t("Update Category") : t("Add Category")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
};

export default CategoryDialog;
