import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ExternalChangeBanner } from "@/components/ui/external-change-banner";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Save, X } from "@/components/ui/phosphor-icons";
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
  onUpdate: (category?: InventoryCategory) => void;
  externalChange?: boolean;
}

const CategoryDialog = ({
  open,
  onClose,
  category,
  sortOrder = 0,
  onUpdate,
  externalChange,
}: CategoryDialogProps) => {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(category?.name ?? "");
      setDescription(category?.description ?? "");
    }
  }, [open, category]);

  const handleSave = async () => {
    if (!name.trim()) return;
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
      onUpdate(saved);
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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <FormDialogShell
        module="inventory"
        contentClassName="max-w-xl"
        title={category ? t("Edit Category") : t("New Category")}
      >
        {externalChange ? <ExternalChangeBanner /> : null}

        <div className="space-y-4">
          <Field>
            <FieldLabel htmlFor="categoryName">
              {t("Category name")} <span className="korvin-dialog-required">*</span>
            </FieldLabel>
            <Input
              id="categoryName"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("Category name")}
              maxLength={255}
              autoFocus
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="categoryDescription">
              {t("Description (optional)")}
            </FieldLabel>
            <Textarea
              id="categoryDescription"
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
            <X />
            {t("Cancel")}
          </Button>
          <Button
            onClick={handleSave}
            disabled={saving || !name.trim()}
          >
            {category ? <Save /> : <Plus />}
            {saving
              ? t("Saving...")
              : category
              ? t("Update Category")
              : t("Add Category")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

export default CategoryDialog;
