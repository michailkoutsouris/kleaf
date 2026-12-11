import { useState, useEffect, useMemo, useRef, useId } from "react";
import { EmptyLine } from "@/components/ui/state";
import { getCreditStatus, type CreditStatus } from "@/lib/price-lists-storage";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { useCustomerPicker } from "@/components/customers/customer-picker";
import { EntityPicker } from "@/components/ui/entity-picker";
import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input, NumberInput } from "@/components/ui/input";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow, FieldSection, FieldWarning, useFieldRegistry, useFormFill, NotesSection, NOTES_MAX } from "@/components/ui/field";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { LineItemActions, LineItemFields, LineItemFigure, LineItemList, LineItemRow, LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SALE_PAYMENT_METHOD } from "@/components/reports/sale-payment";
import { PAYMENT_STATUS } from "@/components/purchase-orders/OrderPayment";
import type { PaymentStatus } from "@/shared/vocabularies";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { parseSerials } from "@/lib/tracking-entry";
import { LotRows, lotsFromRows, type LotDraft } from "@/components/inventory/LotRows";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday, businessTodayDate, formatMoney } from "@/lib/formats";
import { TrashIcon, SlidersHorizontalIcon, XIcon, FloppyDiskIcon, PlusIcon } from "@/components/ui/phosphor-icons";
import {
  getCatalogItems,
  saveCustomerSale,
  updateCustomerSale,
  type StoreCatalogItem,
  type CustomerSaleRecord,
} from "@/lib/storage";
import { MODULES } from "@/lib/modules";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useLinePricing } from "@/hooks/use-line-pricing";
import { sanitizeText } from "@/lib/sanitize";
import { customerSaleSchema, validateInput } from "@/lib/validation";
import { ProductPicker } from "@/components/ui/product-picker";
import { formatUnitLabel } from "@/lib/unit-options";
import { Figure } from "@/components/ui/figure";
import { MONEY_MAX } from "@/shared/currency";

type DraftSaleItem = {
  /** Stable for the life of the draft: errors and React keys follow the line, not its position. */
  key: string;
  id?: string;
  catalogItemId: string | "";
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  /** "" lets the customer's or the item's group apply. */
  taxGroupId: string;
  notes: string;
  /** A tracked item's chosen units: serial numbers one per line, or lots with their quantities. */
  serials: string;
  lots: LotDraft[];
  /** The line's tax group and note are shown (they are folded away until asked for, or already set). */
  showMore: boolean;
};

/** What is wrong with the form, by field: "items", or a line's field as `${row.key}.${field}`. */
type SaleErrors = Record<string, string>;
const LINE_FIELDS = ["catalogItemId", "quantity", "unitPrice", "discountAmount"] as const;

/** The units a line chose of its tracked item, as the sale saves them (none: the oldest go first). */
const chosenUnits = (row: DraftSaleItem, trackingMode: StoreCatalogItem["trackingMode"]) => {
  if (trackingMode === "serial") {
    const serials = parseSerials(row.serials);
    return serials.length ? { serials } : {};
  }
  if (trackingMode === "lot") {
    const lots = lotsFromRows(row.lots);
    return lots.length ? { lots } : {};
  }
  return {};
};

interface CustomerSaleDialogProps {
  open: boolean;
  onClose: () => void;
  sale?: CustomerSaleRecord;
  onSaved?: () => void;
}

const CustomerSaleDialog = ({
  open,
  onClose,
  sale,
  onSaved,
}: CustomerSaleDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const { groupLabel } = useTaxSettings();
  /** "" for a sale to an unknown customer. */
  const [customerId, setCustomerId] = useState("");
  const [date, setDate] = useState("");
  const customer = useCustomerPicker({ value: customerId, onChange: setCustomerId });
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>("paid");
  const [paidAmountInput, setPaidAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [catalogItems, setCatalogItems] = useState<StoreCatalogItem[]>([]);
  const [itemRows, setItemRows] = useState<DraftSaleItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [creditStatus, setCreditStatus] = useState<CreditStatus | null>(null);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<SaleErrors>({});
  const fields = useFieldRegistry();
  const clearError = (key: string) =>
    setErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });

  const productItems = useMemo(
    () =>
      catalogItems.map((item) => ({
        id: item.id,
        name: item.customName,
        details: [item.categoryLabel, formatMoney(item.defaultPrice, organizationCurrency)],
        inactive: !item.isActive,
      })),
    [catalogItems, organizationCurrency],
  );
  const catalogMap = useMemo(() => {
    const map = new Map<string, StoreCatalogItem>();
    catalogItems.forEach((item) => map.set(item.id, item));
    return map;
  }, [catalogItems]);

  const getCatalogHelperText = (catalog?: StoreCatalogItem) => {
    if (!catalog) {
      return "";
    }
    // The classification is optional: a line with none starts at its unit.
    const details = [catalog.categoryCode, catalog.categoryLabel, formatUnitLabel(catalog.unitLabel)].filter(Boolean);
    const components = catalog.componentCount || 0;
    if (catalog.isMadeInHouse) {
      details.push(`${t("Made in house")} · ${components === 1 ? t("1 component") : t("{{count}} components", { count: components })}`);
    }
    if (catalog.itemType === "bundle") {
      details.push(`${t("Bundle")} · ${components === 1 ? t("1 item") : t("{{count}} items", { count: components })}`);
    }
    const suppliers = catalog.supplierCount || 0;
    if (suppliers > 0) {
      details.push(suppliers === 1 ? t("1 supplier") : t("{{count}} suppliers", { count: suppliers }));
    }
    return details.join(" · ");
  };

  useEffect(() => {
    if (!open) return;
    loadCatalog();
  }, [open, sale]);

  useFormFill(open, [sale], () => {
    setErrors({});
    if (sale) {
      setCustomerId(sale.customerId?.toString() ?? "");
      setDate(sale.date.slice(0, 10));
      setPaymentMethod(sale.paymentMethod || "cash");
      setPaymentStatus(sale.paymentStatus ?? "paid");
      setPaidAmountInput(
        sale.paymentStatus === "partial" ? String(sale.paidAmount ?? "") : "",
      );
      setNotes(sale.notes || "");
      const mappedItems = (sale.items || []).map((item) => ({
        key: newRowKey(),
        id: item.id,
        catalogItemId: item.catalogItemId,
        quantity: item.quantity?.toString() ?? "1",
        unitPrice: item.unitPrice?.toString() ?? "0",
        discountAmount: item.discountAmount?.toString() ?? "0",
        // The group the line was saved with stays its own.
        taxGroupId: item.taxGroupId ?? "",
        notes: item.notes ?? "",
        // The units the line took stay chosen, so an edit sells the same ones.
        serials: (item.serials ?? []).join("\n"),
        lots: (item.lots ?? []).map((lot) => ({ lotNumber: lot.lotNumber, quantity: String(lot.quantity) })),
        // A line saved with a note opens showing it (its tax group is in the line's caption).
        showMore: Boolean(item.notes),
      }));
      setItemRows(mappedItems);
    } else {
      setCustomerId("");
      setDate(businessToday(timeZone));
      setPaymentMethod("cash");
      setPaymentStatus("paid");
      setPaidAmountInput("");
      setNotes("");
      // An empty line to fill, not a guessed item: a quick save must not sell something unpicked.
      setItemRows([createDraftItem()]);
    }
  });

  const loadCatalog = async () => {
    try {
      setCatalogLoading(true);
      const data = await getCatalogItems();
      setCatalogItems(data);
    } catch (error) {
      console.error("Error loading catalog items:", error);
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleSave = async () => {
    if (!date) {
      toast({
        title: t("Validation error"),
        description: t("Please fill in all required fields"),
        variant: "destructive",
      });
      return;
    }

    const parsedCustomerId =
      customerId || null;

    // Each field says what is wrong under itself; the first one takes the focus.
    const refused: SaleErrors = {};
    if (!itemRows.length) refused.items = t("Add at least one product or service");
    itemRows.forEach((row) => {
      if (!row.catalogItemId) refused[`${row.key}.catalogItemId`] = t("Select a catalog item");
      const quantity = Number(row.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) refused[`${row.key}.quantity`] = t("Quantity must be greater than zero");
      const unitPrice = Number(row.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) refused[`${row.key}.unitPrice`] = t("Unit price must be valid");
      const discountAmount = Number(row.discountAmount || 0);
      if (!Number.isFinite(discountAmount) || discountAmount < 0) refused[`${row.key}.discountAmount`] = t("Discount must be zero or positive");
    });
    setErrors(refused);
    if (fields.focusFirstInvalid(refused)) return;

    let preparedItems: Array<{
      catalogItemId: string;
      quantity: number;
      unitPrice: number;
      discountAmount: number;
      taxGroupId?: string;
      notes?: string;
      serials?: string[];
      lots?: Array<{ lotNumber: string; quantity: number }>;
    }> = itemRows.map((row) => ({
      catalogItemId: String(row.catalogItemId),
      quantity: Number(row.quantity),
      unitPrice: Number(row.unitPrice),
      discountAmount: Number(row.discountAmount || 0),
      taxGroupId: row.taxGroupId || undefined,
      notes: row.notes?.trim() ? row.notes.trim() : undefined,
    }));

    try {
      const validation = validateInput(customerSaleSchema, {
        customerId: parsedCustomerId,
        date,
        paymentMethod,
        notes: sanitizeText(notes, NOTES_MAX) || undefined,
        items: preparedItems.map((item) => ({
          catalogItemId: item.catalogItemId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountAmount: item.discountAmount,
          taxGroupId: item.taxGroupId,
          notes: sanitizeText(item.notes || "", 500) || undefined,
        })),
      });

      if (!validation.success) {
        throw new Error(validation.error || t("Invalid line item data"));
      }

      preparedItems = validation.data.items.map((item, index) => ({
        catalogItemId: item.catalogItemId,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountAmount: item.discountAmount,
        taxGroupId: item.taxGroupId,
        notes: item.notes,
        ...chosenUnits(itemRows[index], catalogMap.get(item.catalogItemId)?.trackingMode),
      }));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t("Invalid line item data");
      toast({
        title: t("Validation error"),
        description: message,
        variant: "destructive",
      });
      return;
    }

    setLoading(true);
    try {
      const saleData = {
        customerId: parsedCustomerId,
        date,
        paymentMethod,
        paymentStatus,
        paidAmount:
          paymentStatus === "partial"
            ? Math.max(0, Number(paidAmountInput) || 0)
            : undefined,
        notes: sanitizeText(notes, NOTES_MAX) || undefined,
        items: preparedItems,
      };

      if (sale) {
        await updateCustomerSale(sale.id, saleData);
      } else {
        await saveCustomerSale(saleData);
      }

      toast({
        title: sale ? t("Sale updated") : t("Sale recorded"),
        description: t("Customer sale has been saved successfully."),
        actions: [toastLinks.sales()],
      });

      onSaved?.();
      onClose();
    } catch (error) {
      console.error("Error saving sale:", error);
      toast({
        title: t("Couldn't save changes"),
        description:
          (error instanceof Error && error.message) ||
          t("Failed to save sale. Please try again."),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const hasCatalogItems = catalogItems.length > 0;

  const handleAddItem = () => {
    if (!hasCatalogItems) return;
    setItemRows((prev) => [...prev, createDraftItem()]);
    clearError("items");
  };

  const updateItemRow = (index: number, updates: Partial<DraftSaleItem>) => {
    setItemRows((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...updates } : row))
    );
  };

  const handleCatalogChange = (index: number, value: string) => {
    if (!value) {
      updateItemRow(index, { catalogItemId: "" });
      return;
    }
    const defaults = catalogMap.get(value);
    updateItemRow(index, {
      catalogItemId: value,
      unitPrice: defaults ? defaults.defaultPrice.toString() : "",
      discountAmount: "0",
      serials: "",
      lots: [],
    });
    pricing.customerPrice(value, Number(itemRows[index]?.quantity) || 1, (unitPrice) => updateItemRow(index, { unitPrice }));
  };

  const handleRemoveItem = (index: number) => {
    const removed = itemRows[index];
    setItemRows((prev) => prev.filter((_, idx) => idx !== index));
    if (removed) LINE_FIELDS.forEach((field) => clearError(`${removed.key}.${field}`));
  };

  const selectedCustomer = customer.records.find((c) => c.id === customerId);
  const pricing = useLinePricing({
    open,
    customerId,
    customerTaxGroupId: selectedCustomer?.taxGroupId,
    itemTaxGroupId: (id) => catalogMap.get(id)?.taxGroupId,
    lines: itemRows,
  });
  const lineTaxes = pricing.taxes;
  const saleTotal = pricing.gross;
  const automaticTaxGroup = (row: DraftSaleItem) => pricing.automaticTaxGroup(row.catalogItemId);

  // Soft credit check (warn-only) + customer-specific re-pricing when the
  // selected customer changes.
  useEffect(() => {
    if (!open || !customerId) {
      setCreditStatus(null);
      return;
    }
    let cancelled = false;
    void getCreditStatus(customerId)
      .then((status) => {
        if (!cancelled) setCreditStatus(status);
      })
      .catch(() => {
        if (!cancelled) setCreditStatus(null);
      });
    return () => {
      cancelled = true;
    };
     
  }, [open, customerId]);

  const paidNow =
    paymentStatus === "paid" ? saleTotal : paymentStatus === "partial" ? Number(paidAmountInput) || 0 : 0;
  const creditExceeded =
    paymentStatus !== "paid" &&
    creditStatus?.creditLimit != null &&
    creditStatus.outstanding + Math.max(0, saleTotal - paidNow) > creditStatus.creditLimit;

  // ── Sidecar quick-add: create a related entity and flow it into this sale ──
  const handleCatalogItemCreated = (created: StoreCatalogItem) => {
    setCatalogItems((prev) =>
      prev.some((item) => item.id === created.id) ? prev : [...prev, created],
    );
    // It fills the first unpicked line, so the new sale's empty line is not left behind.
    setItemRows((prev) => {
      const empty = prev.findIndex((row) => !row.catalogItemId);
      if (empty < 0) return [...prev, createDraftItem(created)];
      return prev.map((row, idx) => (idx === empty ? { ...createDraftItem(created), key: row.key } : row));
    });
    clearError("items");
  };

  const sidecarActions: SidecarAction[] = [
    customer.quickAdd,
    {
      id: "catalog",
      label: t("New product / service"),
      icon: MODULES["products-services"].icon,
      render: ({ close }) => (
        <CatalogItemDialog
          open
          mode="create"
          manualMode
          onClose={close}
          onSaved={handleCatalogItemCreated}
        />
      ),
    },
  ];

  /** A line field's error wiring: the red edge and the reason's id. */
  const invalid = (key: string) => ({
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": errors[key] ? `${uid}-sale-error-${key}` : undefined,
  });
  const reason = (key: string) =>
    errors[key] ? <FieldError id={`${uid}-sale-error-${key}`}>{errors[key]}</FieldError> : null;

  return (
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      // Narrow enough that its quick-add buttons still fit beside it in a 1024px window.
      size="3xl"
      title={sale ? t("Edit Customer Sale") : t("Record Customer Sale")}
    >
      <div>
        <FieldSection title={t("Details")}>
          <FieldRow>
            <EntityPicker
              {...customer.picker}
              label={t("Customer")}
              clearable
              noneLabel={t("Unknown customer")}
              placeholder={t("Unknown customer")}
            />

            <DatePickerField
              label={t("Date")}
              required
              value={date}
              onChange={setDate}
              // No sale is dated after the business day.
              disabledDates={(day) => day > businessTodayDate(timeZone)}
            />
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Line items")} stacked>
          {!hasCatalogItems && !catalogLoading ? (
            <EmptyLine>
              {t("No catalog entries yet. Create them under Products & Services before recording sales.")}
            </EmptyLine>
          ) : null}

          {itemRows.length > 0 ? (
            <LineItemList>
              {itemRows.map((row, index) => {
                const catalog = row.catalogItemId ? catalogMap.get(row.catalogItemId) : undefined;
                const { gross: lineTotal, tax: lineTax } = lineTaxes[index];
                const moreId = `${uid}-sale-line-more-${index}`;
                return (
                  <LineItemRow key={row.key}>
                    <LineItemFields>
                      <ProductPicker
                        name={`${row.key}.catalogItemId`}
                        label={t("Catalog item")}
                        required
                        items={productItems}
                        value={row.catalogItemId}
                        onChange={(value) => {
                          if (!value) return;
                          handleCatalogChange(index, value);
                          clearError(`${row.key}.catalogItemId`);
                        }}
                        error={Boolean(errors[`${row.key}.catalogItemId`])}
                        aria-describedby={invalid(`${row.key}.catalogItemId`)["aria-describedby"]}
                      />
                      <Field name={`${row.key}.quantity`}>
                        <FieldLabel htmlFor={`${uid}-sale-line-quantity-${index}`} required>
                          {t("Quantity")}
                        </FieldLabel>
                        <NumberInput
                          id={`${uid}-sale-line-quantity-${index}`}
                          min="0.0001"
                          max={MONEY_MAX}
                          step="0.01"
                          value={row.quantity}
                          onChange={(e) => {
                            updateItemRow(index, { quantity: e.target.value });
                            clearError(`${row.key}.quantity`);
                          }}
                          onBlur={(e) =>
                            pricing.customerPrice(row.catalogItemId, Number(e.target.value), (unitPrice) => updateItemRow(index, { unitPrice }))
                          }
                          aria-required="true"
                          {...invalid(`${row.key}.quantity`)}
                        />
                      </Field>
                      <Field name={`${row.key}.unitPrice`}>
                        <FieldLabel htmlFor={`${uid}-sale-line-price-${index}`} required>
                          {t("Unit price")}
                        </FieldLabel>
                        <MoneyInput
                          id={`${uid}-sale-line-price-${index}`}
                          currencyCode={organizationCurrency}
                          min="0.0001"
                          value={row.unitPrice}
                          onChange={(e) => {
                            updateItemRow(index, { unitPrice: e.target.value });
                            clearError(`${row.key}.unitPrice`);
                          }}
                          aria-required="true"
                          {...invalid(`${row.key}.unitPrice`)}
                        />
                      </Field>
                      <Field name={`${row.key}.discountAmount`}>
                        <FieldLabel htmlFor={`${uid}-sale-line-discount-${index}`}>{t("Discount")}</FieldLabel>
                        <MoneyInput
                          id={`${uid}-sale-line-discount-${index}`}
                          currencyCode={organizationCurrency}
                          min="0"
                          value={row.discountAmount}
                          onChange={(e) => {
                            updateItemRow(index, { discountAmount: e.target.value });
                            clearError(`${row.key}.discountAmount`);
                          }}
                          {...invalid(`${row.key}.discountAmount`)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel className="ml-auto">{t("Line total")}</FieldLabel>
                        <LineItemFigure>{formatMoney(lineTotal, organizationCurrency)}</LineItemFigure>
                      </Field>
                      <LineItemActions>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("Tax group and note")}
                          aria-expanded={row.showMore}
                          aria-controls={moreId}
                          data-state={row.showMore ? "on" : "off"}
                          onClick={() => updateItemRow(index, { showMore: !row.showMore })}
                        >
                          <SlidersHorizontalIcon />
                        </Button>
                        <Button
                          type="button"
                          variant="danger"
                          size="icon-sm"
                          onClick={() => handleRemoveItem(index)}
                          disabled={itemRows.length === 1}
                          aria-label={t("Remove item")}
                        >
                          <TrashIcon />
                        </Button>
                      </LineItemActions>
                    </LineItemFields>

                    {/* The line's reasons, together: a column 88px wide cannot hold one. */}
                    {LINE_FIELDS.some((field) => errors[`${row.key}.${field}`]) ? (
                      <div className="grid gap-0.5">{LINE_FIELDS.map((field) => <span key={field}>{reason(`${row.key}.${field}`)}</span>)}</div>
                    ) : null}

                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span className="min-w-0 truncate">{getCatalogHelperText(catalog)}</span>
                      <span className="flex shrink-0 items-baseline gap-1.5">
                        {/* What the line is taxed with shows without opening it. */}
                        <span>{groupLabel(row.taxGroupId || automaticTaxGroup(row))} ·</span>
                        <span>{t("Tax")}</span>
                        <Figure>{formatMoney(lineTax, organizationCurrency)}</Figure>
                      </span>
                    </div>

                    <CollapsibleRegion open={row.showMore}>
                      <FieldRow id={moreId}>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-sale-line-tax-group-${index}`}>{t("Tax group")}</FieldLabel>
                          <TaxGroupSelect
                            id={`${uid}-sale-line-tax-group-${index}`}
                            value={row.taxGroupId}
                            onChange={(taxGroupId) => updateItemRow(index, { taxGroupId })}
                            inheritLabel={`${t("Automatic")}: ${groupLabel(automaticTaxGroup(row))}`}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-sale-line-notes-${index}`}>{t("Item notes")}</FieldLabel>
                          <Input
                            id={`${uid}-sale-line-notes-${index}`}
                            value={row.notes}
                            onChange={(e) => updateItemRow(index, { notes: e.target.value })}
                            placeholder={t("Optional line item note")}
                            maxLength={500}
                          />
                        </Field>
                      </FieldRow>
                    </CollapsibleRegion>

                    {catalog?.trackingMode === "serial" ? (
                      <Field>
                        <FieldLabel htmlFor={`${uid}-sale-line-serials-${index}`}>{t("Serial numbers")}</FieldLabel>
                        <Textarea
                          id={`${uid}-sale-line-serials-${index}`}
                          value={row.serials}
                          onChange={(e) => updateItemRow(index, { serials: e.target.value })}
                          placeholder={t("One serial per line, matching the quantity")}
                          rows={2}
                          aria-describedby={`${uid}-sale-line-serials-hint-${index}`}
                        />
                        <FieldHint id={`${uid}-sale-line-serials-hint-${index}`}>
                          {t("Leave empty to sell the oldest serials first")}
                        </FieldHint>
                      </Field>
                    ) : null}
                    {catalog?.trackingMode === "lot" ? (
                      <LotRows
                        id={`${uid}-sale-line-lots-${index}`}
                        rows={row.lots}
                        onChange={(lots) => updateItemRow(index, { lots })}
                        newQuantity={row.quantity}
                        hint={t("Leave empty to take the earliest-expiring lots first")}
                      />
                    ) : null}
                  </LineItemRow>
                );
              })}
            </LineItemList>
          ) : null}
          {reason("items")}

          <div className="flex flex-wrap items-start justify-between gap-4">
            <Button
              type="button"
              variant="outline"
              onClick={handleAddItem}
              disabled={!hasCatalogItems || catalogLoading}
            >
              <PlusIcon />
              {t("Add item")}
            </Button>
            {itemRows.length > 0 ? (
              <LineItemTotals>
                <LineItemTotalRow label={t("Net")} value={formatMoney(pricing.net, organizationCurrency)} />
                <LineItemTotalRow label={t("Total tax")} value={formatMoney(pricing.tax, organizationCurrency)} />
                <LineItemTotalRow total label={t("Total")} value={formatMoney(saleTotal, organizationCurrency)} />
              </LineItemTotals>
            ) : null}
          </div>
        </FieldSection>

        <FieldSection title={t("Payment")}>
          <FieldRow>
            <Field>
              <FieldLabel>{t("Payment method")}</FieldLabel>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={SALE_PAYMENT_METHOD.options()} />
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel>{t("Payment status")}</FieldLabel>
              <Select
                value={paymentStatus}
                onValueChange={(v) => setPaymentStatus(v as PaymentStatus)}
              >
                <SelectTrigger aria-describedby={creditExceeded ? `${uid}-sale-credit-warning` : undefined}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={PAYMENT_STATUS.options()} />
                </SelectContent>
              </Select>
              {creditExceeded && creditStatus ? (
                <FieldWarning id={`${uid}-sale-credit-warning`}>
                  {t("Credit limit warning: {{outstanding}} outstanding of a {{limit}} limit. This sale exceeds it.", {
                    outstanding: formatMoney(creditStatus.outstanding, organizationCurrency),
                    limit: formatMoney(creditStatus.creditLimit ?? 0, organizationCurrency),
                  })}
                </FieldWarning>
              ) : null}
            </Field>

            {paymentStatus === "partial" ? (
              <Field>
                <FieldLabel htmlFor={`${uid}-sale-paid-amount`}>{t("Amount paid so far")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-sale-paid-amount`}
                  currencyCode={organizationCurrency}
                  inputMode="decimal"
                  min="0"
                  value={paidAmountInput}
                  onChange={(e) => setPaidAmountInput(e.target.value)}
                />
              </Field>
            ) : null}
          </FieldRow>
        </FieldSection>

        <NotesSection value={notes} onChange={setNotes} placeholder={t("Optional notes visible in reports")} />

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button type="submit" onClick={() => void handleSave()} loading={loading}>
            {sale ? <FloppyDiskIcon /> : <PlusIcon />}
            {sale ? t("Update Sale") : t("Add Sale")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default CustomerSaleDialog;

let rowKeySeed = 0;
const newRowKey = () => `line-${++rowKeySeed}`;

const createDraftItem = (catalog?: StoreCatalogItem): DraftSaleItem => ({
  key: newRowKey(),
  catalogItemId: catalog?.id ?? "",
  quantity: "1",
  unitPrice: catalog ? catalog.defaultPrice.toString() : "",
  discountAmount: "0",
  taxGroupId: "",
  notes: "",
  serials: "",
  lots: [],
  showMore: false,
});
