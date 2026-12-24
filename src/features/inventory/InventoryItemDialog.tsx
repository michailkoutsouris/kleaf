import { useState, useId, useRef } from "react";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import BarcodeScanButton from "./BarcodeScanButton";
import { makeBarcode } from "./barcode";
import { Button } from "@/components/ui/button";
import { MagicWandIcon } from "@/components/ui/phosphor-icons";
import { useCategoryPicker } from "./category-picker";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { LabelValue } from "@/components/ui/label-value";
import { Input, NumberInput } from "@/components/ui/input";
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
import { TRACKING_MODE } from "./inventory-ui";
import { ACTIVE_STATUS } from "@/lib/vocabulary";
import { Switch } from "@/components/ui/switch";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/state";
import { saveInventoryItem, type InventoryItem } from "./inventory-storage";
import type { InventorySupplier } from "@/features/suppliers/suppliers-storage";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { labelValue, t } from "@/lib/i18n";
import { DEFAULT_UNIT } from "@/shared/units";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { SupplierLinksEditor, linksToSave, supplierLinkRows, useSupplierLinkChoices, type SupplierLinkRow } from "@/features/suppliers/SupplierLinkCard";
import { maxLengths } from "@/lib/validation";
import { inventoryItemSchema } from "./form-schemas";
import { formatMoney } from "@/lib/formats";
import {
  formatQuantity,
  getInventoryUnitOptions,
  getUnitSelectOptions,
  normalizeInventoryUnitValue,
} from "@/lib/unit-options";
import { useLocationPicker } from "@/features/locations/location-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { Figure } from "@/components/ui/figure";
import { profitMargin } from "@/shared/margin";
import { MarginFigure } from "@/components/ui/margin-figure";
import { errorText } from "@/lib/errors";
import { useSave } from "@/hooks/use-save";
import { WARRANTY_MONTHS_MAX } from "@/shared/field-limits";
import { DEFAULT_ACTIVE_STATUS, type TrackingMode, type ActiveStatus } from "@/shared/vocabularies";
import { QUANTITY_INPUT } from "@/shared/rounding";
import { Count } from "@/components/ui/count";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";
import { FIELD_LABELS } from "@/shared/field-labels";

const MAX = maxLengths(inventoryItemSchema);

interface InventoryItemDialogProps {
  open: boolean;
  onClose: () => void;
  item?: InventoryItem;
  availableSuppliers?: InventorySupplier[];
  /** Receives the created/updated item so callers (sidecar quick-add) can flow
   *  it back into a host form. */
  onSaved?: (item?: InventoryItem) => void;
}

const InventoryItemDialog = ({
  open,
  onClose,
  item,
  availableSuppliers: providedSuppliers,
  onSaved,
}: InventoryItemDialogProps) => {
  const uid = useId();
  const form = useFormErrors<"sku" | "name" | "costPrice">();
  const { fields, errors } = form;
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const { saving: isSubmitting, save, conflictDialog } = useSave();
  const [suppliers, setSuppliers] = useState<SupplierLinkRow[]>([]);
  const supplierChoices = useSupplierLinkChoices(open, setSuppliers, providedSuppliers);
  // The item's supplier links come with its full record.
  const detailsQuery = useRpcQuery(
    api.inventory.getInventoryItem,
    { id: item?.id ?? "" },
    { enabled: open && Boolean(item?.id) },
  );
  const details = item?.id ? detailsQuery.data : undefined;
  const isLoadingDetails = Boolean(item?.id) && details === undefined && !detailsQuery.isError;
  // Without the full record the supplier links are unknown: saving then would drop them, so the save waits for a retry.
  const detailsFailed = Boolean(item?.id) && details === undefined && detailsQuery.isError;

  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const barcodeInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const categoryPicker = useCategoryPicker({ value: categoryId, onChange: setCategoryId, enabled: open });
  const [unit, setUnit] = useState(DEFAULT_UNIT);
  const unitOptions = getUnitSelectOptions(getInventoryUnitOptions(), unit);
  const [status, setStatus] = useState<ActiveStatus>(DEFAULT_ACTIVE_STATUS);
  const [locationId, setLocationId] = useState("");
  const locationPicker = useLocationPicker({ value: locationId, onChange: setLocationId });
  const [weightKg, setWeightKg] = useState<string>("");
  const [notes, setNotes] = useState("");

  const [costPrice, setCostPrice] = useState<string>("0");
  const [sellingPrice, setSellingPrice] = useState<string>("");
  const [wholesalePrice, setWholesalePrice] = useState<string>("");

  const [currentStock, setCurrentStock] = useState<string>("0");
  const [minimumStock, setMinimumStock] = useState<string>("0");
  const [reorderQuantity, setReorderQuantity] = useState<string>("1");
  const [trackStock, setTrackStock] = useState(true);
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [trackingMode, setTrackingMode] = useState<"" | TrackingMode>("");
  const [warrantyMonths, setWarrantyMonths] = useState("");
  const [taxGroupId, setTaxGroupId] = useState("");
  const { settings: taxSettings, pricesIncludeTax, costsIncludeTax, groupLabel, lineTaxes } = useTaxSettings();

  useFormFill(open, [item], () => {
    form.reset();
    if (item) {
      setSku(item.sku);
      setBarcode(item.barcode || "");
      setName(item.name);
      setDescription(item.description || "");
      setCategoryId(item.categoryId ?? "");
      setUnit(normalizeInventoryUnitValue(item.unit));
      setStatus(item.status);
      setLocationId(item.locationId ?? "");
      setWeightKg(item.weightKg?.toString() || "");
      setNotes(item.notes || "");
      setCostPrice(item.costPrice.toString());
      setSellingPrice(item.sellingPrice?.toString() || "");
      setWholesalePrice(item.wholesalePrice?.toString() || "");
      setMinimumStock(item.minimumStock.toString());
      setReorderQuantity(item.reorderQuantity.toString());
      setTrackStock(item.trackStock);
      setAllowNegativeStock(item.allowNegativeStock);
      setTrackingMode(item.trackingMode === "serial" || item.trackingMode === "lot" ? item.trackingMode : "");
      setWarrantyMonths(item.warrantyMonths == null ? "" : String(item.warrantyMonths));
      setTaxGroupId(item.taxGroupId ?? "");
      // This item's supplier links load separately; the last item's must not linger.
      setSuppliers([]);
    } else {
      setSku("");
      setBarcode("");
      setName("");
      setDescription("");
      setCategoryId("");
      setUnit(DEFAULT_UNIT);
      setStatus(DEFAULT_ACTIVE_STATUS);
      setLocationId("");
      setWeightKg("");
      setNotes("");
      setCostPrice("0");
      setSellingPrice("");
      setWholesalePrice("");
      setCurrentStock("0");
      setMinimumStock("0");
      setReorderQuantity("1");
      setTrackStock(true);
      setAllowNegativeStock(false);
      setTrackingMode("");
      setWarrantyMonths("");
      setTaxGroupId("");
      setSuppliers([]);
    }
  });

  // The full record's supplier links, once they arrive. An item may name a preferred
  // supplier without a link (an agent's, or the sample business's): it shows as one, so a save keeps it.
  useFormFill(open, [details], () => {
    if (!details) return;
    const { primarySupplierId, suppliers: links = [] } = details;
    const unlinked = primarySupplierId && !links.some((link) => link.supplierId === primarySupplierId);
    setSuppliers(supplierLinkRows(
      unlinked ? [{ supplierId: primarySupplierId, isPrimary: true }, ...links.map((link) => ({ ...link, isPrimary: false }))] : links,
    ));
  });

  const handleSubmit = async () => {
    const suppliersToSave = linksToSave(suppliers);
    const derivedPrimarySupplierId = suppliersToSave.find((link) => link.isPrimary)?.supplierId;
    const data = form.check(inventoryItemSchema, {
        sku: sku.toUpperCase().trim(),
        barcode: barcode.trim() || undefined,
        name: name.trim(),
        description: description.trim() || undefined,
        categoryId:
          categoryId || undefined,
        unit: unit.trim(),
        status,
        weightKg: weightKg ? parseFloat(weightKg) : undefined,
        notes: notes.trim() || undefined,
        // An empty cost is refused, never read as zero.
        costPrice,
        sellingPrice: sellingPrice ? parseFloat(sellingPrice) : undefined,
        wholesalePrice: wholesalePrice ? parseFloat(wholesalePrice) : undefined,
        // Only a new item starts with a stock: afterwards it moves by itself, also while this dialog is open.
        currentStock: item ? undefined : parseFloat(currentStock) || 0,
        minimumStock: parseFloat(minimumStock) || 0,
        // 0 orders just the shortfall; only an emptied field takes the default.
        reorderQuantity: reorderQuantity.trim() === "" ? 1 : parseFloat(reorderQuantity),
        trackStock,
        allowNegativeStock,
        primarySupplierId: derivedPrimarySupplierId,
        suppliers: suppliersToSave,
      });
    if (!data) return;

    const itemData = {
        id: item?.id,
        version: item?.version,
        sku: data.sku,
        barcode: data.barcode,
        name: data.name,
        description: data.description,
        categoryId: data.categoryId,
        unit: data.unit,
        status: data.status,
        locationId: locationId || undefined,
        weightKg: data.weightKg,
        notes: data.notes,
        costPrice: data.costPrice,
        sellingPrice: data.sellingPrice,
        wholesalePrice: data.wholesalePrice,
        currentStock: data.currentStock,
        minimumStock: data.minimumStock,
        reorderQuantity: data.reorderQuantity,
        trackStock: data.trackStock,
        allowNegativeStock: data.allowNegativeStock,
        trackingMode: trackingMode || null,
        warrantyMonths: warrantyMonths.trim() === "" ? null : Number(warrantyMonths),
        taxGroupId: taxGroupId || null,
        primarySupplierId: data.primarySupplierId,
        suppliers: data.suppliers?.map((supplierLink) => ({
          supplierId: supplierLink.supplierId,
          supplierSku: supplierLink.supplierSku,
          costPrice: supplierLink.costPrice,
          leadTimeDays: supplierLink.leadTimeDays,
          minimumOrderQty: supplierLink.minimumOrderQty,
          isPrimary: supplierLink.isPrimary,
        })),
      };

      await save(
        async (atVersion) => {
          const savedItem = await saveInventoryItem(
            atVersion != null ? { ...itemData, version: atVersion } : itemData,
          );
          recordSavedToast("inventory_item", { isNew: !item, name: savedItem.name });
          return savedItem;
        },
        {
          silent: true,
          onSaved: (savedItem) => {
            onSaved?.(savedItem);
            onClose();
          },
          onReload: onClose,
        },
      );
  };

  const sidecarActions: SidecarAction[] = [
    supplierChoices.quickAdd,
    categoryPicker.quickAdd,
    locationPicker.quickAdd,
  ];

  // Both without tax, as the Profit tab counts them, and to more places than a currency's: a cost of cents would be off by a lot.
  const withoutTax = (typed: string, includesTax: boolean) => lineTaxes(Number(typed) || 0, includesTax, [taxGroupId], 6).net;
  const netPrice = withoutTax(sellingPrice, pricesIncludeTax);
  const netCost = withoutTax(costPrice, costsIncludeTax);
  const margin = profitMargin(netPrice, netCost);

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={dialogWording("inventory_item", !item).title}
    >
      <div>
        <FieldSection title={t("Basic info")}>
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
                  form.clear("sku");
                }}
                placeholder={t("e.g., ITEM-001")}
                maxLength={MAX.sku}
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
                  ref={barcodeInput}
                  id={`${uid}-barcode`}
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  onKeyDown={(e) => {
                    // A scanner ends the code with Enter, which would save the item half filled in.
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  placeholder={t("Enter barcode")}
                  maxLength={MAX.barcode}
                  className="flex-1"
                />
                {/* For goods that came without one; it never replaces a barcode. */}
                {barcode ? null : (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="shrink-0"
                    aria-label={t("Make a barcode")}
                    onClick={() => {
                      setBarcode(makeBarcode());
                      // The button goes away: the cursor stays with what it made.
                      barcodeInput.current?.focus();
                    }}
                  >
                    <MagicWandIcon />
                  </Button>
                )}
                <BarcodeScanButton onScan={setBarcode} />
              </div>
            </Field>
          </FieldRow>

          <Field name="name">
            <FieldLabel htmlFor={`${uid}-name`} required>
              {t("Item name")}
            </FieldLabel>
            <Input
              id={`${uid}-name`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                form.clear("name");
              }}
              placeholder={t("Enter item name")}
              maxLength={MAX.name}
              aria-required="true"
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${uid}-name-error` : undefined}
            />
            {errors.name && <FieldError id={`${uid}-name-error`}>{errors.name}</FieldError>}
          </Field>

          <FieldRow>
            <EntityPicker id={`${uid}-categoryId`} label={t("Category")} {...categoryPicker.picker} clearable noneLabel={t("No category")} />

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
                {t(FIELD_LABELS.unitCost)}
              </FieldLabel>
              <MoneyInput
                id={`${uid}-costPrice`}
                value={costPrice}
                onChange={(e) => {
                  setCostPrice(e.target.value);
                  form.clear("costPrice");
                }}
                aria-required="true"
                aria-invalid={errors.costPrice ? true : undefined}
                aria-describedby={errors.costPrice ? `${uid}-costPrice-error` : undefined}
              />
              {errors.costPrice && <FieldError id={`${uid}-costPrice-error`}>{errors.costPrice}</FieldError>}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-sellingPrice`}>{t(FIELD_LABELS.sellingPrice)}</FieldLabel>
              <MoneyInput
                id={`${uid}-sellingPrice`}
                value={sellingPrice}
                onChange={(e) => setSellingPrice(e.target.value)}
                aria-describedby={margin !== null ? `${uid}-sellingPrice-margin` : undefined}
              />
              {margin !== null ? (
                <FieldHint id={`${uid}-sellingPrice-margin`}>
                  <LabelValue label={t("Profit margin")}>
                    <MarginFigure price={netPrice} cost={netCost} />
                  </LabelValue>
                  {" · "}
                  <LabelValue label={t("Profit per unit, without tax")}>
                    <Figure>{formatMoney(netPrice - netCost, businessCurrency)}</Figure>
                  </LabelValue>
                </FieldHint>
              ) : null}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-wholesalePrice`}>{t("Wholesale price")}</FieldLabel>
              <MoneyInput
                id={`${uid}-wholesalePrice`}
                value={wholesalePrice}
                onChange={(e) => setWholesalePrice(e.target.value)}
              />
            </Field>

            {/* The item's default tax group: its purchase and repair-order lines start from it. */}
            <Field>
              <FieldLabel htmlFor={`${uid}-taxGroupId`}>{t("Tax group")}</FieldLabel>
              <TaxGroupPicker
                id={`${uid}-taxGroupId`}
                value={taxGroupId}
                onChange={setTaxGroupId}
                inheritLabel={labelValue(t("Automatic"), groupLabel(taxSettings.defaultTaxGroup ?? null))}
              />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Stock settings")}>
          {item ? (
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">
                <LabelValue label={t("Current stock")}>
                  <Figure className="font-medium text-foreground">
                    {formatQuantity(item.currentStock, item.unit)}
                  </Figure>
                </LabelValue>
              </p>
              <FieldHint>{t("Use stock adjustment to modify current stock levels")}</FieldHint>
            </div>
          ) : null}

          <FieldRow>
            {!item ? (
              <Field>
                <FieldLabel htmlFor={`${uid}-currentStock`}>{t("Initial stock")}</FieldLabel>
                <NumberInput
                  id={`${uid}-currentStock`}
                  {...QUANTITY_INPUT}
                  min={0}
                  value={currentStock}
                  onChange={(e) => setCurrentStock(e.target.value)}
                />
              </Field>
            ) : null}

            <Field>
              <FieldLabel htmlFor={`${uid}-minimumStock`}>{t("Minimum stock")}</FieldLabel>
              <NumberInput
                id={`${uid}-minimumStock`}
                {...QUANTITY_INPUT}
                min={0}
                value={minimumStock}
                onChange={(e) => setMinimumStock(e.target.value)}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor={`${uid}-reorderQuantity`}>{t("Reorder quantity")}</FieldLabel>
              <NumberInput
                id={`${uid}-reorderQuantity`}
                {...QUANTITY_INPUT}
                min={0}
                value={reorderQuantity}
                onChange={(e) => setReorderQuantity(e.target.value)}
              />
            </Field>
          </FieldRow>

          <FieldToggle
            htmlFor={`${uid}-trackStock`}
            label={t("Track stock")}
            description={t("Enable stock tracking for this item")}
          >
            <Switch id={`${uid}-trackStock`} checked={trackStock} onCheckedChange={setTrackStock} />
          </FieldToggle>

          <FieldToggle
            htmlFor={`${uid}-allowNegative`}
            label={t("Allow negative stock")}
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
                onValueChange={(v) => setTrackingMode(v as "" | TrackingMode)}
                disabled={Boolean(item && item.currentStock !== 0)}
              >
                <SelectTrigger id={`${uid}-trackingMode`} aria-describedby={`${uid}-trackingMode-hint`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={TRACKING_MODE.options()} />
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
                  max={WARRANTY_MONTHS_MAX}
                  value={warrantyMonths}
                  onChange={(e) => setWarrantyMonths(e.target.value)}
                  placeholder={t("No warranty")}
                />
              </Field>
            ) : null}
          </FieldRow>
        </FieldSection>

        <FieldSection
          title={
            <>
              {t("Suppliers")} <Count>{suppliers.length}</Count>
            </>
          }
          description={t("Link suppliers to this inventory item")}
        >
          {isLoadingDetails ? (
            <LinesSkeleton controls count={2} />
          ) : detailsFailed ? (
            <ErrorState message={errorText(detailsQuery.error)} onRetry={() => void detailsQuery.refetch()} />
          ) : (
            <SupplierLinksEditor links={suppliers} onChange={setSuppliers} suppliers={supplierChoices.suppliers} />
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
              maxLength={MAX.description}
              rows={2}
            />
          </Field>

          <FieldRow>
            <Field>
              <FieldLabel>{t("Status")}</FieldLabel>
              <Select value={status} onValueChange={(v: ActiveStatus) => setStatus(v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={ACTIVE_STATUS.options()} />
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
        </FieldSection>

        <NotesSection value={notes} onChange={setNotes} maxLength={MAX.notes} />

        <FormDialogFooter cancel="Cancel" busy={isSubmitting}>
          <SaveButton
            isNew={!item}
            onClick={() => void handleSubmit()}
            loading={isSubmitting}
            disabled={isLoadingDetails || detailsFailed}
          >
            {dialogWording("inventory_item", !item).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default InventoryItemDialog;
