import { useState, useEffect, useMemo, useRef } from "react";
import BarcodeScanButton from "@/components/inventory/BarcodeScanButton";
import CategoryDialog from "@/components/inventory/CategoryDialog";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldError,
  FieldHint,
  FieldLabel,
  FieldSection,
  FieldToggle,
} from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/state";
import { Badge } from "@/components/ui/badge";
import {
  saveInventoryItem,
  getInventoryItemById,
  getInventorySuppliers,
  fetchProductServiceTemplates,
  type InventoryItem,
  type InventoryCategory,
  type InventoryItemStatus,
  type InventoryItemSupplier,
  type InventorySupplier,
  type ProductServiceTemplate,
} from "@/lib/storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { PlusIcon, FloppyDiskIcon, TrashIcon, StarIcon, XIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { EditableCollectionSection } from "@/components/ui/editable-collection-section";
import { sanitizeText } from "@/lib/sanitize";
import {
  catalogManualTemplateSchema,
  inventoryItemSchema,
  validateInput,
} from "@/lib/validation";
import { formatMoney } from "@/shared/currency";
import {
  getInventoryUnitOptions,
  getUnitSelectOptions,
  formatUnitLabel,
  normalizeInventoryUnitValue,
} from "@/lib/unit-options";
import CatalogManualTemplateFields, {
  type CatalogManualTemplateState,
} from "@/components/catalog/CatalogManualTemplateFields";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useTaxSettings } from "@/hooks/use-tax-settings";

interface InventoryItemDialogProps {
  open: boolean;
  onClose: () => void;
  item?: InventoryItem;
  categories: InventoryCategory[];
  availableSuppliers?: InventorySupplier[];
  /** Receives the created/updated item so callers (sidecar quick-add) can flow
   *  it back into a host form. */
  onUpdate: (item?: InventoryItem) => void;
}

const defaultManualTemplateState: CatalogManualTemplateState = {
  categoryCode: "",
  categoryLabel: "",
  templateName: "",
  itemType: "product",
  description: "",
};

const InventoryItemDialog = ({
  open,
  onClose,
  item,
  categories,
  availableSuppliers: providedSuppliers,
  onUpdate,
}: InventoryItemDialogProps) => {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"sku" | "name" | "costPrice" | "sellingPrice" | "catalogTemplateId", string>>>({});
  const clearError = (field: keyof typeof errors) => {
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  };
  const bodyRef = useRef<HTMLDivElement>(null);
  const [availableSuppliers, setAvailableSuppliers] = useState<
    InventorySupplier[]
  >([]);
  const [availableTemplates, setAvailableTemplates] = useState<
    ProductServiceTemplate[]
  >([]);

  // Form state - Basic Info
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  // Categories created via the sidecar quick-add, merged into the dropdown.
  const [extraCategories, setExtraCategories] = useState<InventoryCategory[]>(
    [],
  );
  const allCategories = useMemo(
    () => [
      ...categories,
      ...extraCategories.filter((e) => !categories.some((c) => c.id === e.id)),
    ],
    [categories, extraCategories],
  );
  const [unit, setUnit] = useState("pcs");
  const unitOptions = getUnitSelectOptions(getInventoryUnitOptions(), unit);
  const [status, setStatus] = useState<InventoryItemStatus>("active");
  const [location, setLocation] = useState("");
  const [locationId, setLocationId] = useState("");
  const [weightKg, setWeightKg] = useState<string>("");
  const [notes, setNotes] = useState("");

  // Form state - Pricing
  const [costPrice, setCostPrice] = useState<string>("0");
  const [sellingPrice, setSellingPrice] = useState<string>("");
  const [wholesalePrice, setWholesalePrice] = useState<string>("");

  // Form state - Stock Settings
  const [currentStock, setCurrentStock] = useState<string>("0");
  const [minimumStock, setMinimumStock] = useState<string>("0");
  const [reorderPoint, setReorderPoint] = useState<string>("0");
  const [reorderQuantity, setReorderQuantity] = useState<string>("1");
  const [trackStock, setTrackStock] = useState(true);
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [trackingMode, setTrackingMode] = useState<"" | "serial" | "lot">("");
  const [warrantyMonths, setWarrantyMonths] = useState("");
  const [taxGroupId, setTaxGroupId] = useState("");
  const { settings: taxSettings, groupLabel } = useTaxSettings();

  // Form state - Suppliers
  const [suppliers, setSuppliers] = useState<InventoryItemSupplier[]>([]);
  const [primarySupplierId, setPrimarySupplierId] = useState<string>("");

  // Form state - Sales
  const [isSellable, setIsSellable] = useState(false);
  const [isMadeInHouse, setIsMadeInHouse] = useState(false);
  const [salesTemplateMode, setSalesTemplateMode] = useState<"template" | "manual">(
    "template",
  );
  const [catalogTemplateId, setCatalogTemplateId] = useState("");
  const [manualTemplateState, setManualTemplateState] =
    useState<CatalogManualTemplateState>(defaultManualTemplateState);

  // Load suppliers list
  useEffect(() => {
    const loadSupportData = async () => {
      try {
        const [supplierData, templateData] = await Promise.all([
          providedSuppliers
            ? Promise.resolve(providedSuppliers)
            : getInventorySuppliers({ status: "active" }),
          fetchProductServiceTemplates({ type: "product", limit: 300 }),
        ]);
        setAvailableSuppliers(supplierData);
        setAvailableTemplates(templateData);
      } catch (error) {
        console.error("Error loading inventory support data:", error);
      }
    };
    if (open) {
      loadSupportData();
    }
  }, [open, providedSuppliers]);

  // Load item details when editing
  useEffect(() => {
    const loadItemDetails = async () => {
      if (open && item?.id) {
        setIsLoadingDetails(true);
        try {
          const details = await getInventoryItemById(item.id);
          if (details?.suppliers) {
            setSuppliers(details.suppliers);
          }
        } catch (error) {
          console.error("Error loading item details:", error);
        } finally {
          setIsLoadingDetails(false);
        }
      }
    };
    loadItemDetails();
  }, [open, item?.id]);

  // Reset form when dialog opens/closes or item changes
  useEffect(() => {
    if (open) {
      setErrors({});
      if (item) {
        // Editing existing item
        setSku(item.sku);
        setBarcode(item.barcode || "");
        setName(item.name);
        setDescription(item.description || "");
        setCategoryId(item.categoryId?.toString() || "");
        setUnit(normalizeInventoryUnitValue(item.unit));
        setStatus(item.status);
        setLocation(item.location || "");
        setLocationId(item.locationId ?? "");
        setWeightKg(item.weightKg?.toString() || "");
        setNotes(item.notes || "");
        setCostPrice(item.costPrice.toString());
        setSellingPrice(item.sellingPrice?.toString() || "");
        setWholesalePrice(item.wholesalePrice?.toString() || "");
        setCurrentStock(item.currentStock.toString());
        setMinimumStock(item.minimumStock.toString());
        setReorderPoint(item.reorderPoint.toString());
        setReorderQuantity(item.reorderQuantity.toString());
        setTrackStock(item.trackStock);
        setAllowNegativeStock(item.allowNegativeStock);
        setTrackingMode(item.trackingMode === "serial" || item.trackingMode === "lot" ? item.trackingMode : "");
        setWarrantyMonths(item.warrantyMonths == null ? "" : String(item.warrantyMonths));
        setTaxGroupId(item.taxGroupId ?? "");
        setPrimarySupplierId(item.primarySupplierId || "");
        setIsSellable(Boolean(item.isSellable));
        setIsMadeInHouse(Boolean(item.linkedCatalogSummary?.isMadeInHouse));
        setCatalogTemplateId(item.linkedCatalogSummary?.templateId || "");
        setSalesTemplateMode("template");
        setManualTemplateState({
          ...defaultManualTemplateState,
          templateName: item.linkedCatalogItemName || item.name,
        });
        // This item's supplier links load separately; the last item's must not linger.
        setSuppliers(item.suppliers ?? []);
      } else {
        // Adding new item - reset form
        setSku("");
        setBarcode("");
        setName("");
        setDescription("");
        setCategoryId("");
        setUnit("pcs");
        setStatus("active");
        setLocation("");
        setLocationId("");
        setWeightKg("");
        setNotes("");
        setCostPrice("0");
        setSellingPrice("");
        setWholesalePrice("");
        setCurrentStock("0");
        setMinimumStock("0");
        setReorderPoint("0");
        setReorderQuantity("1");
        setTrackStock(true);
        setAllowNegativeStock(false);
        setTrackingMode("");
        setWarrantyMonths("");
        setTaxGroupId("");
        setPrimarySupplierId("");
        setSuppliers([]);
        setIsSellable(false);
        setIsMadeInHouse(false);
        setCatalogTemplateId("");
        setSalesTemplateMode("template");
        setManualTemplateState({
          ...defaultManualTemplateState,
          templateName: "",
        });
      }
    }
  }, [open, item]);

  const handleAddSupplier = () => {
    setSuppliers([
      ...suppliers,
      {
        supplierId: "",
        supplierSku: "",
        costPrice: undefined,
        leadTimeDays: undefined,
        minimumOrderQty: undefined,
        isPreferred: suppliers.length === 0,
      },
    ]);
  };

  const handleRemoveSupplier = (index: number) => {
    const newSuppliers = suppliers.filter((_, i) => i !== index);
    // If removed supplier was preferred, make first one preferred
    if (suppliers[index].isPreferred && newSuppliers.length > 0) {
      newSuppliers[0].isPreferred = true;
    }
    setSuppliers(newSuppliers);
  };

  const handleSupplierChange = <K extends keyof InventoryItemSupplier>(
    index: number,
    field: K,
    value: InventoryItemSupplier[K]
  ) => {
    const newSuppliers = [...suppliers];
    if (field === "isPreferred" && value === true) {
      // Only one supplier can be preferred
      newSuppliers.forEach((s, i) => {
        s.isPreferred = i === index;
      });
    } else {
      newSuppliers[index] = {
        ...newSuppliers[index],
        [field]: value,
      };
    }
    setSuppliers(newSuppliers);
  };

  const handleManualTemplateChange = <K extends keyof CatalogManualTemplateState>(
    field: K,
    value: CatalogManualTemplateState[K]
  ) => {
    setManualTemplateState((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleSubmit = async () => {
    // What the form can tell is wrong is said under the field, and the first
    // such field takes focus; anything the schema refuses below is a toast.
    const refused: typeof errors = {
      sku: sku.trim() ? undefined : t("SKU is required"),
      name: name.trim() ? undefined : t("Item name is required"),
      // The form used to refuse an empty cost; it is not read as zero now either.
      costPrice: costPrice.trim() ? undefined : t("Cost price is required"),
      sellingPrice:
        isSellable && !sellingPrice ? t("Selling price is required when the item is sellable") : undefined,
      catalogTemplateId:
        isSellable && salesTemplateMode === "template" && !catalogTemplateId
          ? t("Select a catalog template for the sellable item")
          : undefined,
    };
    setErrors(refused);
    const firstRefused = (["sku", "name", "costPrice", "sellingPrice", "catalogTemplateId"] as const).find((field) => refused[field]);
    if (firstRefused) {
      bodyRef.current?.querySelector<HTMLElement>(`#${firstRefused}`)?.focus();
      return;
    }

    setIsSubmitting(true);

    try {
      const validation = validateInput(inventoryItemSchema, {
        sku: sanitizeText(sku.toUpperCase(), 100),
        barcode: sanitizeText(barcode, 100) || undefined,
        name: sanitizeText(name, 255),
        description: sanitizeText(description, 2000) || undefined,
        categoryId:
          categoryId && categoryId !== "none" ? categoryId : undefined,
        unit: sanitizeText(unit, 20),
        status,
        location: sanitizeText(location, 255) || undefined,
        weightKg: weightKg ? parseFloat(weightKg) : undefined,
        notes: sanitizeText(notes, 2000) || undefined,
        costPrice: parseFloat(costPrice) || 0,
        sellingPrice: sellingPrice ? parseFloat(sellingPrice) : undefined,
        wholesalePrice: wholesalePrice ? parseFloat(wholesalePrice) : undefined,
        currentStock: parseFloat(currentStock) || 0,
        minimumStock: parseFloat(minimumStock) || 0,
        reorderPoint: parseFloat(reorderPoint) || 0,
        reorderQuantity: parseFloat(reorderQuantity) || 1,
        trackStock,
        allowNegativeStock,
        trackingMode: trackingMode || null,
        warrantyMonths: warrantyMonths.trim() === "" ? null : Number(warrantyMonths),
        taxGroupId: taxGroupId || null,
        primarySupplierId: primarySupplierId || undefined,
        suppliers: suppliers
          .filter((s) => Boolean(s.supplierId))
          .map((s) => ({
            supplierId: s.supplierId,
            supplierSku: sanitizeText(s.supplierSku || "", 100) || undefined,
            costPrice: s.costPrice,
            leadTimeDays: s.leadTimeDays,
            minimumOrderQty: s.minimumOrderQty,
            isPreferred: s.isPreferred,
          })),
      });

      if (!validation.success) {
        toast({
          title: t("Couldn't save changes"),
          description: validation.error || t("Please review item details"),
          variant: "destructive",
        });
        return;
      }

      let sellableConfig:
        | {
            enabled: boolean;
            templateId?: string;
            isMadeInHouse?: boolean;
            manualTemplate?: {
              categoryCode: string;
              categoryLabel: string;
              templateName: string;
              itemType: "product";
              description?: string;
            };
          }
        | undefined;

      if (isSellable) {
        if (salesTemplateMode === "manual") {
          const manualValidation = validateInput(catalogManualTemplateSchema, {
            categoryCode: sanitizeText(manualTemplateState.categoryCode, 50),
            categoryLabel: sanitizeText(manualTemplateState.categoryLabel, 255),
            templateName:
              sanitizeText(manualTemplateState.templateName || name, 255) ||
              sanitizeText(name, 255),
            description:
              sanitizeText(manualTemplateState.description, 1000) || undefined,
          });

          if (!manualValidation.success) {
            toast({
              title: t("Couldn't save changes"),
              description:
                manualValidation.error || t("Please review selling details"),
              variant: "destructive",
            });
            return;
          }

          sellableConfig = {
            enabled: true,
            isMadeInHouse,
            manualTemplate: {
              categoryCode: manualValidation.data.categoryCode,
              categoryLabel: manualValidation.data.categoryLabel,
              templateName: manualValidation.data.templateName,
              itemType: "product",
              description: manualValidation.data.description,
            },
          };
        } else {
          sellableConfig = {
            enabled: true,
            templateId: catalogTemplateId,
            isMadeInHouse,
          };
        }
      } else if (item?.linkedCatalogItemId) {
        sellableConfig = { enabled: false };
      }

      const itemData = {
        id: item?.id,
        version: item?.version,
        sku: validation.data.sku,
        barcode: validation.data.barcode,
        name: validation.data.name,
        description: validation.data.description,
        categoryId: validation.data.categoryId,
        unit: validation.data.unit,
        status: validation.data.status,
        location: validation.data.location,
        locationId: locationId || undefined,
        weightKg: validation.data.weightKg,
        notes: validation.data.notes,
        costPrice: validation.data.costPrice,
        sellingPrice: validation.data.sellingPrice,
        wholesalePrice: validation.data.wholesalePrice,
        currentStock: validation.data.currentStock,
        minimumStock: validation.data.minimumStock,
        reorderPoint: validation.data.reorderPoint,
        reorderQuantity: validation.data.reorderQuantity,
        trackStock: validation.data.trackStock,
        allowNegativeStock: validation.data.allowNegativeStock,
        trackingMode: trackingMode || null,
        warrantyMonths: warrantyMonths.trim() === "" ? null : Number(warrantyMonths),
        taxGroupId: taxGroupId || null,
        primarySupplierId: validation.data.primarySupplierId,
        suppliers: validation.data.suppliers?.map((supplierLink) => ({
          supplierId: supplierLink.supplierId,
          supplierSku: supplierLink.supplierSku,
          costPrice: supplierLink.costPrice,
          leadTimeDays: supplierLink.leadTimeDays,
          minimumOrderQty: supplierLink.minimumOrderQty,
          isPreferred: supplierLink.isPreferred,
        })),
        sellableConfig,
      };

      const savedItem = await saveInventoryItem(itemData);

      toast({
        title: t("Changes saved"),
        description: item
          ? t("Item updated successfully")
          : t("Item added successfully"),
          actions: [toastLinks.inventory()],
      });

      onUpdate(savedItem);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          (item ? t("Failed to update item") : t("Failed to add item")),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCategoryCreated = (created?: InventoryCategory) => {
    if (!created) return;
    setExtraCategories((prev) =>
      prev.some((c) => c.id === created.id) ? prev : [...prev, created],
    );
    setCategoryId(created.id.toString());
  };

  const handleSupplierCreated = (created?: InventorySupplier) => {
    if (!created) return;
    setAvailableSuppliers((prev) =>
      prev.some((s) => s.id === created.id) ? prev : [...prev, created],
    );
    // Auto-link the fresh supplier to this item (preferred if it's the first).
    setSuppliers((prev) =>
      prev.some((s) => s.supplierId === created.id)
        ? prev
        : [
            ...prev,
            {
              supplierId: created.id,
              supplierSku: "",
              costPrice: undefined,
              leadTimeDays: undefined,
              minimumOrderQty: undefined,
              isPreferred: prev.length === 0,
            },
          ],
    );
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "supplier",
      label: t("New supplier"),
      icon: OPERATION_MODULE_ICONS["suppliers-orders"],
      render: ({ close }) => (
        <SupplierDialog open onClose={close} onUpdate={handleSupplierCreated} />
      ),
    },
    {
      id: "category",
      label: t("New category"),
      icon: OPERATION_MODULE_ICONS.inventory,
      render: ({ close }) => (
        <CategoryDialog
          open
          sortOrder={allCategories.length}
          onClose={close}
          onUpdate={handleCategoryCreated}
        />
      ),
    },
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

  const margin =
    costPrice && sellingPrice && parseFloat(costPrice) > 0
      ? ((parseFloat(sellingPrice) - parseFloat(costPrice)) / parseFloat(costPrice)) * 100
      : null;

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        contentClassName="max-w-3xl"
        title={item ? t("Edit Inventory Item") : t("Add Inventory Item")}
      >
        {/* Not a <form>: inside one, a Select mirrors itself into a native
            select that drops a value whose options (templates, suppliers) have
            not loaded yet. The shell wires Enter to the footer's button. */}
        <div ref={bodyRef}>
          <FieldSection title={t("Basic Info")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="sku">
                  {t("SKU")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="sku"
                  value={sku}
                  onChange={(e) => {
                    setSku(e.target.value.toUpperCase());
                    clearError("sku");
                  }}
                  placeholder={t("e.g., ITEM-001")}
                  maxLength={100}
                  aria-required="true"
                  aria-invalid={errors.sku ? true : undefined}
                  aria-describedby={errors.sku ? "sku-error" : undefined}
                />
                {errors.sku && <FieldError id="sku-error">{errors.sku}</FieldError>}
              </Field>

              <Field>
                <FieldLabel htmlFor="barcode">{t("Barcode")}</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id="barcode"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder={t("Enter barcode")}
                    maxLength={100}
                    className="flex-1"
                  />
                  <BarcodeScanButton onScan={setBarcode} />
                </div>
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="name">
                {t("Item Name")} <span className="kleaf-dialog-required">*</span>
              </FieldLabel>
              <Input
                id="name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  clearError("name");
                }}
                placeholder={t("Enter item name")}
                maxLength={255}
                aria-required="true"
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errors.name ? "name-error" : undefined}
              />
              {errors.name && <FieldError id="name-error">{errors.name}</FieldError>}
            </Field>

            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Category")}</FieldLabel>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select category")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("No category")}</SelectItem>
                    {allCategories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id.toString()}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel>{t("Unit")}</FieldLabel>
                <Select value={unit} onValueChange={setUnit}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {unitOptions.map((u) => (
                      <SelectItem key={u.value} value={u.value}>
                        {u.labelKey === u.value ? u.labelKey : t(u.labelKey)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <LocationSelect
              value={locationId}
              onChange={setLocationId}
              id="inventory-item-location"
              showQuickAdd={false}
            />
          </FieldSection>

          <FieldSection title={t("Pricing")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="costPrice">
                  {t("Cost Price")} <span className="kleaf-dialog-required">*</span>
                </FieldLabel>
                <MoneyInput
                  id="costPrice"
                  currencyCode={organizationCurrency}
                  min="0"
                  max="99999999.99"
                  step="0.01"
                  value={costPrice}
                  onChange={(e) => {
                    setCostPrice(e.target.value);
                    clearError("costPrice");
                  }}
                  aria-required="true"
                  aria-invalid={errors.costPrice ? true : undefined}
                  aria-describedby={errors.costPrice ? "costPrice-error" : undefined}
                />
                {errors.costPrice && <FieldError id="costPrice-error">{errors.costPrice}</FieldError>}
              </Field>

              <Field>
                <FieldLabel htmlFor="sellingPrice">
                  {t("Selling Price")}
                  {isSellable ? (
                    <> <span className="kleaf-dialog-required">*</span></>
                  ) : null}
                </FieldLabel>
                <MoneyInput
                  id="sellingPrice"
                  currencyCode={organizationCurrency}
                  min="0"
                  max="99999999.99"
                  step="0.01"
                  value={sellingPrice}
                  onChange={(e) => {
                    setSellingPrice(e.target.value);
                    clearError("sellingPrice");
                  }}
                  aria-required={isSellable ? "true" : undefined}
                  aria-invalid={errors.sellingPrice ? true : undefined}
                  aria-describedby={
                    errors.sellingPrice ? "sellingPrice-error" : margin !== null ? "sellingPrice-margin" : undefined
                  }
                />
                {errors.sellingPrice ? (
                  <FieldError id="sellingPrice-error">{errors.sellingPrice}</FieldError>
                ) : margin !== null ? (
                  <FieldHint id="sellingPrice-margin">
                    {t("Profit Margin")}: <span className="font-mono tabular-nums">{margin.toFixed(1)}%</span>
                    {" · "}
                    {t("Profit per unit")}:{" "}
                    <span className="font-mono tabular-nums">
                      {formatMoney(parseFloat(sellingPrice) - parseFloat(costPrice), organizationCurrency)}
                    </span>
                  </FieldHint>
                ) : null}
              </Field>

              <Field>
                <FieldLabel htmlFor="wholesalePrice">{t("Wholesale Price")}</FieldLabel>
                <MoneyInput
                  id="wholesalePrice"
                  currencyCode={organizationCurrency}
                  min="0"
                  max="99999999.99"
                  step="0.01"
                  value={wholesalePrice}
                  onChange={(e) => setWholesalePrice(e.target.value)}
                />
              </Field>

              {/* The item's default tax group: its purchase and repair-order lines start from it. */}
              <Field>
                <FieldLabel htmlFor="taxGroupId">{t("Tax group")}</FieldLabel>
                <TaxGroupSelect
                  id="taxGroupId"
                  value={taxGroupId}
                  onChange={setTaxGroupId}
                  inheritLabel={`${t("Automatic")}: ${groupLabel(taxSettings.defaultTaxGroup ?? null)}`}
                />
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Stock Settings")}>
            {item ? (
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">
                  {t("Current Stock")}:{" "}
                  <span className="font-mono font-medium tabular-nums text-foreground">
                    {item.currentStock} {formatUnitLabel(item.unit)}
                  </span>
                  {(item.reservedStock ?? 0) > 0 ? (
                    <>
                      {" "}
                      ({item.reservedStock} {t("reserved")})
                    </>
                  ) : null}
                </p>
                <FieldHint>{t("Use stock adjustment to modify current stock levels")}</FieldHint>
              </div>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
              {!item ? (
                <Field>
                  <FieldLabel htmlFor="currentStock">{t("Initial Stock")}</FieldLabel>
                  <Input
                    id="currentStock"
                    type="number"
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    value={currentStock}
                    onChange={(e) => setCurrentStock(e.target.value)}
                  />
                </Field>
              ) : null}

              <Field>
                <FieldLabel htmlFor="minimumStock">{t("Minimum Stock")}</FieldLabel>
                <Input
                  id="minimumStock"
                  type="number"
                  min="0"
                  max="99999999.99"
                  step="0.01"
                  value={minimumStock}
                  onChange={(e) => setMinimumStock(e.target.value)}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="reorderPoint">{t("Reorder Point")}</FieldLabel>
                <Input
                  id="reorderPoint"
                  type="number"
                  min="0"
                  max="99999999.99"
                  step="0.01"
                  value={reorderPoint}
                  onChange={(e) => setReorderPoint(e.target.value)}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="reorderQuantity">{t("Reorder Quantity")}</FieldLabel>
                <Input
                  id="reorderQuantity"
                  type="number"
                  min="1"
                  max="99999999.99"
                  step="1"
                  value={reorderQuantity}
                  onChange={(e) => setReorderQuantity(e.target.value)}
                />
              </Field>
            </div>

            <FieldToggle
              htmlFor="trackStock"
              label={t("Track Stock")}
              description={t("Enable stock tracking for this item")}
            >
              <Switch id="trackStock" checked={trackStock} onCheckedChange={setTrackStock} />
            </FieldToggle>

            <FieldToggle
              htmlFor="allowNegative"
              label={t("Allow Negative Stock")}
              description={t("Allow stock to go below zero")}
            >
              <Switch id="allowNegative" checked={allowNegativeStock} onCheckedChange={setAllowNegativeStock} />
            </FieldToggle>

            {/* Unit tracking (strict): mode changes only while stock is 0 */}
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="trackingMode">{t("Unit tracking")}</FieldLabel>
                <Select
                  value={trackingMode || "__none__"}
                  onValueChange={(v) => setTrackingMode(v === "__none__" ? "" : (v as "serial" | "lot"))}
                  disabled={Boolean(item && item.currentStock !== 0 && (item.trackingMode || trackingMode))}
                >
                  <SelectTrigger id="trackingMode" aria-describedby="trackingMode-hint">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t("None")}</SelectItem>
                    <SelectItem value="serial">{t("Serial numbers")}</SelectItem>
                    <SelectItem value="lot">{t("Lots / batches (expiry)")}</SelectItem>
                  </SelectContent>
                </Select>
                <FieldHint id="trackingMode-hint">
                  {t("Changeable only while stock is 0. Movements then require serial/lot detail.")}
                </FieldHint>
              </Field>
              {trackingMode === "serial" ? (
                <Field>
                  <FieldLabel htmlFor="warrantyMonths">{t("Warranty (months)")}</FieldLabel>
                  <Input
                    id="warrantyMonths"
                    type="number"
                    min={0}
                    max={240}
                    value={warrantyMonths}
                    onChange={(e) => setWarrantyMonths(e.target.value)}
                    placeholder={t("No warranty")}
                  />
                </Field>
              ) : null}
            </div>
          </FieldSection>

          <FieldSection title={t("Sales")}>
            <FieldToggle
              htmlFor="isSellable"
              label={t("Sell this inventory item")}
              description={t("Creates or updates a linked catalog item used in sales.")}
            >
              <Switch
                id="isSellable"
                checked={isSellable}
                onCheckedChange={(checked) => {
                  setIsSellable(checked);
                  if (!checked) setErrors((current) => ({ ...current, sellingPrice: undefined, catalogTemplateId: undefined }));
                }}
              />
            </FieldToggle>

            {item?.linkedCatalogItemId ? (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="secondary">{item.isSellable ? t("Sellable") : t("Linked catalog item")}</Badge>
                <span className="font-medium">{item.linkedCatalogItemName || item.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{item.linkedCatalogItemId}</span>
              </p>
            ) : null}

            {isSellable ? (
              <>
                <div className="grid gap-4 md:grid-cols-2">
                  <Field>
                    <FieldLabel>{t("Catalog identity source")}</FieldLabel>
                    <Select
                      value={salesTemplateMode}
                      onValueChange={(value: "template" | "manual") => {
                        setSalesTemplateMode(value);
                        clearError("catalogTemplateId");
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="template">{t("Use template")}</SelectItem>
                        <SelectItem value="manual">{t("Manual category")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>

                  {salesTemplateMode === "template" ? (
                    <Field>
                      <FieldLabel htmlFor="catalogTemplateId">
                        {t("Catalog template")} <span className="kleaf-dialog-required">*</span>
                      </FieldLabel>
                      <Select
                        value={catalogTemplateId}
                        onValueChange={(value) => {
                          setCatalogTemplateId(value);
                          clearError("catalogTemplateId");
                        }}
                      >
                        <SelectTrigger
                          id="catalogTemplateId"
                          aria-required="true"
                          aria-invalid={errors.catalogTemplateId ? true : undefined}
                          aria-describedby={errors.catalogTemplateId ? "catalogTemplateId-error" : undefined}
                        >
                          <SelectValue placeholder={t("Select a template")} />
                        </SelectTrigger>
                        <SelectContent>
                          {availableTemplates.map((template) => (
                            <SelectItem key={template.id} value={template.id}>
                              {template.templateName} · {template.categoryCode}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {errors.catalogTemplateId && (
                        <FieldError id="catalogTemplateId-error">{errors.catalogTemplateId}</FieldError>
                      )}
                    </Field>
                  ) : null}
                </div>

                {salesTemplateMode === "manual" ? (
                  <CatalogManualTemplateFields
                    state={manualTemplateState}
                    onChange={handleManualTemplateChange}
                    itemTypeOptions={["product"]}
                  />
                ) : null}

                <FieldToggle
                  htmlFor="isMadeInHouse"
                  label={t("Made in house")}
                  description={t("Use this when the linked catalog item is produced internally.")}
                >
                  <Switch id="isMadeInHouse" checked={isMadeInHouse} onCheckedChange={setIsMadeInHouse} />
                </FieldToggle>
              </>
            ) : null}
          </FieldSection>

          <FieldSection
            title={`${t("Suppliers")} (${suppliers.length})`}
            description={t("Link suppliers to this inventory item")}
          >
            {isLoadingDetails ? (
              <div className="space-y-2" aria-busy="true">
                <Skeleton className="h-[var(--control-h)] w-full" />
                <Skeleton className="h-[var(--control-h)] w-2/3" />
              </div>
            ) : (
              <EditableCollectionSection
                headerClassName="justify-end"
                action={
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddSupplier}
                    disabled={availableSuppliers.length === 0}
                  >
                    <PlusIcon />
                    {t("Add Supplier")}
                  </Button>
                }
                isEmpty={suppliers.length === 0}
                emptyState={
                  availableSuppliers.length === 0 ? (
                    <EmptyState density="compact" title={t("No suppliers available. Add suppliers first.")} />
                  ) : (
                    <EmptyState
                      density="compact"
                      title={t("No suppliers linked yet")}
                      description={t("Click 'Add Supplier' to link suppliers to this item")}
                    />
                  )
                }
                bodyClassName="space-y-3"
              >
                {suppliers.map((supplier, index) => (
                  <div
                    key={index}
                    role="group"
                    aria-label={`${t("Supplier")} #${index + 1}`}
                    className="kleaf-subpanel space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-2 text-control font-medium text-foreground">
                        {t("Supplier")} #{index + 1}
                        {supplier.isPreferred && (
                          <Badge icon={StarIcon} variant="default">
                            {t("Preferred")}
                          </Badge>
                        )}
                      </p>
                      <DataTableIconActionButton
                        type="button"
                        tone="danger"
                        onClick={() => handleRemoveSupplier(index)}
                        aria-label={t("Remove supplier")}
                      >
                        <TrashIcon className="h-4 w-4" />
                      </DataTableIconActionButton>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <Field>
                        <FieldLabel>{t("Supplier")}</FieldLabel>
                        <Select
                          value={supplier.supplierId || ""}
                          onValueChange={(v) => handleSupplierChange(index, "supplierId", v)}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder={t("Select supplier")} />
                          </SelectTrigger>
                          <SelectContent>
                            {availableSuppliers.map((s) => (
                              <SelectItem key={s.id} value={s.id}>
                                {s.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`supplier-sku-${index}`}>{t("Supplier SKU")}</FieldLabel>
                        <Input
                          id={`supplier-sku-${index}`}
                          value={supplier.supplierSku || ""}
                          onChange={(e) => handleSupplierChange(index, "supplierSku", e.target.value)}
                          placeholder={t("Supplier's product code")}
                          maxLength={100}
                        />
                      </Field>
                    </div>

                    <div className="grid gap-3 md:grid-cols-3">
                      <Field>
                        <FieldLabel htmlFor={`supplier-cost-${index}`}>{t("Cost Price")}</FieldLabel>
                        <MoneyInput
                          id={`supplier-cost-${index}`}
                          currencyCode={organizationCurrency}
                          min="0"
                          max="99999999.99"
                          step="0.01"
                          value={supplier.costPrice || ""}
                          onChange={(e) =>
                            handleSupplierChange(
                              index,
                              "costPrice",
                              e.target.value ? parseFloat(e.target.value) : undefined,
                            )
                          }
                          placeholder="0.00"
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`supplier-lead-${index}`}>{t("Lead Time (days)")}</FieldLabel>
                        <Input
                          id={`supplier-lead-${index}`}
                          type="number"
                          min="0"
                          max="3650"
                          value={supplier.leadTimeDays || ""}
                          onChange={(e) =>
                            handleSupplierChange(
                              index,
                              "leadTimeDays",
                              e.target.value ? parseInt(e.target.value) : undefined,
                            )
                          }
                          placeholder="0"
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`supplier-moq-${index}`}>{t("Min Order Qty")}</FieldLabel>
                        <Input
                          id={`supplier-moq-${index}`}
                          type="number"
                          min="1"
                          max="999999"
                          value={supplier.minimumOrderQty || ""}
                          onChange={(e) =>
                            handleSupplierChange(
                              index,
                              "minimumOrderQty",
                              e.target.value ? parseInt(e.target.value) : undefined,
                            )
                          }
                          placeholder="1"
                        />
                      </Field>
                    </div>

                    <FieldToggle htmlFor={`preferred-${index}`} label={t("Preferred Supplier")}>
                      <Switch
                        id={`preferred-${index}`}
                        checked={supplier.isPreferred || false}
                        onCheckedChange={(checked) => handleSupplierChange(index, "isPreferred", checked)}
                      />
                    </FieldToggle>
                  </div>
                ))}
              </EditableCollectionSection>
            )}
          </FieldSection>

          {/* What is rarely filled in comes last. */}
          <FieldSection title={t("More details")}>
            <Field>
              <FieldLabel htmlFor="description">{t("Description")}</FieldLabel>
              <Textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t("Enter item description")}
                maxLength={2000}
                rows={2}
              />
            </Field>

            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Status")}</FieldLabel>
                <Select value={status} onValueChange={(v: InventoryItemStatus) => setStatus(v)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">{t("Active")}</SelectItem>
                    <SelectItem value="inactive">{t("Inactive")}</SelectItem>
                    <SelectItem value="discontinued">{t("Discontinued")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel htmlFor="weight">{t("Weight (kg)")}</FieldLabel>
                <Input
                  id="weight"
                  type="number"
                  min="0"
                  max="100000"
                  step="0.001"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  placeholder="0.000"
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="notes">{t("Notes")}</FieldLabel>
              <Textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("Enter any additional notes")}
                maxLength={2000}
                rows={2}
              />
            </Field>
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void handleSubmit()}
              loading={isSubmitting}
              disabled={isLoadingDetails}
            >
              {item ? <FloppyDiskIcon /> : <PlusIcon />}
              {item ? t("Update Item") : t("Add Item")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default InventoryItemDialog;
