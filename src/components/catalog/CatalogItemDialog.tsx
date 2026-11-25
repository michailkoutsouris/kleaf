import { useEffect, useMemo, useState } from "react";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, FieldLabel } from "@/components/ui/field";
import { TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  type CatalogItemFormValues,
  type ManualTemplatePayload,
  type ProductServiceItemType,
  type ProductServiceTemplate,
  type StoreCatalogItem,
} from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Info, Package, Factory, X, Save, Plus, ChevronDown } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { TabbedFormContent, TabbedFormShell } from "@/components/ui/tabbed-form-shell";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import ProductComponentsManager from "./ProductComponentsManager";
import CatalogManualTemplateFields, {
  type CatalogManualTemplateState,
} from "./CatalogManualTemplateFields";
import ProductSuppliersManager from "./ProductSuppliersManager";
import ProductBundleManager from "./ProductBundleManager";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { sanitizeText } from "@/lib/sanitize";
import {
  catalogItemSchema,
  catalogManualTemplateSchema,
  validateInput,
} from "@/lib/validation";
import {
  formatUnitLabel,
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
  template?: ProductServiceTemplate | null;
  item?: StoreCatalogItem | null;
  manualMode?: boolean;
  onClose: () => void;
  onSubmit: (payload: CatalogDialogSubmitPayload) => Promise<void>;
}

interface FormState {
  customName: string;
  defaultPrice: string;
  vatRate: string;
  unitLabel: string;
  notes: string;
}

type ContextSummary =
  | {
      kind: "template-reference";
      badge: ProductServiceItemType;
      categoryLabel: string;
      categoryCode: string;
      sectorLabel?: string | null;
      vat: number;
      unit: string;
    }
  | {
      kind: "catalog-item";
      title: string;
      subtitle: string;
      badge: ProductServiceItemType;
      vat: number;
      unit: string;
      description?: string | null;
    };

// Official VAT brackets for Greece, including the 30% island reductions and zero-rated cases.
const GREEK_VAT_RATES = ["24", "17", "13", "9", "6", "4", "3", "0"] as const;
const DEFAULT_VAT_RATE = GREEK_VAT_RATES[0];

const defaultState: FormState = {
  customName: "",
  defaultPrice: "",
  vatRate: DEFAULT_VAT_RATE,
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
  onSubmit,
}: CatalogItemDialogProps) => {
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const { toast } = useToast();
  const [formState, setFormState] = useState<FormState>(defaultState);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [manualState, setManualState] =
    useState<CatalogManualTemplateState>(manualDefaultState);
  const [activeTab, setActiveTab] = useState("details");
  const [isMadeInHouse, setIsMadeInHouse] = useState(false);
  const [locationId, setLocationId] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // The owner decides the item type; a template or classification code only suggests it.
  const [itemType, setItemType] = useState<ProductServiceItemType>("product");
  const isManagedFromInventory = Boolean(item?.managedFromInventory);
  const effectiveItemType = itemType;
  const unitOptions = useMemo(
    () => getUnitSelectOptions(getCatalogUnitOptions(), formState.unitLabel),
    [formState.unitLabel],
  );

  const vatRateOptions = useMemo(() => {
    const options = new Set<string>(GREEK_VAT_RATES);
    if (formState.vatRate) {
      options.add(formState.vatRate);
    }
    return Array.from(options).sort((a, b) => Number(b) - Number(a));
  }, [formState.vatRate]);

  const headerTitle =
    mode === "create" ? t("Add to catalog") : t("Edit catalog item");

  const showComponentsTab = useMemo(() => {
    if (effectiveItemType !== "product") {
      return false;
    }
    if (isManagedFromInventory) {
      return false;
    }
    if (mode === "create") {
      return true;
    }
    if (!item) {
      return false;
    }
    return true;
  }, [effectiveItemType, isManagedFromInventory, item, mode]);
  const isComponentsTabLocked = showComponentsTab && !isMadeInHouse;
  const showSuppliersTab = mode === "edit" && Boolean(item) && !isManagedFromInventory;
  const showBundleTab =
    mode === "edit" && Boolean(item) && !isManagedFromInventory && item.itemType === "bundle";
  const dialogTabCount =
    1 + Number(showComponentsTab) + Number(showBundleTab) + Number(showSuppliersTab);
  const dialogTabListClassName =
    dialogTabCount === 4
      ? "grid w-full grid-cols-4"
      : dialogTabCount === 3
        ? "grid w-full grid-cols-3"
        : dialogTabCount === 2
          ? "grid w-full grid-cols-2"
          : "grid w-full grid-cols-1";

  const contextSummary = useMemo<ContextSummary | null>(() => {
    if (mode === "create" && template) {
      return {
        kind: "template-reference",
        badge: template.itemType,
        categoryLabel: template.categoryLabel,
        categoryCode: template.categoryCode,
        sectorLabel: template.sectorLabel,
        vat: template.vatRate,
        unit: formatUnitLabel(template.unitLabel),
      };
    }
    if (mode === "edit" && item) {
      return {
        kind: "catalog-item",
        title: item.customName,
        subtitle: `${item.categoryCode} · ${item.categoryLabel}`,
        badge: item.itemType,
        vat: item.vatRate,
        unit: formatUnitLabel(item.unitLabel),
        description: item.notes,
      };
    }
    return null;
  }, [item, mode, template]);

  useEffect(() => {
    if (!open) {
      setFormState(defaultState);
      setManualState(manualDefaultState);
      setIsSubmitting(false);
      setActiveTab("details");
      setIsMadeInHouse(false);
      setLocationId("");
      setAdvancedOpen(false);
      setItemType("product");
      return;
    }

    if (mode === "create" && template) {
      setItemType(template.itemType);
      setFormState({
        customName: template.templateName,
        defaultPrice: "",
        vatRate: template.vatRate?.toString() ?? DEFAULT_VAT_RATE,
        unitLabel: normalizeCatalogUnitValue(template.unitLabel, "pcs"),
        notes: template.description ?? "",
      });
      setManualState(manualDefaultState);
      setIsMadeInHouse(false);
      // A template-sourced create carries a prefilled description; expand the
      // Advanced section so it stays visible rather than silently tucked away.
      setAdvancedOpen(Boolean(template.description));
      return;
    }

    if (mode === "create" && manualMode) {
      setFormState((prev) => ({
        ...prev,
        vatRate: prev.vatRate || DEFAULT_VAT_RATE,
      }));
      setIsMadeInHouse(false);
      setAdvancedOpen(false);
      return;
    }

    if (mode === "edit" && item) {
      setItemType(item.itemType);
      setFormState({
        customName: item.customName,
        defaultPrice: item.defaultPrice.toString(),
        vatRate: item.vatRate.toString(),
        unitLabel: normalizeCatalogUnitValue(item.unitLabel, "pcs"),
        notes: item.notes ?? "",
      });
      setManualState(manualDefaultState);
      setIsMadeInHouse(Boolean(item.isMadeInHouse));
      setLocationId(item.locationId ?? "");
      // Auto-expand Advanced when this item already carries advanced settings
      // (made-in-house or a saved description) so nothing looks lost on edit.
      setAdvancedOpen(Boolean(item.isMadeInHouse) || Boolean(item.notes));
    }
  }, [item, manualMode, mode, open, template]);

  useEffect(() => {
    if (
      activeTab === "components" &&
      (!showComponentsTab || isComponentsTabLocked)
    ) {
      setActiveTab("details");
      return;
    }
    if (activeTab === "bundle-items" && !showBundleTab) {
      setActiveTab("details");
      return;
    }
    if (activeTab === "suppliers" && !showSuppliersTab) {
      setActiveTab("details");
    }
  }, [
    activeTab,
    isComponentsTabLocked,
    showBundleTab,
    showComponentsTab,
    showSuppliersTab,
  ]);

  const handleInputChange = (field: keyof FormState, value: string) => {
    setFormState((prev) => ({
      ...prev,
      [field]: value,
    }));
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
      });
      return;
    }
    const numericPrice = Number(formState.defaultPrice || 0);
    const numericVat = Number(formState.vatRate || DEFAULT_VAT_RATE);

    if (Number.isNaN(numericPrice) || Number.isNaN(numericVat)) {
      toast({
        title: t("Validation error"),
        description: t("Please provide valid numeric values."),
        variant: "destructive",
      });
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

    setIsSubmitting(true);
    try {
      await onSubmit(payload);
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
  const showMadeInHouse = !isManagedFromInventory && effectiveItemType === "product";
  // The Advanced section is always present: it always holds the notes/
  // description field (disabled but still shown when the item is managed from
  // Inventory, matching the prior behaviour), plus the made-in-house switch and
  // manual-template advanced fields when those apply.

  const renderFormFields = () => (
    <>
      {isManagedFromInventory ? (
        <div className="korvin-dialog-surface p-4 text-sm text-muted-foreground">
          {t("Managed from Inventory")}. {t("Edit name, price, unit, and active state from the linked inventory item instead.")}
        </div>
      ) : null}

      {isManualCreate && (
        <CatalogManualTemplateFields
          state={manualState}
          onChange={handleManualChange}
          variant="essential"
        />
      )}

      <Field>
        <FieldLabel htmlFor="customName">{t("Display name")} <span className="korvin-dialog-required">*</span></FieldLabel>
        <Input
          id="customName"
          value={formState.customName}
          onChange={(event) =>
            handleInputChange("customName", event.target.value)
          }
          placeholder={t("How this item appears in your catalog")}
          maxLength={255}
          disabled={isManagedFromInventory}
        />
      </Field>

      <Field>
        <FieldLabel htmlFor="itemType">{t("Item type")}</FieldLabel>
        <Select
          value={itemType}
          onValueChange={(value: ProductServiceItemType) => setItemType(value)}
          disabled={isManagedFromInventory}
        >
          <SelectTrigger id="itemType">
            <SelectValue placeholder={t("Select item type")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="product">{t("Product")}</SelectItem>
            <SelectItem value="service">{t("Service")}</SelectItem>
            <SelectItem value="bundle">{t("Bundle")}</SelectItem>
          </SelectContent>
        </Select>
      </Field>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Field>
          <FieldLabel htmlFor="defaultPrice">{t("Default price")}</FieldLabel>
          <MoneyInput
            id="defaultPrice"
            currencyCode={organizationCurrency}
            min="0"
            step="0.01"
            value={formState.defaultPrice}
            onChange={(event) =>
              handleInputChange("defaultPrice", event.target.value)
            }
            disabled={isManagedFromInventory}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="vatRate">{t("VAT (%)")}</FieldLabel>
          <Select
            value={formState.vatRate}
            onValueChange={(value) => handleInputChange("vatRate", value)}
            disabled={isManagedFromInventory}
          >
            <SelectTrigger id="vatRate">
              <SelectValue placeholder={t("Select VAT rate")} />
            </SelectTrigger>
            <SelectContent>
              {vatRateOptions.map((option) => (
                <SelectItem
                  key={option}
                  value={option}
                >
                  {option === "0" ? `${t("αφορολόγητο")} (0%)` : `${option}%`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="unitLabel">{t("Unit label")}</FieldLabel>
          <Select
            value={formState.unitLabel}
            onValueChange={(value) => handleInputChange("unitLabel", value)}
            disabled={isManagedFromInventory}
          >
            <SelectTrigger id="unitLabel">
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

      <LocationSelect
        value={locationId}
        onChange={setLocationId}
        id="catalog-item-location"
        disabled={isManagedFromInventory}
        showQuickAdd={false}
      />

      <Collapsible
        open={advancedOpen}
        onOpenChange={setAdvancedOpen}
        className="rounded-lg border bg-background/40"
      >
        <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
              aria-expanded={advancedOpen}
            >
              <span className="text-sm font-medium">{t("Advanced options")}</span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                  advancedOpen && "rotate-180",
                )}
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="grid gap-4 border-t p-4">
              {showMadeInHouse ? (
                <div className="flex items-center justify-between rounded-lg border bg-background/70 p-4">
                  <div>
                    <p className="text-sm font-medium">{t("Made in house")}</p>
                    <p className="text-sm text-muted-foreground">
                      {t("Enable this if sales should consume inventory components instead of finished stock.")}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("After saving, use the Components tab to link the inventory items this product consumes.")}
                    </p>
                  </div>
                  <Switch checked={isMadeInHouse} onCheckedChange={setIsMadeInHouse} />
                </div>
              ) : null}

              {isManualCreate && (
                <CatalogManualTemplateFields
                  state={manualState}
                  onChange={handleManualChange}
                  variant="advanced"
                />
              )}

              <Field>
                <FieldLabel htmlFor="notes">{t("Notes / description")}</FieldLabel>
                <Textarea
                  id="notes"
                  value={formState.notes}
                  onChange={(event) => handleInputChange("notes", event.target.value)}
                  placeholder={t("Optional notes that appear when selecting the item")}
                  maxLength={2000}
                  rows={4}
                  disabled={isManagedFromInventory}
                />
              </Field>
            </div>
          </CollapsibleContent>
        </Collapsible>
    </>
  );

  const sidecarActions: SidecarAction[] = [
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
    <DialogSidecarHost
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          onClose();
        }
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        module="products-services"
        contentClassName="max-w-2xl"
        title={headerTitle}
      >
        {contextSummary ? (
          contextSummary.kind === "template-reference" ? (
            <div className="korvin-dialog-surface space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="secondary"
                  className="tracking-wide"
                >
                  {t(contextSummary.badge)}
                </Badge>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-[0.72rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    {t("Category label")}
                  </p>
                  <p className="break-words text-sm font-medium text-foreground">
                    {contextSummary.categoryLabel}
                  </p>
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-[0.72rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    {t("Category code (ΚΑΔ)")}
                  </p>
                  <p className="break-all font-mono text-sm text-foreground">
                    {contextSummary.categoryCode}
                  </p>
                </div>
                {contextSummary.sectorLabel ? (
                  <div className="min-w-0 space-y-1">
                    <p className="text-[0.72rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                      {t("Sector")}
                    </p>
                    <p className="break-words text-sm font-medium text-foreground">
                      {contextSummary.sectorLabel}
                    </p>
                  </div>
                ) : null}
                <div className="min-w-0 space-y-1">
                  <p className="text-[0.72rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    {t("VAT")}
                  </p>
                  <p className="text-sm font-medium text-foreground">
                    {contextSummary.vat}%
                  </p>
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-[0.72rem] font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    {t("Unit")}
                  </p>
                  <p className="break-words text-sm font-medium text-foreground">
                    {contextSummary.unit}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="korvin-dialog-surface p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="secondary"
                  className="tracking-wide"
                >
                  {t(contextSummary.badge)}
                </Badge>
                <span className="text-sm text-muted-foreground">
                  {contextSummary.subtitle}
                </span>
              </div>
              <p className="text-base font-semibold">{contextSummary.title}</p>
              <div className="flex gap-4 text-xs text-muted-foreground">
                <span>
                  {t("VAT")}: {contextSummary.vat}%
                </span>
                <span>
                  {t("Unit")}: {contextSummary.unit}
                </span>
              </div>
              {contextSummary.description ? (
                <p className="text-sm text-muted-foreground">
                  {contextSummary.description}
                </p>
              ) : null}
            </div>
          )
        ) : null}

        {showComponentsTab || showSuppliersTab || showBundleTab ? (
          <TabbedFormShell
            value={activeTab}
            onValueChange={setActiveTab}
            tabsClassName={cn(contextSummary && "mt-4")}
            listAriaLabel={t("Catalog item sections")}
            listClassName={dialogTabListClassName}
            triggers={
              <>
                <TabsTrigger value="details">
                  <Info />
                  {t("Details")}
                </TabsTrigger>
                {showComponentsTab ? (
                  <TabsTrigger
                    value="components"
                    disabled={isComponentsTabLocked}
                  >
                    <Package />
                    {t("Components")}
                  </TabsTrigger>
                ) : null}
                {showBundleTab ? (
                  <TabsTrigger value="bundle-items">
                    <Package />
                    {t("Bundle items")}
                  </TabsTrigger>
                ) : null}
                {showSuppliersTab ? (
                  <TabsTrigger value="suppliers">
                    <Factory />
                    {t("Suppliers")}
                  </TabsTrigger>
                ) : null}
              </>
            }
            afterBody={
              <FormDialogFooter className="mt-6">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onClose}
                >
                  <X />
                  {t("Cancel")}
                </Button>
                <Button
                  type="button"
                  onClick={handleSubmit}
                  disabled={
                    isSubmitting ||
                    isManagedFromInventory ||
                    !(
                      activeTab === "details" ||
                      (mode === "create" && activeTab === "components")
                    )
                  }
                  className={cn(isSubmitting && "opacity-80")}
                >
                  {mode === "create" ? <Plus /> : <Save />}
                  {isSubmitting
                    ? t("Saving...")
                    : mode === "create"
                      ? t("Add Catalog Item")
                      : t("Update Catalog Item")}
                </Button>
              </FormDialogFooter>
            }
          >
            <TabbedFormContent
              value="details"
            >
              <div className="grid gap-4">{renderFormFields()}</div>
            </TabbedFormContent>

            <TabbedFormContent
              value="components"
            >
              {mode === "create" ? (
                <div className="korvin-dialog-surface p-4 text-sm text-muted-foreground">
                  {t("Save this catalog item first, then return here to link the inventory components it consumes.")}
                </div>
              ) : (
                item && <ProductComponentsManager product={item} />
              )}
            </TabbedFormContent>
            <TabbedFormContent value="bundle-items">
              {item && <ProductBundleManager product={item} />}
            </TabbedFormContent>
            <TabbedFormContent value="suppliers">
              {item && <ProductSuppliersManager product={item} />}
            </TabbedFormContent>
          </TabbedFormShell>
        ) : (
          <>
            <div className={cn("grid gap-4", contextSummary && "mt-4")}>
              {renderFormFields()}
            </div>

            <FormDialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
              >
                <X />
                {t("Cancel")}
              </Button>
              <Button
                type="button"
                onClick={handleSubmit}
                disabled={
                  isSubmitting ||
                  isManagedFromInventory ||
                  (mode === "create" && !template && !manualMode)
                }
                className={cn(isSubmitting && "opacity-80")}
              >
                {mode === "create" ? <Plus /> : <Save />}
                {isSubmitting
                  ? t("Saving...")
                  : mode === "create"
                    ? t("Add Catalog Item")
                    : t("Update Catalog Item")}
              </Button>
            </FormDialogFooter>
          </>
        )}
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default CatalogItemDialog;
