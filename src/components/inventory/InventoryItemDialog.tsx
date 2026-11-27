import { useState, useEffect, useMemo } from "react";
import BarcodeScanButton from "@/components/inventory/BarcodeScanButton";
import CategoryDialog from "@/components/inventory/CategoryDialog";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TabsTrigger } from "@/components/ui/tabs";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import {
  Plus,
  Save,
  Trash2,
  Building2,
  Star,
  Info,
  Tag,
  Warehouse,
  Storefront,
  Factory,
  X,
} from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { TabbedFormContent, TabbedFormShell } from "@/components/ui/tabbed-form-shell";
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
        // Suppliers loaded separately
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!sku.trim()) {
      toast({
        title: t("Couldn't save changes"),
        description: t("SKU is required"),
        variant: "destructive",
      });
      return;
    }

    if (!name.trim()) {
      toast({
        title: t("Couldn't save changes"),
        description: t("Item name is required"),
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);

    try {
      if (isSellable && !sellingPrice) {
        toast({
          title: t("Couldn't save changes"),
          description: t("Selling price is required when the item is sellable"),
          variant: "destructive",
        });
        return;
      }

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
          if (!catalogTemplateId) {
            toast({
              title: t("Couldn't save changes"),
              description: t("Select a catalog template for the sellable item"),
              variant: "destructive",
            });
            return;
          }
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

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        module="inventory"
        contentClassName="max-w-4xl"
        title={item ? t("Edit Inventory Item") : t("Add Inventory Item")}
      >
        <form onSubmit={handleSubmit}>
          <TabbedFormShell
            defaultValue="basic"
            listClassName="grid w-full flex-shrink-0 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5"
            triggers={
              <>
                <TabsTrigger value="basic">
                  <Info />
                  {t("Basic Info")}
                </TabsTrigger>
                <TabsTrigger value="pricing">
                  <Tag />
                  {t("Pricing")}
                </TabsTrigger>
                <TabsTrigger value="stock">
                  <Warehouse />
                  {t("Stock Settings")}
                </TabsTrigger>
                <TabsTrigger value="sales">
                  <Storefront />
                  {t("Sales")}
                </TabsTrigger>
                <TabsTrigger value="suppliers">
                  <Factory />
                  {t("Suppliers")} ({suppliers.length})
                </TabsTrigger>
              </>
            }
          >
            {/* Basic Info Tab */}
            <TabbedFormContent
              value="basic"
              className="space-y-4"
            >
              <div className="grid gap-4 md:grid-cols-2">
                {/* SKU */}
                <Field>
                  <FieldLabel htmlFor="sku">
                    {t("SKU")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Input
                    id="sku"
                    value={sku}
                    onChange={(e) => setSku(e.target.value.toUpperCase())}
                    placeholder={t("e.g., ITEM-001")}
                    maxLength={100}
                    required
                  />
                </Field>

                {/* Barcode */}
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

              {/* Name */}
              <Field>
                <FieldLabel htmlFor="name">
                  {t("Item Name")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("Enter item name")}
                  maxLength={255}
                  required
                />
              </Field>

              {/* Description */}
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

              <div className="grid gap-4 md:grid-cols-3">
                {/* Category */}
                <Field>
                  <FieldLabel>{t("Category")}</FieldLabel>
                  <Select
                    value={categoryId}
                    onValueChange={setCategoryId}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t("Select category")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("No category")}</SelectItem>
                      {allCategories.map((cat) => (
                        <SelectItem
                          key={cat.id}
                          value={cat.id.toString()}
                        >
                          {cat.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                {/* Unit */}
                <Field>
                  <FieldLabel>{t("Unit")}</FieldLabel>
                  <Select
                    value={unit}
                    onValueChange={setUnit}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {unitOptions.map((u) => (
                        <SelectItem
                          key={u.value}
                          value={u.value}
                        >
                          {u.labelKey === u.value ? u.labelKey : t(u.labelKey)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                {/* Status */}
                <Field>
                  <FieldLabel>{t("Status")}</FieldLabel>
                  <Select
                    value={status}
                    onValueChange={(v: InventoryItemStatus) => setStatus(v)}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">{t("Active")}</SelectItem>
                      <SelectItem value="inactive">{t("Inactive")}</SelectItem>
                      <SelectItem value="discontinued">
                        {t("Discontinued")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {/* Location */}
                <LocationSelect
                  value={locationId}
                  onChange={setLocationId}
                  id="inventory-item-location"
                  showQuickAdd={false}
                />

                {/* Weight */}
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

              {/* Notes */}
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
            </TabbedFormContent>

            {/* Pricing Tab */}
            <TabbedFormContent
              value="pricing"
              className="space-y-4"
            >
              <div className="grid gap-4 md:grid-cols-3">
                {/* Cost Price */}
                <Field>
                  <FieldLabel htmlFor="costPrice">
                    {t("Cost Price")}{" "}
                    <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <MoneyInput
                    id="costPrice"
                    currencyCode={organizationCurrency}
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    required
                  />
                </Field>

                {/* Selling Price */}
                <Field>
                  <FieldLabel htmlFor="sellingPrice">
                    {t("Selling Price")}
                    {isSellable ? (
                      <> <span className="korvin-dialog-required">*</span></>
                    ) : null}
                  </FieldLabel>
                  <MoneyInput
                    id="sellingPrice"
                    currencyCode={organizationCurrency}
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                  />
                </Field>

                {/* Wholesale Price */}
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

              {costPrice && sellingPrice && (
                <Card className="korvin-dialog-surface">
                  <CardContent className="pt-4">
                    <div className="grid gap-4 md:grid-cols-2 text-sm">
                      <div>
                        <span className="text-muted-foreground">
                          {t("Profit Margin")}:
                        </span>
                        <span className="ml-2 font-medium">
                          {(
                            ((parseFloat(sellingPrice) -
                              parseFloat(costPrice)) /
                              parseFloat(costPrice)) *
                            100
                          ).toFixed(1)}
                          %
                        </span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">
                          {t("Profit per unit")}:
                        </span>
                        <span className="ml-2 font-medium">
                          {formatMoney(
                            parseFloat(sellingPrice) - parseFloat(costPrice),
                            organizationCurrency,
                          )}
                        </span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </TabbedFormContent>

            {/* Stock Settings Tab */}
            <TabbedFormContent
              value="stock"
              className="space-y-4"
            >
              {!item && (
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
                  <p className="text-xs text-muted-foreground">
                    {t(
                      "Set the initial stock quantity when creating a new item"
                    )}
                  </p>
                </Field>
              )}

              {item && (
                <Card className="korvin-dialog-surface">
                  <CardContent className="pt-4">
                    <div className="text-sm">
                      <span className="text-muted-foreground">
                        {t("Current Stock")}:
                      </span>
                      <span className="ml-2 font-semibold text-lg">
                        {item.currentStock} {formatUnitLabel(item.unit)}
                      </span>
                      {item.reservedStock && item.reservedStock > 0 && (
                        <span className="ml-2 text-muted-foreground">
                          ({item.reservedStock} {t("reserved")})
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {t("Use stock adjustment to modify current stock levels")}
                    </p>
                  </CardContent>
                </Card>
              )}

              <div className="grid gap-4 md:grid-cols-3">
                {/* Minimum Stock */}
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

                {/* Reorder Point */}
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

                {/* Reorder Quantity */}
                <Field>
                  <FieldLabel htmlFor="reorderQuantity">
                    {t("Reorder Quantity")}
                  </FieldLabel>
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

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <FieldLabel htmlFor="trackStock">{t("Track Stock")}</FieldLabel>
                    <p className="text-xs text-muted-foreground">
                      {t("Enable stock tracking for this item")}
                    </p>
                  </div>
                  <Switch
                    id="trackStock"
                    checked={trackStock}
                    onCheckedChange={setTrackStock}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <FieldLabel htmlFor="allowNegative">
                      {t("Allow Negative Stock")}
                    </FieldLabel>
                    <p className="text-xs text-muted-foreground">
                      {t("Allow stock to go below zero")}
                    </p>
                  </div>
                  <Switch
                    id="allowNegative"
                    checked={allowNegativeStock}
                    onCheckedChange={setAllowNegativeStock}
                  />
                </div>

                {/* Unit tracking (strict): mode changes only while stock is 0 */}
                <div className="grid gap-4 md:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="trackingMode">{t("Unit tracking")}</FieldLabel>
                    <Select
                      value={trackingMode || "__none__"}
                      onValueChange={(v) => setTrackingMode(v === "__none__" ? "" : (v as "serial" | "lot"))}
                      disabled={Boolean(item && item.currentStock !== 0 && (item.trackingMode || trackingMode))}
                    >
                      <SelectTrigger id="trackingMode">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">{t("None")}</SelectItem>
                        <SelectItem value="serial">{t("Serial numbers")}</SelectItem>
                        <SelectItem value="lot">{t("Lots / batches (expiry)")}</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("Changeable only while stock is 0. Movements then require serial/lot detail.")}
                    </p>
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
              </div>
            </TabbedFormContent>

            <TabbedFormContent
              value="sales"
              className="space-y-4"
            >
              <Card className="korvin-dialog-surface">
                <CardContent className="pt-4 space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <FieldLabel
                        htmlFor="isSellable"
                      >
                        {t("Sell this inventory item")}
                      </FieldLabel>
                      <p className="text-xs text-muted-foreground">
                        {t("Creates or updates a linked catalog item used in sales.")}
                      </p>
                    </div>
                    <Switch
                      id="isSellable"
                      checked={isSellable}
                      onCheckedChange={setIsSellable}
                    />
                  </div>

                  {item?.linkedCatalogItemId ? (
                    <div className="rounded-lg border bg-background/70 p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={item.isSellable ? "default" : "secondary"}>
                          {item.isSellable ? t("Sellable") : t("Linked catalog item")}
                        </Badge>
                        <span className="font-medium">
                          {item.linkedCatalogItemName || item.name}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {item.linkedCatalogItemId}
                      </p>
                    </div>
                  ) : null}

                  {isSellable ? (
                    <div className="space-y-4">
                      <div className="grid gap-4 md:grid-cols-2">
                        <Field>
                          <FieldLabel>
                            {t("Catalog identity source")}
                          </FieldLabel>
                          <Select
                            value={salesTemplateMode}
                            onValueChange={(value: "template" | "manual") =>
                              setSalesTemplateMode(value)
                            }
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
                        <Field>
                          <FieldLabel
                            htmlFor="linkedSellingPrice"
                          >
                            {t("Linked selling price")}
                          </FieldLabel>
                          <p className="text-sm text-muted-foreground">
                            {sellingPrice
                              ? formatMoney(Number(sellingPrice), organizationCurrency)
                              : t("Set a selling price in the Pricing tab")}
                          </p>
                        </Field>
                      </div>

                      <div className="flex items-center justify-between gap-4 rounded-lg border bg-background/70 p-4">
                        <div>
                          <FieldLabel>
                            {t("Made in house")}
                          </FieldLabel>
                          <p className="text-xs text-muted-foreground">
                            {t("Use this when the linked catalog item is produced internally.")}
                          </p>
                        </div>
                        <Switch
                          checked={isMadeInHouse}
                          onCheckedChange={setIsMadeInHouse}
                        />
                      </div>

                      {salesTemplateMode === "template" ? (
                        <Field>
                          <FieldLabel>
                            {t("Catalog template")} <span className="korvin-dialog-required">*</span>
                          </FieldLabel>
                          <Select
                            value={catalogTemplateId}
                            onValueChange={setCatalogTemplateId}
                          >
                            <SelectTrigger>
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
                        </Field>
                      ) : (
                        <CatalogManualTemplateFields
                          state={manualTemplateState}
                          onChange={handleManualTemplateChange}
                          itemTypeOptions={["product"]}
                        />
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("Keep this off if the item should stay inventory-only and not appear in sales.")}
                    </p>
                  )}
                </CardContent>
              </Card>
            </TabbedFormContent>

            {/* Suppliers Tab */}
            <TabbedFormContent
              value="suppliers"
              className="space-y-4"
            >
              {isLoadingDetails ? (
                <div className="text-center py-4 text-muted-foreground">
                  {t("Loading suppliers...")}
                </div>
              ) : (
                <EditableCollectionSection
                  description={t("Link suppliers to this inventory item")}
                  action={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleAddSupplier}
                      disabled={availableSuppliers.length === 0}
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      {t("Add Supplier")}
                    </Button>
                  }
                  isEmpty={suppliers.length === 0 && availableSuppliers.length > 0}
                  emptyState={
                    <div className="korvin-dialog-empty py-8 text-center">
                      <Building2 className="h-12 w-12 mx-auto mb-2 opacity-50" />
                      <p>{t("No suppliers linked yet")}</p>
                      <p className="text-sm">
                        {t(
                          "Click 'Add Supplier' to link suppliers to this item"
                        )}
                      </p>
                    </div>
                  }
                  bodyClassName="space-y-4"
                >
                  {availableSuppliers.length === 0 && (
                    <Card className="korvin-dialog-surface">
                      <CardContent className="pt-4 text-center">
                        <Building2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
                        <p className="text-sm text-muted-foreground">
                          {t("No suppliers available. Add suppliers first.")}
                        </p>
                      </CardContent>
                    </Card>
                  )}

                  {suppliers.length > 0 && (
                    <>
                      {suppliers.map((supplier, index) => (
                        <Card key={index}>
                          <CardHeader className="pb-2">
                            <div className="flex items-center justify-between">
                              <CardTitle className="text-sm font-medium font-heading">
                                {t("Supplier")} #{index + 1}
                                {supplier.isPreferred && (
                                  <Badge
                                    icon={Star}
                                    variant="default"
                                    className="ml-2"
                                  >
                                    {t("Preferred")}
                                  </Badge>
                                )}
                              </CardTitle>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleRemoveSupplier(index)}
                                className="korvin-dialog-danger-action"
                                aria-label={t("Remove supplier")}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </CardHeader>
                          <CardContent className="space-y-3">
                            <div className="grid gap-3 md:grid-cols-2">
                              <Field>
                                <FieldLabel>
                                  {t("Supplier")}
                                </FieldLabel>
                                <Select
                                  value={supplier.supplierId || ""}
                                  onValueChange={(v) =>
                                    handleSupplierChange(
                                      index,
                                      "supplierId",
                                      v
                                    )
                                  }
                                >
                                  <SelectTrigger className="h-8">
                                    <SelectValue
                                      placeholder={t("Select supplier")}
                                    />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {availableSuppliers.map((s) => (
                                      <SelectItem
                                        key={s.id}
                                        value={s.id}
                                      >
                                        {s.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </Field>
                              <Field>
                                <FieldLabel>
                                  {t("Supplier SKU")}
                                </FieldLabel>
                                <Input
                                  value={supplier.supplierSku || ""}
                                  onChange={(e) =>
                                    handleSupplierChange(
                                      index,
                                      "supplierSku",
                                      e.target.value
                                    )
                                  }
                                  placeholder={t("Supplier's product code")}
                                  maxLength={100}
                                  className="h-8"
                                />
                              </Field>
                            </div>

                            <div className="grid gap-3 md:grid-cols-3">
                              <Field>
                                <FieldLabel>
                                  {t("Cost Price")}
                                </FieldLabel>
                                <MoneyInput
                                  currencyCode={organizationCurrency}
                                  min="0"
                                  max="99999999.99"
                                  step="0.01"
                                  value={supplier.costPrice || ""}
                                  onChange={(e) =>
                                    handleSupplierChange(
                                      index,
                                      "costPrice",
                                      e.target.value
                                        ? parseFloat(e.target.value)
                                        : undefined
                                    )
                                  }
                                  placeholder="0.00"
                                  className="h-8"
                                />
                              </Field>
                              <Field>
                                <FieldLabel>
                                  {t("Lead Time (days)")}
                                </FieldLabel>
                                <Input
                                  type="number"
                                  min="0"
                                  max="3650"
                                  value={supplier.leadTimeDays || ""}
                                  onChange={(e) =>
                                    handleSupplierChange(
                                      index,
                                      "leadTimeDays",
                                      e.target.value
                                        ? parseInt(e.target.value)
                                        : undefined
                                    )
                                  }
                                  placeholder="0"
                                  className="h-8"
                                />
                              </Field>
                              <Field>
                                <FieldLabel>
                                  {t("Min Order Qty")}
                                </FieldLabel>
                                <Input
                                  type="number"
                                  min="1"
                                  max="999999"
                                  value={supplier.minimumOrderQty || ""}
                                  onChange={(e) =>
                                    handleSupplierChange(
                                      index,
                                      "minimumOrderQty",
                                      e.target.value
                                        ? parseInt(e.target.value)
                                        : undefined
                                    )
                                  }
                                  placeholder="1"
                                  className="h-8"
                                />
                              </Field>
                            </div>

                            <div className="flex items-center space-x-2 pt-1">
                              <Switch
                                id={`preferred-${index}`}
                                checked={supplier.isPreferred || false}
                                onCheckedChange={(checked) =>
                                  handleSupplierChange(
                                    index,
                                    "isPreferred",
                                    checked
                                  )
                                }
                              />
                              <FieldLabel
                                htmlFor={`preferred-${index}`}
                                className="cursor-pointer"
                              >
                                {t("Preferred Supplier")}
                              </FieldLabel>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </>
                  )}
                </EditableCollectionSection>
              )}
            </TabbedFormContent>
          </TabbedFormShell>

          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
            >
              <X />
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || isLoadingDetails}
            >
              {item ? <Save /> : <Plus />}
              {isSubmitting
                ? t("Saving...")
                : item
                ? t("Update Item")
                : t("Add Item")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default InventoryItemDialog;
