import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/lib/i18n";
import type { ProductServiceItemType } from "@/lib/storage";
import { inferItemTypeFromAadeCategoryCode } from "@/shared/aade-category";

export interface CatalogManualTemplateState {
  categoryCode: string;
  categoryLabel: string;
  templateName: string;
  itemType: ProductServiceItemType;
  description: string;
}

/**
 * Controls which slice of the manual-template fields renders.
 * - "all" (default): the complete block, byte-identical to the historical
 *   layout — used by callers that keep every manual field together
 *   (e.g. InventoryItemDialog).
 * - "essential": only the category identity fields (code + label) that drive
 *   the AADE classifier and are required by the save path.
 * - "advanced": the remaining, opt-in fields (official template name, item
 *   type, description).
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
  // The server's `normalizeItemType` overrides any user-supplied `itemType`
  // whenever the AADE category code falls into a service NACE division.
  // Surface the inferred type immediately so users do not silently land on a
  // different itemType than they expected (the 2026-05-15 hardening pass
  // observed picking "Product" with code 9999 silently saving as "service").
  const inferredItemType = inferItemTypeFromAadeCategoryCode(state.categoryCode);
  const itemTypeMismatch =
    inferredItemType !== null && inferredItemType !== state.itemType;
  const inferredItemTypeLabel =
    inferredItemType === "bundle"
      ? t("Bundle")
      : inferredItemType === "service"
        ? t("Service")
        : inferredItemType === "product"
          ? t("Product")
          : "";

  const showEssential = variant === "all" || variant === "essential";
  const showAdvanced = variant === "all" || variant === "advanced";

  const categoryFields = (
    <div className="grid gap-4 md:grid-cols-2">
      <Field>
        <FieldLabel
          htmlFor="manualCategoryCode"
        >
          {t("Category code (ΚΑΔ)")} <span className="korvin-dialog-required">*</span>
        </FieldLabel>
        <Input
          id="manualCategoryCode"
          value={state.categoryCode}
          onChange={(event) => onChange("categoryCode", event.target.value)}
          placeholder={t("e.g. 5610")}
          maxLength={50}
        />
      </Field>
      <Field>
        <FieldLabel
          htmlFor="manualCategoryLabel"
        >
          {t("Category label")} <span className="korvin-dialog-required">*</span>
        </FieldLabel>
        <Input
          id="manualCategoryLabel"
          value={state.categoryLabel}
          onChange={(event) => onChange("categoryLabel", event.target.value)}
          placeholder={t("Short description of the activity")}
          maxLength={255}
        />
      </Field>
    </div>
  );

  const advancedFields = (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <Field>
          <FieldLabel
            htmlFor="manualTemplateName"
          >
            {t("Template name (official)")}
          </FieldLabel>
          <Input
            id="manualTemplateName"
            value={state.templateName}
            onChange={(event) => onChange("templateName", event.target.value)}
            placeholder={t("Official template name")}
            maxLength={255}
          />
        </Field>
        <Field>
          <FieldLabel
            htmlFor="manualItemType"
          >
            {t("Item type")}
          </FieldLabel>
          <Select
            value={state.itemType}
            onValueChange={(value: ProductServiceItemType) => onChange("itemType", value)}
          >
            <SelectTrigger id="manualItemType">
              <SelectValue placeholder={t("Select item type")} />
            </SelectTrigger>
            <SelectContent>
              {itemTypeOptions.map((itemType) => (
                <SelectItem key={itemType} value={itemType}>
                  {t(itemType === "bundle" ? "Bundle" : itemType === "service" ? "Service" : "Product")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {itemTypeMismatch ? (
            <p
              role="status"
              className="mt-1 text-xs text-muted-foreground"
              data-testid="manual-item-type-aade-hint"
            >
              {t(
                "AADE category code determines the final item type — this entry will be stored as",
              )}{" "}
              <span className="font-medium text-foreground">{inferredItemTypeLabel}</span>.
            </p>
          ) : null}
        </Field>
      </div>
      <Field>
        <FieldLabel
          htmlFor="manualDescription"
        >
          {t("Template description (optional)")}
        </FieldLabel>
        <Textarea
          id="manualDescription"
          value={state.description}
          onChange={(event) => onChange("description", event.target.value)}
          placeholder={t("This appears in bookkeeping exports only.")}
          maxLength={1000}
          rows={3}
        />
      </Field>
    </>
  );

  // "advanced" is embedded inside the dialog's Advanced-options section, so it
  // renders bare (no surface/heading) to sit naturally under that shell.
  if (variant === "advanced") {
    return <div className="space-y-4">{advancedFields}</div>;
  }

  return (
    <div className="korvin-dialog-surface p-4 space-y-4">
      <div>
        <p className="text-sm font-medium">{t("Manual template details")}</p>
        <p className="text-sm text-muted-foreground">
          {t("Provide the AADE category information for this manual entry.")}
        </p>
      </div>
      {showEssential ? categoryFields : null}
      {showAdvanced ? advancedFields : null}
    </div>
  );
}
