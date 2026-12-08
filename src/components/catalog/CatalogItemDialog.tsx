import { useEffect, useMemo, useRef, useState, useId } from "react";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldHint,
  FieldLabel,
  FieldSection,
  FieldToggle, useFieldRegistry } from "@/components/ui/field";
import { FactList, type Fact } from "@/components/ui/page-header";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createCatalogItem,
  updateCatalogItem,
  type CatalogItemFormValues,
  type ManualTemplatePayload,
  type ProductServiceItemType,
  type ProductServiceTemplate,
  type InventoryCategory,
  type StoreCatalogItem,
} from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { XIcon, FloppyDiskIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import ProductComponentsManager from "./ProductComponentsManager";
import CatalogManualTemplateFields, {
  type CatalogManualTemplateState,
} from "./CatalogManualTemplateFields";
import ProductSuppliersManager from "./ProductSuppliersManager";
import ProductBundleManager from "./ProductBundleManager";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { computeLineTaxes } from "@/shared/tax-engine";
import { LocationDialog } from "@/components/locations/LocationDialog";
import InventoryItemDialog from "@/components/inventory/InventoryItemDialog";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { sanitizeText } from "@/lib/sanitize";
import {
  catalogItemSchema,
  catalogManualTemplateSchema,
  validateInput,
} from "@/lib/validation";
import {
  getCatalogUnitOptions,
  getUnitSelectOptions,
  normalizeCatalogUnitValue,
} from "@/lib/unit-options";

type CatalogDialogSubmitPayload = CatalogItemFormValues & {
  manualTemplate?: ManualTemplatePayload;
  isMadeInHouse?: boolean;
};

interface CatalogItemDialogProps {
  open: boolean;
  mode: "create" | "edit";
  /** Create from this classification template (the catalog's template list). */
  template?: ProductServiceTemplate | null;
  item?: StoreCatalogItem | null;
  /** Create with a hand-typed classification instead of a template. */
  manualMode?: boolean;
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
  unitLabel: "pcs",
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
  mode,
  template,
  item,
  manualMode = false,
  onClose,
  onSaved,
}: CatalogItemDialogProps) => {
  const uid = useId();
  const fields = useFieldRegistry();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const { settings: taxSettings } = useTaxSettings();
  const { toast } = useToast();
  const [formState, setFormState] = useState<FormState>(defaultState);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [manualState, setManualState] =
    useState<CatalogManualTemplateState>(manualDefaultState);
  const [isMadeInHouse, setIsMadeInHouse] = useState(false);
  // Bumped after a quick-add, so the components and suppliers lists load the new record.
  const [listsVersion, setListsVersion] = useState(0);
  const [locationId, setLocationId] = useState("");
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<{ customName?: string; defaultPrice?: string }>({});
  // The owner decides the item type; a template or classification code only suggests it.
  const [itemType, setItemType] = useState<ProductServiceItemType>("product");
  const isManagedFromInventory = Boolean(item?.managedFromInventory);
  const unitOptions = useMemo(
    () => getUnitSelectOptions(getCatalogUnitOptions(), formState.unitLabel),
    [formState.unitLabel],
  );

  const headerTitle =
    mode === "create" ? t("Add to catalog") : t("Edit catalog item");

  // What used to be tabs are sections of the one page. The parts that link
  // other records (components, bundle items, suppliers) need a saved item.
  const showProduction = !isManagedFromInventory && itemType === "product";
  const showSuppliers = mode === "edit" && Boolean(item) && !isManagedFromInventory;
  const showBundleItems = showSuppliers && item?.itemType === "bundle";

  // What the template or the saved item says about its classification: shown, not edited.
  const classificationFacts = useMemo<Fact[]>(() => {
    const source = mode === "create" ? template : item;
    if (!source) return [];
    return [
      { label: t("Category label"), value: source.categoryLabel },
      { label: t("Category code (ΚΑΔ)"), value: source.categoryCode ? <span className="font-mono">{source.categoryCode}</span> : null },
      { label: t("Sector"), value: mode === "create" ? template?.sectorLabel : null },
    ].filter((fact) => Boolean(fact.value));
  }, [item, mode, template]);

  useEffect(() => {
    if (!open) {
      setFormState(defaultState);
      setManualState(manualDefaultState);
      setIsSubmitting(false);
      setIsMadeInHouse(false);
      setLocationId("");
      setItemType("product");
      setErrors({});
      return;
    }

    if (mode === "create" && template) {
      setItemType(template.itemType);
      setFormState({
        customName: template.templateName,
        defaultPrice: "",
        taxGroupId: "",
        unitLabel: normalizeCatalogUnitValue(template.unitLabel, "pcs"),
        notes: template.description ?? "",
      });
      setManualState(manualDefaultState);
      setIsMadeInHouse(false);
      return;
    }

    if (mode === "create" && manualMode) {
      setIsMadeInHouse(false);
      return;
    }

    if (mode === "edit" && item) {
      setItemType(item.itemType);
      setFormState({
        customName: item.customName,
        defaultPrice: item.defaultPrice.toString(),
        taxGroupId: item.taxGroupId ?? "",
        unitLabel: normalizeCatalogUnitValue(item.unitLabel, "pcs"),
        notes: item.notes ?? "",
      });
      setManualState(manualDefaultState);
      setIsMadeInHouse(Boolean(item.isMadeInHouse));
      setLocationId(item.locationId ?? "");
    }
  }, [item, manualMode, mode, open, template]);

  const handleInputChange = (field: keyof FormState, value: string) => {
    setFormState((prev) => ({
      ...prev,
      [field]: value,
    }));
    if (errors[field as keyof typeof errors]) setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const handleManualChange = (
    field: keyof CatalogManualTemplateState,
    value: string | ProductServiceItemType
  ) => {
    setManualState((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSubmit = async () => {
    if (isManagedFromInventory) {
      toast({
        title: t("Couldn't save changes"),
        description: t("This catalog item is managed from Inventory."),
        variant: "destructive",
        actions: [toastLinks.inventory()],
      });
      return;
    }
    const numericPrice = Number(formState.defaultPrice || 0);
    const taxGroupId = formState.taxGroupId || taxSettings.defaultTaxGroup || null;
    // The group's tax on a net of 100: the single rate that quotes, repair
    // orders and invoices still read from the item until #45 moves them to the engine.
    const numericVat = computeLineTaxes(taxSettings, { amount: 100, pricesIncludeTax: false, taxGroupId }).tax;

    // What the form can tell is wrong is said under the field; anything else
    // the schema refuses below is still a toast.
    const refused = {
      customName: formState.customName.trim() ? undefined : t("Display name is required"),
      defaultPrice: Number.isNaN(numericPrice)
        ? t("Please provide valid numeric values.")
        : numericPrice < 0
          ? t("Default price cannot be negative")
          : undefined,
    };
    setErrors(refused);
    if (refused.customName || refused.defaultPrice) {
      fields.focus(refused.customName ? "customName" : "defaultPrice");
      return;
    }

    const baseValidation = validateInput(catalogItemSchema, {
      customName: sanitizeText(formState.customName, 255),
      defaultPrice: Math.round(numericPrice * 100) / 100,
      vatRate: Math.round(numericVat * 100) / 100,
      unitLabel:
        sanitizeText(formState.unitLabel, 50) ||
        template?.unitLabel ||
        item?.unitLabel ||
        "pcs",
      notes: sanitizeText(formState.notes, 2000) || undefined,
    });

    if (!baseValidation.success) {
      toast({
        title: t("Validation error"),
        description:
          baseValidation.error || t("Failed to validate catalog item."),
        variant: "destructive",
      });
      return;
    }

    const payload: CatalogDialogSubmitPayload = {
      customName: baseValidation.data.customName,
      defaultPrice: baseValidation.data.defaultPrice,
      vatRate: baseValidation.data.vatRate,
      taxGroupId,
      unitLabel: baseValidation.data.unitLabel,
      itemType,
      notes: baseValidation.data.notes,
      isMadeInHouse,
      locationId: locationId || undefined,
    };

    if (manualMode && mode === "create") {
      const manualValidation = validateInput(catalogManualTemplateSchema, {
        categoryCode: sanitizeText(manualState.categoryCode, 50) || undefined,
        categoryLabel: sanitizeText(manualState.categoryLabel, 255) || undefined,
        templateName:
          sanitizeText(manualState.templateName, 255) || payload.customName,
        description: sanitizeText(manualState.description, 1000) || undefined,
      });

      if (!manualValidation.success) {
        toast({
          title: t("Validation error"),
          description:
            manualValidation.error ||
            t("Failed to validate manual template details."),
          variant: "destructive",
        });
        return;
      }

      payload.manualTemplate = {
        categoryCode: manualValidation.data.categoryCode,
        categoryLabel: manualValidation.data.categoryLabel,
        templateName: manualValidation.data.templateName,
        itemType,
        vatRate: payload.vatRate,
        unitLabel: payload.unitLabel,
        description: manualValidation.data.description,
      };
    }

    if (mode === "create" && !manualMode && !template) {
      toast({ title: t("Couldn't save changes"), description: t("Select a template first."), variant: "destructive" });
      return;
    }

    setIsSubmitting(true);
    try {
      const saved =
        mode === "edit" && item
          ? await updateCatalogItem(item.id, payload)
          : await createCatalogItem({ ...payload, templateId: template?.id, template: template ?? undefined });
      toast(
        mode === "edit"
          ? { title: t("Catalog item updated"), description: t("Changes saved successfully."), actions: [toastLinks.catalog()] }
          : { title: t("Catalog item added"), description: t("The template is now available in your catalog."), actions: [toastLinks.catalog()] },
      );
      onSaved?.(saved);
      onClose();
    } catch (submitError) {
      toast({
        title: t("Couldn't save changes"),
        description:
          submitError instanceof Error
            ? submitError.message
            : t("Failed to save catalog item."),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const isManualCreate = manualMode && mode === "create";

  const showComponents = Boolean(showProduction && isMadeInHouse && mode !== "create" && item);
  const { data: inventoryCategories } = useRpcQuery<InventoryCategory[]>(api.inventory.listInventoryCategories, {}, {
    enabled: open && showComponents,
  });
  const refreshLists = () => setListsVersion((version) => version + 1);

  const sidecarActions: SidecarAction[] = [
    ...(showComponents
      ? [{
          id: "inventory-item",
          label: t("New inventory item"),
          icon: OPERATION_MODULE_ICONS.inventory,
          render: ({ close }) => (
            <InventoryItemDialog open onClose={close} categories={inventoryCategories ?? []} onSaved={(created) => created && refreshLists()} />
          ),
        } satisfies SidecarAction]
      : []),
    ...(showSuppliers && item
      ? [{
          id: "supplier",
          label: t("New supplier"),
          icon: OPERATION_MODULE_ICONS["suppliers-orders"],
          render: ({ close }) => <SupplierDialog open onClose={close} onSaved={(created) => created && refreshLists()} />,
        } satisfies SidecarAction]
      : []),
    {
      id: "location",
      label: t("New location"),
      icon: OPERATION_MODULE_ICONS.locations,
      render: ({ close }) => (
        <LocationDialog
          open
          onClose={close}
          onSaved={(saved) => setLocationId(saved.publicId)}
        />
      ),
    },
  ];

  return (
    <FormDialogShell fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={headerTitle}
    >
      <div>
        <FieldSection title={t("Details")}>
          {isManagedFromInventory ? (
            <p className="text-sm text-muted-foreground">
              {t("Managed from Inventory")}. {t("Edit name, price, unit, and active state from the linked inventory item instead.")}
            </p>
          ) : null}

          <Field name="customName">
            <FieldLabel htmlFor={`${uid}-customName`}>{t("Display name")} <span className="kleaf-dialog-required">*</span></FieldLabel>
            <Input
              id={`${uid}-customName`}
              value={formState.customName}
              onChange={(event) =>
                handleInputChange("customName", event.target.value)
              }
              placeholder={t("How this item appears in your catalog")}
              maxLength={255}
              disabled={isManagedFromInventory}
              aria-required="true"
              aria-invalid={errors.customName ? true : undefined}
              aria-describedby={errors.customName ? `${uid}-customName-error` : undefined}
            />
            {errors.customName && <FieldError id={`${uid}-customName-error`}>{errors.customName}</FieldError>}
          </Field>

          <div className="grid gap-4 grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${uid}-itemType`}>{t("Item type")}</FieldLabel>
              <Select
                value={itemType}
                onValueChange={(value: ProductServiceItemType) => setItemType(value)}
                disabled={isManagedFromInventory}
              >
                <SelectTrigger id={`${uid}-itemType`}>
                  <SelectValue placeholder={t("Select item type")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="product">{t("Product")}</SelectItem>
                  <SelectItem value="service">{t("Service")}</SelectItem>
                  <SelectItem value="bundle">{t("Bundle")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-unitLabel`}>{t("Unit label")}</FieldLabel>
              <Select
                value={formState.unitLabel}
                onValueChange={(value) => handleInputChange("unitLabel", value)}
                disabled={isManagedFromInventory}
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
          </div>

          <div className="grid gap-4 grid-cols-2">
            <Field name="defaultPrice">
              <FieldLabel htmlFor={`${uid}-defaultPrice`}>{t("Default price")}</FieldLabel>
              <MoneyInput
                id={`${uid}-defaultPrice`}
                currencyCode={organizationCurrency}
                min="0"
                step="0.01"
                value={formState.defaultPrice}
                onChange={(event) =>
                  handleInputChange("defaultPrice", event.target.value)
                }
                disabled={isManagedFromInventory}
                aria-invalid={errors.defaultPrice ? true : undefined}
                aria-describedby={errors.defaultPrice ? `${uid}-defaultPrice-error` : undefined}
              />
              {errors.defaultPrice && <FieldError id={`${uid}-defaultPrice-error`}>{errors.defaultPrice}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-taxGroupId`}>{t("Tax group")}</FieldLabel>
              <TaxGroupSelect
                id={`${uid}-taxGroupId`}
                value={formState.taxGroupId || taxSettings.defaultTaxGroup || ""}
                onChange={(value) => handleInputChange("taxGroupId", value)}
                disabled={isManagedFromInventory}
              />
            </Field>
          </div>

          <LocationSelect
            value={locationId}
            onChange={setLocationId}
            id={`${uid}-catalog-item-location`}
            disabled={isManagedFromInventory}
            showQuickAdd={false}
          />

          <Field>
            <FieldLabel htmlFor={`${uid}-notes`}>{t("Notes / description")}</FieldLabel>
            <Textarea
              id={`${uid}-notes`}
              value={formState.notes}
              onChange={(event) => handleInputChange("notes", event.target.value)}
              placeholder={t("Optional notes that appear when selecting the item")}
              maxLength={2000}
              rows={3}
              disabled={isManagedFromInventory}
            />
          </Field>
        </FieldSection>

        {isManualCreate ? (
          <FieldSection
            title={t("Classification")}
            description={t("Provide the AADE category information for this manual entry.")}
          >
            <CatalogManualTemplateFields
              state={manualState}
              onChange={handleManualChange}
              variant="essential"
            />
            <CatalogManualTemplateFields
              state={manualState}
              onChange={handleManualChange}
              variant="advanced"
            />
          </FieldSection>
        ) : classificationFacts.length > 0 ? (
          <FieldSection title={t("Classification")}>
            <FactList items={classificationFacts} />
          </FieldSection>
        ) : null}

        {showProduction ? (
          <FieldSection title={t("Production")}>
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
            {!isMadeInHouse ? null : mode === "create" ? (
              <FieldHint>
                {t("Save this catalog item first, then return here to link the inventory components it consumes.")}
              </FieldHint>
            ) : item ? (
              <ProductComponentsManager key={listsVersion} product={item} />
            ) : null}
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

        {showSuppliers && item ? (
          <FieldSection
            title={t("Suppliers")}
            description={t("Changes here are saved right away.")}
          >
            <ProductSuppliersManager key={listsVersion} product={item} />
          </FieldSection>
        ) : null}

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
          <Button
            type="submit"
            onClick={handleSubmit}
            loading={isSubmitting}
            disabled={
              isManagedFromInventory ||
              (mode === "create" && !template && !manualMode)
            }
          >
            {mode === "create" ? <PlusIcon /> : <FloppyDiskIcon />}
            {mode === "create"
              ? t("Add Catalog Item")
              : t("Update Catalog Item")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default CatalogItemDialog;
