import { useState, useId } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel, useFormFill } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { toast } from "@/lib/toast";
import { t } from "@/lib/i18n";
import { saveInventoryCategory, type InventoryCategory } from "@/lib/inventory-storage";
import { inventoryCategorySchema, maxLengths } from "@/lib/validation";
import { useFormErrors } from "@/hooks/use-form-errors";

import { errorToast } from "@/lib/errors";

const MAX = maxLengths(inventoryCategorySchema);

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
}

const CategoryDialog = ({
  open,
  onClose,
  category,
  sortOrder = 0,
  onSaved,
}: CategoryDialogProps) => {
  const uid = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  // Shown under the name once a save is refused for it, and cleared as it is typed.
  const form = useFormErrors<"name">();
  const nameError = form.errors.name;

  useFormFill(open, [category], () => {
    form.reset();
    setName(category?.name ?? "");
    setDescription(category?.description ?? "");
  });

  const handleSave = async () => {
    const data = form.check(inventoryCategorySchema, {
      name,
      description: description || undefined,
      ...(category ? {} : { sortOrder }),
    });
    if (!data) return;

    setSaving(true);
    try {
      const saved = await saveInventoryCategory({
        ...(category ? { id: category.id, version: category.version } : {}),
        name: data.name,
        description: data.description,
        ...(category ? {} : { sortOrder: data.sortOrder }),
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
      errorToast(t("Couldn't save changes"), error, category ? "Failed to update category" : "Failed to add category");
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialogShell fields={form.fields}
      open={open}
      onClose={onClose}
      size="xl"
      title={category ? t("Edit category") : t("New category")}
    >
      <div className="space-y-4">
        <Field name="name">
          <FieldLabel htmlFor={`${uid}-categoryName`} required>
            {t("Category name")}
          </FieldLabel>
          <Input
            id={`${uid}-categoryName`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              form.clear("name");
            }}
            placeholder={t("Category name")}
            maxLength={MAX.name}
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
            maxLength={MAX.description}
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
