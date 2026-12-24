import { useMemo, useState, useId } from "react";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Field,
  FieldError,
  FieldHint,
  FieldLabel,
  FieldRow,
  FieldSection,
  FieldToggle,
  NotesSection,
  useFormFill,
} from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { FactList, type Fact } from "@/components/ui/page-header";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createCatalogItem,
  updateCatalogItem,
  type CatalogItemArgs,
  type ProductServiceTemplate,
  type StoreCatalogItem,
} from "./catalog-storage";
import { t } from "@/lib/i18n";
import { useDisplayMemo } from "@/lib/formats";
import { NACE_SECTOR } from "./naceSectors";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import ProductComponentsManager from "./ProductComponentsManager";
import CatalogManualTemplateFields, {
  type CatalogManualTemplateState,
} from "./CatalogManualTemplateFields";
import ProductBundleManager from "./ProductBundleManager";
import { useLocationPicker } from "@/features/locations/location-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { inventoryPickerItem } from "@/features/inventory/inventory-picker";
import { inventoryItemQuickAdd } from "@/features/inventory/inventory-quick-add";
import { ProductPicker } from "@/components/ui/product-picker";
import { SupplierLinksEditor, linksToSave, supplierLinkRows, useSupplierLinkChoices, type SupplierLinkRow } from "@/features/suppliers/SupplierLinkCard";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { maxLengths } from "@/lib/validation";
import { catalogItemSchema, catalogManualTemplateSchema } from "./form-schemas";

import {
  getCatalogUnitOptions,
  getUnitSelectOptions,
  normalizeCatalogUnitValue,
} from "@/lib/unit-options";
import { roundMoney } from "@/shared/rounding";
import { DEFAULT_UNIT } from "@/shared/units";
import { useSave } from "@/hooks/use-save";
import { CATALOG_ITEM_TYPE } from "./catalog-ui";
import { Figure } from "@/components/ui/figure";
import { recordSavedToast } from "@/lib/record-toasts";
import type { CatalogItemType } from "@/shared/vocabularies";
import { dialogWording } from "@/lib/record-wording";
import { FIELD_LABELS } from "@/shared/field-labels";

const MAX = maxLengths(catalogItemSchema);

/**
 * The case follows from what it is given: an `item` is edited, a `template`
 * is added to the catalog from it, and neither is an item typed in by hand
 * with its own classification.
 */
interface CatalogItemDialogProps {
  open: boolean;
  /** Create from this classification template (the catalog's template list). */
  template?: ProductServiceTemplate | null;
  item?: StoreCatalogItem | null;
  onClose: () => void;
  onSaved?: (item: StoreCatalogItem) => void;
}

interface FormState {
  customName: string;
  defaultPrice: string;
  /** "" until the owner picks one: the business default group. */
  taxGroupId: string;
  unitLabel: string;
  notes: string;
}

const defaultState: FormState = {
  customName: "",
  defaultPrice: "",
  taxGroupId: "",
  unitLabel: DEFAULT_UNIT,
  notes: "",
};

const manualDefaultState: CatalogManualTemplateState = {
  categoryCode: "",
  categoryLabel: "",
  templateName: "",
  itemType: "product",
  description: "",
};

const CatalogItemDialog = ({
  open,
  template,
  item,
  onClose,
  onSaved,
}: CatalogItemDialogProps) => {
  const uid = useId();
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const form = useFormErrors<"customName" | "defaultPrice">();
  const { fields, errors } = form;
  const { settings: taxSettings } = useTaxSettings();
  const [formState, setFormState] = useState<FormState>(defaultState);
  const { saving: isSubmitting, save, conflictDialog } = useSave();
  const [manualState, setManualState] =
    useState<CatalogManualTemplateState>(manualDefaultState);
  const [isMadeInHouse, setIsMadeInHouse] = useState(false);
  /** The stock item an ordinary product is sold from; "" for none. */
  const [inventoryItemId, setInventoryItemId] = useState("");
  const [locationId, setLocationId] = useState("");
  const location = useLocationPicker({ value: locationId, onChange: setLocationId });
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  // The owner decides the item type; a template or classification code only suggests it.
  const [itemType, setItemType] = useState<CatalogItemType>("product");
  const unitOptions = useMemo(
    () => getUnitSelectOptions(getCatalogUnitOptions(), formState.unitLabel),
    [formState.unitLabel],
  );

  const isEdit = Boolean(item);
  const isManual = !item && !template;

  // The parts saved on their own (components, bundle items) need a saved item; supplier links save with the item.
  const isProduct = itemType === "product";
  const { data: inventoryItems } = useRpcQuery(api.inventory.listInventoryItems, {}, { enabled: open && isProduct });
  const showBundleItems = isEdit && item?.itemType === "bundle";
  const [supplierLinks, setSupplierLinks] = useState<SupplierLinkRow[]>([]);
  const supplierChoices = useSupplierLinkChoices(open, setSupplierLinks);
  const linksQuery = useRpcQuery(
    api.productSuppliers.listProductSuppliers,
    { productId: item?.id ?? "" },
    { enabled: open && Boolean(item) },
  );
  const savedLinks = item ? linksQuery.data : undefined;
  useFormFill(open, [savedLinks], () => setSupplierLinks(supplierLinkRows(savedLinks ?? [])));

  // What the template or the saved item says about its classification: shown, not edited.
  const classificationFacts = useDisplayMemo<Fact[]>(() => {
    const source = item ?? template;
    if (!source) return [];
    return [
      { label: t("Category label"), value: source.categoryLabel },
      { label: t("Activity code (NACE)"), value: source.categoryCode ? <Figure>{source.categoryCode}</Figure> : null },
      { label: t("Sector"), value: !item && template ? NACE_SECTOR.label(template.sectorCode) : null },
    ].filter((fact) => Boolean(fact.value));
  }, [item, template]);

  useFormFill(open, [item, template], () => {
    setFormState(defaultState);
    setManualState(manualDefaultState);
    setIsMadeInHouse(false);
    setInventoryItemId("");
    setLocationId("");
    setItemType("product");
    form.reset();

    if (!item && template) {
      setItemType(template.itemType);
      setFormState({
        customName: template.templateName,
        defaultPrice: "",
        taxGroupId: "",
        unitLabel: normalizeCatalogUnitValue(template.unitLabel, DEFAULT_UNIT),
        notes: template.description ?? "",
      });
    } else if (item) {
      setItemType(item.itemType);
      setFormState({
        customName: item.customName,
        defaultPrice: item.defaultPrice.toString(),
        taxGroupId: item.taxGroupId ?? "",
        unitLabel: normalizeCatalogUnitValue(item.unitLabel, DEFAULT_UNIT),
        notes: item.notes ?? "",
      });
      setIsMadeInHouse(Boolean(item.isMadeInHouse));
      setInventoryItemId(item.inventoryItemId ?? "");
      setLocationId(item.locationId ?? "");
    }
  });

  const handleInputChange = (field: keyof FormState, value: string) => {
    setFormState((prev) => ({
      ...prev,
      [field]: value,
    }));
    form.clear(field as keyof typeof errors);
  };

  const handleManualChange = (
    field: keyof CatalogManualTemplateState,
    value: string | CatalogItemType
  ) => {
    setManualState((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSubmit = async () => {
    const taxGroupId = formState.taxGroupId || taxSettings.defaultTaxGroup || null;

    const data = form.check(catalogItemSchema, {
      customName: formState.customName,
      defaultPrice: formState.defaultPrice || 0,
      unitLabel:
        formState.unitLabel.trim() ||
        template?.unitLabel ||
        item?.unitLabel ||
        DEFAULT_UNIT,
      notes: formState.notes.trim() || undefined,
    });
    if (!data) return;

    const payload: CatalogItemArgs = {
      customName: data.customName,
      defaultPrice: roundMoney(data.defaultPrice, businessCurrency),
      taxGroupId,
      unitLabel: data.unitLabel,
      itemType,
      notes: data.notes,
      isMadeInHouse: isProduct && isMadeInHouse,
      inventoryItemId: isProduct && !isMadeInHouse ? inventoryItemId || null : null,
      locationId: locationId || undefined,
      // Until an item's links have loaded they are unknown: left out, the save keeps them.
      ...(item && !savedLinks ? {} : { suppliers: linksToSave(supplierLinks) }),
    };

    if (isManual) {
      const manual = form.check(catalogManualTemplateSchema, {
        categoryCode: manualState.categoryCode.trim() || undefined,
        categoryLabel: manualState.categoryLabel.trim() || undefined,
        templateName:
          manualState.templateName.trim() || payload.customName,
        description: manualState.description.trim() || undefined,
      });

      if (!manual) return;

      payload.manualTemplate = {
        categoryCode: manual.categoryCode,
        categoryLabel: manual.categoryLabel,
        templateName: manual.templateName,
        itemType,
        unitLabel: payload.unitLabel,
        description: manual.description,
      };
    }

    await save(
      async (atVersion) => {
        const saved = item
          ? await updateCatalogItem(atVersion != null ? { ...item, version: atVersion } : item, payload)
          : await createCatalogItem({ ...payload, templateId: template?.id });
        recordSavedToast("product_service", { isNew: !item, name: saved.customName });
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

  const showComponents = Boolean(isProduct && isMadeInHouse && item);
  const showStockItem = isProduct && !isMadeInHouse;

  const sidecarActions: SidecarAction[] = [
    // A stock item added beside a product that is sold from one becomes that one.
    ...(showComponents || showStockItem ? [inventoryItemQuickAdd((created) => showStockItem && created && setInventoryItemId(created.id))] : []),
    supplierChoices.quickAdd,
    location.quickAdd,
  ];

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={dialogWording("product_service", !isEdit).title}
    >
      <div>
        <FieldSection title={t("Details")}>
          <Field name="customName">
            <FieldLabel htmlFor={`${uid}-customName`} required>{t("Display name")}</FieldLabel>
            <Input
              id={`${uid}-customName`}
              value={formState.customName}
              onChange={(event) =>
                handleInputChange("customName", event.target.value)
              }
              placeholder={t("How this item appears in your catalog")}
              maxLength={MAX.customName}
              aria-required="true"
              aria-invalid={errors.customName ? true : undefined}
              aria-describedby={errors.customName ? `${uid}-customName-error` : undefined}
            />
            {errors.customName && <FieldError id={`${uid}-customName-error`}>{errors.customName}</FieldError>}
          </Field>

          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-itemType`}>{t("Item type")}</FieldLabel>
              <Select
                value={itemType}
                onValueChange={(value: CatalogItemType) => setItemType(value)}
              >
                <SelectTrigger id={`${uid}-itemType`}>
                  <SelectValue placeholder={t("Select item type")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={CATALOG_ITEM_TYPE.options()} />
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-unitLabel`}>{t("Unit label")}</FieldLabel>
              <Select
                value={formState.unitLabel}
                onValueChange={(value) => handleInputChange("unitLabel", value)}
              >
                <SelectTrigger id={`${uid}-unitLabel`}>
                  <SelectValue placeholder={t("Select unit")} />
                </SelectTrigger>
                <SelectContent>
                  {unitOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.labelKey === option.value
                        ? option.labelKey
                        : t(option.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </FieldRow>

          <FieldRow>
            <Field name="defaultPrice">
              <FieldLabel htmlFor={`${uid}-defaultPrice`}>{t(FIELD_LABELS.sellingPrice)}</FieldLabel>
              <MoneyInput
                id={`${uid}-defaultPrice`}
                value={formState.defaultPrice}
                onChange={(event) =>
                  handleInputChange("defaultPrice", event.target.value)
                }
                aria-invalid={errors.defaultPrice ? true : undefined}
                aria-describedby={errors.defaultPrice ? `${uid}-defaultPrice-error` : undefined}
              />
              {errors.defaultPrice && <FieldError id={`${uid}-defaultPrice-error`}>{errors.defaultPrice}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-taxGroupId`}>{t("Tax group")}</FieldLabel>
              <TaxGroupPicker
                id={`${uid}-taxGroupId`}
                value={formState.taxGroupId || taxSettings.defaultTaxGroup || ""}
                onChange={(value) => handleInputChange("taxGroupId", value)}
              />
            </Field>
          </FieldRow>

          <EntityPicker
            {...location.picker}
            id={`${uid}-catalog-item-location`}
            label={t("Location")}
            required
          />
        </FieldSection>

        {isManual ? (
          <FieldSection
            title={t("Classification")}
            description={t("Provide the NACE activity classification for this manual entry.")}
          >
            <CatalogManualTemplateFields state={manualState} onChange={handleManualChange} />
          </FieldSection>
        ) : classificationFacts.length > 0 ? (
          <FieldSection title={t("Classification")}>
            <FactList items={classificationFacts} />
          </FieldSection>
        ) : null}

        {isProduct ? (
          <FieldSection title={t("Stock")}>
            <FieldToggle
              htmlFor={`${uid}-isMadeInHouse`}
              label={t("Made in house")}
              description={t("Enable this if sales should consume inventory components instead of finished stock.")}
            >
              <Switch
                id={`${uid}-isMadeInHouse`}
                checked={isMadeInHouse}
                onCheckedChange={setIsMadeInHouse}
              />
            </FieldToggle>
            {showStockItem ? (
              <div className="grid gap-1.5">
              <ProductPicker
                name="inventoryItemId"
                label={t("Stock item")}
                items={(inventoryItems ?? []).map((stockItem) => inventoryPickerItem(stockItem, stockItem.costPrice, businessCurrency))}
                value={inventoryItemId}
                onChange={setInventoryItemId}
                clearable
                noneLabel={t("No stock item")}
                // One the list does not show (still loading, or beyond its limit) is still the product's.
                placeholder={inventoryItemId ? (inventoryItems ? inventoryItemId : "…") : t("No stock item")}
              />
              <FieldHint>{t("Each one sold takes one of it out of stock. On a repair order, add the stock item itself as a part. With none, sales of this product leave stock as it is.")}</FieldHint>
              </div>
            ) : item ? (
              <ProductComponentsManager product={item} />
            ) : (
              <FieldHint>
                {t("Save this catalog item first, then return here to link the inventory components it consumes.")}
              </FieldHint>
            )}
          </FieldSection>
        ) : null}

        {showBundleItems && item ? (
          <FieldSection
            title={t("Bundle items")}
            description={t("Changes here are saved right away.")}
          >
            <ProductBundleManager product={item} />
          </FieldSection>
        ) : null}

        <FieldSection title={t("Suppliers")}>
          {item && linksQuery.isError && !savedLinks ? (
            <ErrorState onRetry={() => void linksQuery.refetch()} />
          ) : item && !savedLinks ? (
            <LinesSkeleton controls count={2} />
          ) : (
            <SupplierLinksEditor links={supplierLinks} onChange={setSupplierLinks} suppliers={supplierChoices.suppliers} />
          )}
        </FieldSection>

        <NotesSection
          title={t("Notes / description")}
          value={formState.notes}
          onChange={(value) => handleInputChange("notes", value)}
          placeholder={t("Optional notes that appear when selecting the item")}
          maxLength={MAX.notes}
        />

        <FormDialogFooter cancel="Cancel" busy={isSubmitting}>
          <SaveButton isNew={!item} onClick={handleSubmit} loading={isSubmitting}>
            {dialogWording("product_service", !item).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default CatalogItemDialog;
