import { useId } from "react";
import { Field, FieldLabel, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/lib/i18n";
import type { ProductServiceItemType } from "./catalog-storage";
import { maxLengths } from "@/lib/validation";
import { catalogManualTemplateSchema } from "./form-schemas";

const MAX = maxLengths(catalogManualTemplateSchema);

export interface CatalogManualTemplateState {
  categoryCode: string;
  categoryLabel: string;
  templateName: string;
  itemType: ProductServiceItemType;
  description: string;
}

interface CatalogManualTemplateFieldsProps {
  state: CatalogManualTemplateState;
  onChange: <K extends keyof CatalogManualTemplateState>(
    field: K,
    value: CatalogManualTemplateState[K],
  ) => void;
}

/**
 * The AADE classification of a manual catalog entry: category code and label,
 * the official template name and its description. Bare fields for the
 * caller's FieldSection; the item type is the caller's own field.
 */
export default function CatalogManualTemplateFields({ state, onChange }: CatalogManualTemplateFieldsProps) {
  const uid = useId();
  return (
    <>
      <FieldRow>
        <Field>
          <FieldLabel htmlFor={`${uid}-manualCategoryCode`}>{t("Category code (ΚΑΔ)")}</FieldLabel>
          <Input
            id={`${uid}-manualCategoryCode`}
            value={state.categoryCode}
            onChange={(event) => onChange("categoryCode", event.target.value)}
            placeholder={t("e.g. 5610")}
            maxLength={MAX.categoryCode}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${uid}-manualCategoryLabel`}>{t("Category label")}</FieldLabel>
          <Input
            id={`${uid}-manualCategoryLabel`}
            value={state.categoryLabel}
            onChange={(event) => onChange("categoryLabel", event.target.value)}
            placeholder={t("Short description of the activity")}
            maxLength={MAX.categoryLabel}
          />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field>
          <FieldLabel htmlFor={`${uid}-manualTemplateName`}>{t("Template name (official)")}</FieldLabel>
          <Input
            id={`${uid}-manualTemplateName`}
            value={state.templateName}
            onChange={(event) => onChange("templateName", event.target.value)}
            placeholder={t("Official template name")}
            maxLength={MAX.templateName}
          />
        </Field>
      </FieldRow>
      <Field>
        <FieldLabel htmlFor={`${uid}-manualDescription`}>{t("Template description (optional)")}</FieldLabel>
        <Textarea
          id={`${uid}-manualDescription`}
          value={state.description}
          onChange={(event) => onChange("description", event.target.value)}
          placeholder={t("This appears in bookkeeping exports only.")}
          maxLength={MAX.description}
          rows={3}
        />
      </Field>
    </>
  );
}
