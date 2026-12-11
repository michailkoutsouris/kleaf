import { useId } from "react";
import { Field, FieldHint, FieldLabel, FieldRow } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/lib/i18n";
import type { ProductServiceItemType } from "@/lib/catalog-storage";
import { CATALOG_ITEM_TYPE } from "@/components/catalog/catalog-ui";
import { catalogManualTemplateSchema, maxLengths } from "@/lib/validation";

const MAX = maxLengths(catalogManualTemplateSchema);

export interface CatalogManualTemplateState {
  categoryCode: string;
  categoryLabel: string;
  templateName: string;
  itemType: ProductServiceItemType;
  description: string;
}

/**
 * Controls which slice of the manual-template fields renders.
 * - "all" (default): the complete block under its own title, for callers
 *   that keep every manual field together (e.g. InventoryItemDialog).
 * - "essential": only the optional classification fields (code + label).
 * - "advanced": the remaining, opt-in fields (official template name and
 *   description). The item type is the catalog dialog's own field there.
 */
type CatalogManualTemplateVariant = "all" | "essential" | "advanced";

interface CatalogManualTemplateFieldsProps {
  state: CatalogManualTemplateState;
  onChange: <K extends keyof CatalogManualTemplateState>(
    field: K,
    value: CatalogManualTemplateState[K],
  ) => void;
  itemTypeOptions?: ProductServiceItemType[];
  variant?: CatalogManualTemplateVariant;
}

export default function CatalogManualTemplateFields({
  state,
  onChange,
  itemTypeOptions = ["product", "service", "bundle"],
  variant = "all",
}: CatalogManualTemplateFieldsProps) {
  const uid = useId();
  const categoryFields = (
    <FieldRow>
      <Field>
        <FieldLabel
          htmlFor={`${uid}-manualCategoryCode`}
        >
          {t("Category code (ΚΑΔ)")}
        </FieldLabel>
        <Input
          id={`${uid}-manualCategoryCode`}
          value={state.categoryCode}
          onChange={(event) => onChange("categoryCode", event.target.value)}
          placeholder={t("e.g. 5610")}
          maxLength={MAX.categoryCode}
        />
      </Field>
      <Field>
        <FieldLabel
          htmlFor={`${uid}-manualCategoryLabel`}
        >
          {t("Category label")}
        </FieldLabel>
        <Input
          id={`${uid}-manualCategoryLabel`}
          value={state.categoryLabel}
          onChange={(event) => onChange("categoryLabel", event.target.value)}
          placeholder={t("Short description of the activity")}
          maxLength={MAX.categoryLabel}
        />
      </Field>
    </FieldRow>
  );

  const advancedFields = (
    <>
      <FieldRow>
        <Field>
          <FieldLabel
            htmlFor={`${uid}-manualTemplateName`}
          >
            {t("Template name (official)")}
          </FieldLabel>
          <Input
            id={`${uid}-manualTemplateName`}
            value={state.templateName}
            onChange={(event) => onChange("templateName", event.target.value)}
            placeholder={t("Official template name")}
            maxLength={MAX.templateName}
          />
        </Field>
        {variant === "all" ? (
          <Field>
            <FieldLabel htmlFor={`${uid}-manualItemType`}>{t("Item type")}</FieldLabel>
            <Select
              value={state.itemType}
              onValueChange={(value: ProductServiceItemType) => onChange("itemType", value)}
            >
              <SelectTrigger id={`${uid}-manualItemType`}>
                <SelectValue placeholder={t("Select item type")} />
              </SelectTrigger>
              <SelectContent>
                {itemTypeOptions.map((itemType) => (
                  <SelectItem key={itemType} value={itemType}>
                    {CATALOG_ITEM_TYPE.label(itemType)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
      </FieldRow>
      <Field>
        <FieldLabel
          htmlFor={`${uid}-manualDescription`}
        >
          {t("Template description (optional)")}
        </FieldLabel>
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

  // "essential" and "advanced" sit in a FieldSection that already titles them,
  // so they render bare; "all" carries its own title for callers that show the
  // whole block in one place.
  if (variant === "advanced") {
    return <div className="space-y-4">{advancedFields}</div>;
  }
  if (variant === "essential") {
    return categoryFields;
  }

  return (
    <div className="space-y-4">
      <div className="space-y-0.5">
        <p className="text-control font-medium text-foreground">{t("Manual template details")}</p>
        <FieldHint>
          {t("Provide the AADE category information for this manual entry.")}
        </FieldHint>
      </div>
      {categoryFields}
      {advancedFields}
    </div>
  );
}
