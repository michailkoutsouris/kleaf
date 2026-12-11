import { useState, useMemo, useRef, useId } from "react";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import BarcodeScanButton from "@/components/inventory/BarcodeScanButton";
import CategoryDialog from "@/components/inventory/CategoryDialog";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { Input, NumberInput } from "@/components/ui/input";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow, FieldSection, FieldToggle, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { NOTES_MAX } from "@/shared/field-limits";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { INVENTORY_ITEM_STATUS } from "@/components/inventory/inventory-ui";
import { Switch } from "@/components/ui/switch";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/state";
import { saveInventoryItem, type InventoryItem, type InventoryCategory, type InventoryItemStatus, type InventoryItemSupplier } from "@/lib/inventory-storage";
import type { InventorySupplier } from "@/lib/suppliers-storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { MODULES } from "@/lib/modules";
import { PlusIcon, FloppyDiskIcon, XIcon } from "@/components/ui/phosphor-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { EditableCollectionSection } from "@/components/ui/editable-collection-section";
import { SupplierLinkCard } from "@/components/suppliers/SupplierLinkCard";
import { chooseOnly, removeKeepingChoice } from "@/lib/single-choice";
import { sanitizeText } from "@/lib/sanitize";
import {
  inventoryItemSchema,
  validateInput,
} from "@/lib/validation";
import { formatMoney } from "@/lib/formats";
import {
  getInventoryUnitOptions,
  getUnitSelectOptions,
  formatUnitLabel,
  normalizeInventoryUnitValue,
} from "@/lib/unit-options";
import { useLocationPicker } from "@/components/locations/location-picker";
import { supplierQuickAdd } from "@/components/suppliers/supplier-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { Figure } from "@/components/ui/figure";
import { MONEY_MAX } from "@/shared/currency";
import { profitMargin } from "@/shared/margin";
import { errorText, errorToast } from "@/lib/errors";

interface InventoryItemDialogProps {
  open: boolean;
  onClose: () => void;
  item?: InventoryItem;
  categories: InventoryCategory[];
  availableSuppliers?: InventorySupplier[];
  /** Receives the created/updated item so callers (sidecar quick-add) can flow
   *  it back into a host form. */
  onSaved?: (item?: InventoryItem) => void;
}

const InventoryItemDialog = ({
  open,
  onClose,
  item,
  categories,
  availableSuppliers: providedSuppliers,
  onSaved,
}: InventoryItemDialogProps) => {
  const uid = useId();
  const fields = useFieldRegistry();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"sku" | "name" | "costPrice", string>>>({});
  const clearError = (field: keyof typeof errors) => {
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  };
  const { data: activeSuppliers } = useRpcQuery<InventorySupplier[]>(
    api.inventory.listInventorySuppliers,
    { status: "active" },
    { enabled: open && !providedSuppliers },
  );
  // Suppliers created via the sidecar quick-add, shown before the list refreshes.
  const [extraSuppliers, setExtraSuppliers] = useState<InventorySupplier[]>([]);
  const availableSuppliers = useMemo(() => {
    const listed = providedSuppliers ?? activeSuppliers ?? [];
    return [...listed, ...extraSuppliers.filter((extra) => !listed.some((supplier) => supplier.id === extra.id))];
  }, [providedSuppliers, activeSuppliers, extraSuppliers]);
  // The item's supplier links come with its full record.
  const detailsQuery = useRpcQuery<InventoryItem | null>(
    api.inventory.getInventoryItem,
    { id: item?.id ?? "" },
    { enabled: open && Boolean(item?.id) },
  );
  const details = item?.id ? detailsQuery.data : undefined;
  const isLoadingDetails = Boolean(item?.id) && details === undefined && !detailsQuery.isError;
  // Without the full record the supplier links are unknown: saving then would drop them, so the save waits for a retry.
  const detailsFailed = Boolean(item?.id) && details === undefined && detailsQuery.isError;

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
  const locationPicker = useLocationPicker({ value: locationId, onChange: setLocationId });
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


  // Reset form when dialog opens/closes or item changes
  useFormFill(open, [item], () => {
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
    }
  });

  // The full record's supplier links replace the list row's once they arrive.
  useFormFill(open, [details], () => {
    if (details?.suppliers) setSuppliers(details.suppliers);
  });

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

  const handleSubmit = async () => {
    // What the form can tell is wrong is said under the field, and the first
    // such field takes focus; anything the schema refuses below is a toast.
    const refused: typeof errors = {
      sku: sku.trim() ? undefined : t("SKU is required"),
      name: name.trim() ? undefined : t("Item name is required"),
      // The form used to refuse an empty cost; it is not read as zero now either.
      costPrice: costPrice.trim() ? undefined : t("Cost price is required"),
    };
    setErrors(refused);
    const firstRefused = (["sku", "name", "costPrice"] as const).find((field) => refused[field]);
    if (firstRefused) {
      fields.focus(firstRefused);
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
          categoryId || undefined,
        unit: sanitizeText(unit, 20),
        status,
        location: sanitizeText(location, 255) || undefined,
        weightKg: weightKg ? parseFloat(weightKg) : undefined,
        notes: sanitizeText(notes, NOTES_MAX) || undefined,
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
      };

      const savedItem = await saveInventoryItem(itemData);

      toast({
        title: t("Changes saved"),
        description: item
          ? t("Item updated successfully")
          : t("Item added successfully"),
          actions: [toastLinks.inventory()],
      });

      onSaved?.(savedItem);
      onClose();
    } catch (error) {
      errorToast(t("Couldn't save changes"), error, item ? "Failed to update item" : "Failed to add item");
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

  const handleSupplierCreated = (created: InventorySupplier) => {
    setExtraSuppliers((prev) =>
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
    supplierQuickAdd(handleSupplierCreated),
    {
      id: "category",
      label: t("New category"),
      icon: MODULES.inventory.icon,
      render: ({ close }) => (
        <CategoryDialog
          open
          sortOrder={allCategories.length}
          onClose={close}
          onSaved={handleCategoryCreated}
        />
      ),
    },
    locationPicker.quickAdd,
  ];

  const margin = profitMargin(parseFloat(sellingPrice), parseFloat(costPrice));

  return (
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={item ? t("Edit Inventory Item") : t("Add Inventory Item")}
    >
      <div>
        <FieldSection title={t("Basic Info")}>
          <FieldRow>
            <Field name="sku">
              <FieldLabel htmlFor={`${uid}-sku`} required>
                {t("SKU")}
              </FieldLabel>
              <Input
                id={`${uid}-sku`}
                value={sku}
                onChange={(e) => {
                  setSku(e.target.value.toUpperCase());
                  clearError("sku");
                }}
                placeholder={t("e.g., ITEM-001")}
                maxLength={100}
                aria-required="true"
                aria-invalid={errors.sku ? true : undefined}
                aria-describedby={errors.sku ? `${uid}-sku-error` : undefined}
              />
              {errors.sku && <FieldError id={`${uid}-sku-error`}>{errors.sku}</FieldError>}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-barcode`}>{t("Barcode")}</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id={`${uid}-barcode`}
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder={t("Enter barcode")}
                  maxLength={100}
                  className="flex-1"
                />
                <BarcodeScanButton onScan={setBarcode} />
              </div>
            </Field>
          </FieldRow>

          <Field name="name">
            <FieldLabel htmlFor={`${uid}-name`} required>
              {t("Item Name")}
            </FieldLabel>
            <Input
              id={`${uid}-name`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                clearError("name");
              }}
              placeholder={t("Enter item name")}
              maxLength={255}
              aria-required="true"
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${uid}-name-error` : undefined}
            />
            {errors.name && <FieldError id={`${uid}-name-error`}>{errors.name}</FieldError>}
          </Field>

          <FieldRow>
            <Field>
              <FieldLabel>{t("Category")}</FieldLabel>
              <Select none={t("No category")} value={categoryId} onValueChange={setCategoryId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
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
          </FieldRow>

          <EntityPicker {...locationPicker.picker} id={`${uid}-inventory-item-location`} label={t("Location")} required />
        </FieldSection>

        <FieldSection title={t("Pricing")}>
          <FieldRow>
            <Field name="costPrice">
              <FieldLabel htmlFor={`${uid}-costPrice`} required>
                {t("Cost Price")}
              </FieldLabel>
              <MoneyInput
                id={`${uid}-costPrice`}
                currencyCode={organizationCurrency}
                min="0"
                value={costPrice}
                onChange={(e) => {
                  setCostPrice(e.target.value);
                  clearError("costPrice");
                }}
                aria-required="true"
                aria-invalid={errors.costPrice ? true : undefined}
                aria-describedby={errors.costPrice ? `${uid}-costPrice-error` : undefined}
              />
              {errors.costPrice && <FieldError id={`${uid}-costPrice-error`}>{errors.costPrice}</FieldError>}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-sellingPrice`}>{t("Selling Price")}</FieldLabel>
              <MoneyInput
                id={`${uid}-sellingPrice`}
                currencyCode={organizationCurrency}
                min="0"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                aria-describedby={margin !== null ? `${uid}-sellingPrice-margin` : undefined}
              />
              {margin !== null ? (
                <FieldHint id={`${uid}-sellingPrice-margin`}>
                  {t("Profit Margin")}: <Figure>{margin.toFixed(1)}%</Figure>
                  {" · "}
                  {t("Profit per unit")}:{" "}
                  <Figure>
                    {formatMoney(parseFloat(sellingPrice) - parseFloat(costPrice), organizationCurrency)}
                  </Figure>
                </FieldHint>
              ) : null}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-wholesalePrice`}>{t("Wholesale Price")}</FieldLabel>
              <MoneyInput
                id={`${uid}-wholesalePrice`}
                currencyCode={organizationCurrency}
                min="0"
                value={wholesalePrice}
                onChange={(e) => setWholesalePrice(e.target.value)}
              />
            </Field>

            {/* The item's default tax group: its purchase and repair-order lines start from it. */}
            <Field>
              <FieldLabel htmlFor={`${uid}-taxGroupId`}>{t("Tax group")}</FieldLabel>
              <TaxGroupSelect
                id={`${uid}-taxGroupId`}
                value={taxGroupId}
                onChange={setTaxGroupId}
                inheritLabel={`${t("Automatic")}: ${groupLabel(taxSettings.defaultTaxGroup ?? null)}`}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Stock Settings")}>
          {item ? (
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">
                {t("Current Stock")}:{" "}
                <Figure className="font-medium text-foreground">
                  {item.currentStock} {formatUnitLabel(item.unit)}
                </Figure>
                {(item.reservedStock ?? 0) > 0 ? (
                  <>
                    {" "}
                    ({t("{{count}} reserved", { count: item.reservedStock })})
                  </>
                ) : null}
              </p>
              <FieldHint>{t("Use stock adjustment to modify current stock levels")}</FieldHint>
            </div>
          ) : null}

          <FieldRow>
            {!item ? (
              <Field>
                <FieldLabel htmlFor={`${uid}-currentStock`}>{t("Initial Stock")}</FieldLabel>
                <NumberInput
                  id={`${uid}-currentStock`}
                  min="0"
                  max={MONEY_MAX}
                  step="0.01"
                  value={currentStock}
                  onChange={(e) => setCurrentStock(e.target.value)}
                />
              </Field>
            ) : null}

            <Field>
              <FieldLabel htmlFor={`${uid}-minimumStock`}>{t("Minimum Stock")}</FieldLabel>
              <NumberInput
                id={`${uid}-minimumStock`}
                min="0"
                max={MONEY_MAX}
                step="0.01"
                value={minimumStock}
                onChange={(e) => setMinimumStock(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-reorderPoint`}>{t("Reorder Point")}</FieldLabel>
              <NumberInput
                id={`${uid}-reorderPoint`}
                min="0"
                max={MONEY_MAX}
                step="0.01"
                value={reorderPoint}
                onChange={(e) => setReorderPoint(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-reorderQuantity`}>{t("Reorder Quantity")}</FieldLabel>
              <NumberInput
                id={`${uid}-reorderQuantity`}
                min="1"
                max={MONEY_MAX}
                step="1"
                value={reorderQuantity}
                onChange={(e) => setReorderQuantity(e.target.value)}
              />
            </Field>
          </FieldRow>

          <FieldToggle
            htmlFor={`${uid}-trackStock`}
            label={t("Track Stock")}
            description={t("Enable stock tracking for this item")}
          >
            <Switch id={`${uid}-trackStock`} checked={trackStock} onCheckedChange={setTrackStock} />
          </FieldToggle>

          <FieldToggle
            htmlFor={`${uid}-allowNegative`}
            label={t("Allow Negative Stock")}
            description={t("Allow stock to go below zero")}
          >
            <Switch id={`${uid}-allowNegative`} checked={allowNegativeStock} onCheckedChange={setAllowNegativeStock} />
          </FieldToggle>

          {/* Unit tracking (strict): mode changes only while stock is 0 */}
          <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-trackingMode`}>{t("Unit tracking")}</FieldLabel>
              <Select
                none={t("None")}
                value={trackingMode}
                onValueChange={(v) => setTrackingMode(v as "" | "serial" | "lot")}
                disabled={Boolean(item && item.currentStock !== 0 && (item.trackingMode || trackingMode))}
              >
                <SelectTrigger id={`${uid}-trackingMode`} aria-describedby={`${uid}-trackingMode-hint`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="serial">{t("Serial numbers")}</SelectItem>
                  <SelectItem value="lot">{t("Lots / batches (expiry)")}</SelectItem>
                </SelectContent>
              </Select>
              <FieldHint id={`${uid}-trackingMode-hint`}>
                {t("Changeable only while stock is 0. Movements then require serial/lot detail.")}
              </FieldHint>
            </Field>
            {trackingMode === "serial" ? (
              <Field>
                <FieldLabel htmlFor={`${uid}-warrantyMonths`}>{t("Warranty (months)")}</FieldLabel>
                <NumberInput
                  id={`${uid}-warrantyMonths`}
                  min={0}
                  max={240}
                  value={warrantyMonths}
                  onChange={(e) => setWarrantyMonths(e.target.value)}
                  placeholder={t("No warranty")}
                />
              </Field>
            ) : null}
          </FieldRow>
        </FieldSection>

        <FieldSection
          title={`${t("Suppliers")} (${suppliers.length})`}
          description={t("Link suppliers to this inventory item")}
        >
          {isLoadingDetails ? (
            <LinesSkeleton controls count={2} />
          ) : detailsFailed ? (
            <ErrorState message={errorText(detailsQuery.error)} onRetry={() => void detailsQuery.refetch()} />
          ) : (
            <EditableCollectionSection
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
            >
              {suppliers.map((supplier, index) => (
                <SupplierLinkCard
                  key={index}
                  index={index}
                  link={{ ...supplier, preferred: supplier.isPreferred }}
                  suppliers={availableSuppliers}
                  onChange={({ preferred, ...patch }) =>
                    setSuppliers(
                      preferred
                        ? chooseOnly(suppliers, index, "isPreferred")
                        : suppliers.map((row, i) => (i === index ? { ...row, ...patch, ...(preferred === false && { isPreferred: false }) } : row)),
                    )
                  }
                  onRemove={() => setSuppliers(removeKeepingChoice(suppliers, index, "isPreferred"))}
                />
              ))}
            </EditableCollectionSection>
          )}
        </FieldSection>

        {/* What is rarely filled in comes last. */}
        <FieldSection title={t("More details")}>
          <Field>
            <FieldLabel htmlFor={`${uid}-description`}>{t("Description")}</FieldLabel>
            <Textarea
              id={`${uid}-description`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("Enter item description")}
              maxLength={2000}
              rows={2}
            />
          </Field>

          <FieldRow>
            <Field>
              <FieldLabel>{t("Status")}</FieldLabel>
              <Select value={status} onValueChange={(v: InventoryItemStatus) => setStatus(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={INVENTORY_ITEM_STATUS.options()} />
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-weight`}>{t("Weight (kg)")}</FieldLabel>
              <NumberInput
                id={`${uid}-weight`}
                min="0"
                max="100000"
                step="0.001"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                placeholder="0.000"
              />
            </Field>
          </FieldRow>

          <Field>
            <FieldLabel htmlFor={`${uid}-notes`}>{t("Notes")}</FieldLabel>
            <Textarea
              id={`${uid}-notes`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("Enter any additional notes")}
              maxLength={NOTES_MAX}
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
            type="submit"
            onClick={() => void handleSubmit()}
            loading={isSubmitting}
            disabled={isLoadingDetails || detailsFailed}
          >
            {item ? <FloppyDiskIcon /> : <PlusIcon />}
            {item ? t("Update Item") : t("Add item")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default InventoryItemDialog;
