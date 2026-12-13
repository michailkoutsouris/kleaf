import { useState, useId } from "react";

import { Field, FieldError, FieldLabel, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/lib/i18n";
import { saveInventoryCategory, type InventoryCategory } from "./inventory-storage";
import { maxLengths } from "@/lib/validation";
import { inventoryCategorySchema } from "./form-schemas";
import { useFormErrors } from "@/hooks/use-form-errors";

import { useSave } from "@/hooks/use-save";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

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
  const { saving, save, conflictDialog } = useSave();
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

    await save(
      async (atVersion) => {
        const saved = await saveInventoryCategory({
          ...(category ? { id: category.id, version: atVersion ?? category.version } : {}),
          name: data.name,
          description: data.description,
          ...(category ? {} : { sortOrder: data.sortOrder }),
        });
        recordSavedToast("inventory_category", { isNew: !category, name: saved.name });
        return saved;
      },
      {
        silent: true,
        onSaved: (saved) => {
          onSaved?.(saved);
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  return (
    <>
    <FormDialogShell fields={form.fields}
      open={open}
      onClose={onClose}
      size="xl"
      title={dialogWording("inventory_category", !category).title}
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

      <FormDialogFooter cancel="Cancel" busy={saving}>
        <SaveButton isNew={!category} onClick={handleSave} loading={saving}>
          {dialogWording("inventory_category", !category).save}
        </SaveButton>
      </FormDialogFooter>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default CategoryDialog;
