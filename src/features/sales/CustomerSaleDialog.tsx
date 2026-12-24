import { useState, useMemo, useId } from "react";
import { keyedLineRow, useLineRows } from "@/hooks/use-line-rows";
import { catalogPickerItem, hasPickableCatalogItems } from "@/features/products-services/catalog-picker";
import { catalogQuickAdd } from "@/features/products-services/catalog-quick-add";
import { EmptyLine } from "@/components/ui/state";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { useCustomerPicker } from "@/features/customers/customer-picker";
import { EntityPicker } from "@/components/ui/entity-picker";

import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input, NumberInput } from "@/components/ui/input";
import { Field, FieldError, FieldHint, FieldLabel, FieldRow, FieldSection, FieldWarning, useFormFill, NotesSection } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { DocumentTotals, LineItemActions, LineItemFields, LineItemList, LineItemRow, LineItemsFooter, LineItemTotal, LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { MoneyInput } from "@/components/ui/money-input";
import { RecurrenceFields, recurrenceError, type RecurrenceDraft } from "@/components/ui/recurrence-fields";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PAYMENT_METHOD, PAYMENT_STATUS } from "@/lib/payment-vocabularies";
import type { PaymentStatus, PaymentMethod } from "@/shared/vocabularies";
import { labelValue, t } from "@/lib/i18n";
import { parseSerials } from "@/features/inventory/tracking-entry";
import { LotRows, SerialsField, lotsFromRows, type LotDraft } from "@/features/inventory/LotRows";
import { ScanField } from "@/features/inventory/ScanField";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { afterBusinessToday, businessToday, formatMoney } from "@/lib/formats";
import { TrashIcon, SlidersHorizontalIcon } from "@/components/ui/phosphor-icons";
import { paidSale, saveCustomerSale, saveRecurringSale, updateCustomerSale, type CustomerSaleRecord, type RecurringSaleRecord } from "./sales-storage";
import { LoweredPaymentsWarning, paidAtTotal } from "@/features/payments/LoweredPayments";
import { PaymentList } from "@/features/payments/PaymentList";
import { paymentsSidecarAction } from "@/features/payments/PaymentsDialog";
import { usePaidRecord } from "@/features/payments/payments-storage";
import type { StoreCatalogItem } from "@/features/products-services/catalog-storage";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useLinePricing } from "@/features/customers/use-line-pricing";
import { maxLengths } from "@/lib/validation";
import { customerSaleSchema } from "./form-schemas";

import { ProductPicker } from "@/components/ui/product-picker";
import { formatUnitLabel } from "@/lib/unit-options";
import { Figure } from "@/components/ui/figure";
import { useSave } from "@/hooks/use-save";
import { DEFAULT_SALE_PAYMENT_STATUS } from "@/shared/vocabularies";
import { owed } from "@/shared/balances";
import { saleTotal as totalAfterReturns } from "@/shared/sale-returns";
import { QUANTITY_INPUT, roundMoney, roundQuantity } from "@/shared/rounding";
import { DEFAULT_RECURRENCE, normalizeRecurrence } from "@/shared/recurrence";
import { isRecordSale, keepsFigures } from "@/shared/sale-lines";
import { recordSavedToast } from "@/lib/record-toasts";
import { walkInLabel } from "@/lib/walk-in";
import { dialogWording } from "@/lib/record-wording";

const LINE_MAX = maxLengths(customerSaleSchema.shape.items.element);

/** A line being edited; its row key (useLineRows) names its fields, so errors follow the line, not its position. */
type DraftSaleItem = {
  id?: string;
  catalogItemId: string | "";
  /** What the line was saved as selling, when that is no catalog item: a rented or sold vehicle, a repair's part. */
  ownName?: string;
  quantity: string;
  unitPrice: string;
  /** Whether a recurring sale's saved price has its tax in it; unsaid for any price filled in since, which is as the customer's list has it. */
  pricesIncludeTax?: boolean;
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

/** A line's fields the schema can refuse, each shown as `${row.key}.${field}`, so a refusal stays with its line when another is removed. */
const LINE_FIELDS = ["catalogItemId", "quantity", "unitPrice", "discountAmount"] as const;

/** A line's price from the catalog or the customer's list: tax is in it as that has it, whatever was agreed for the price before. */
const lookedUp = (unitPrice: string) => ({ unitPrice, pricesIncludeTax: undefined });

/** A line with nothing on it yet; one that sells a vehicle or a repair's part has its own name and no catalog item. */
const isBlankLine = (row: DraftSaleItem) => !row.catalogItemId && !row.ownName;

/** What picking an item puts on a line; its quantity, tax group and note stay as typed. */
const pickedItem = (catalogItemId: string, catalog: StoreCatalogItem | undefined) => ({
  catalogItemId,
  ...lookedUp(catalog ? catalog.defaultPrice.toString() : ""),
  discountAmount: "0",
  serials: "",
  lots: [],
});

/** The units a line chose of its tracked item, as the sale saves them (none: the oldest go first). */
const chosenUnits = (row: DraftSaleItem, trackingMode: StoreCatalogItem["trackingMode"] | undefined) => {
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
  /**
   * The form of a recurring sale in place of a sale's (null for a new one): its lines, how often it repeats and
   * when it is due next. Each sale it makes is unpaid, so there is a customer to owe it and no payment to say.
   */
  recurring?: RecurringSaleRecord | null;
  onSaved?: () => void;
}

const CustomerSaleDialog = ({
  open,
  onClose,
  sale,
  recurring,
  onSaved,
}: CustomerSaleDialogProps) => {
  const repeats = recurring !== undefined;
  const kind = repeats ? "recurring_sale" : "customer_sale";
  const isNew = !sale && !recurring;
  const { timeZone } = useBusiness();
  const uid = useId();
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const { groupLabel } = useTaxSettings();
  /** "" for a sale to an unknown customer. */
  const [customerId, setCustomerId] = useState("");
  /** The sale's day, or a recurring one's next due date. */
  const [date, setDate] = useState("");
  const [recurrence, setRecurrence] = useState<RecurrenceDraft>(DEFAULT_RECURRENCE);
  const customer = useCustomerPicker({
    value: customerId,
    onChange: (id) => {
      setCustomerId(id);
      form.clear("customerId");
    },
  });
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(DEFAULT_SALE_PAYMENT_STATUS);
  const [paidAmountInput, setPaidAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const { saving: loading, save, conflictDialog } = useSave();
  // The catalog to sell from, read while the dialog is open; an item added from the sidecar
  // joins it at once, before the refresh after its save brings it back with the rest.
  const { data: catalogRows, isPending: catalogLoading } = useRpcQuery(api.catalog.listCatalogItems, {}, { enabled: open });
  const [addedItems, setAddedItems] = useState<StoreCatalogItem[]>([]);
  const catalogItems = useMemo(() => {
    const rows = catalogRows ?? [];
    return [...rows, ...addedItems.filter((added) => !rows.some((item) => item.id === added.id))];
  }, [catalogRows, addedItems]);
  const lines = useLineRows(createDraftItem);
  const { rows: itemRows, update: updateItemRow } = lines;
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const form = useFormErrors<string>();
  const { fields, errors } = form;

  const productItems = useMemo(
    () =>
      catalogItems.map((item) => catalogPickerItem(item, businessCurrency)),
    [catalogItems, businessCurrency],
  );
  const catalogMap = useMemo(() => {
    const map = new Map<string, StoreCatalogItem>();
    catalogItems.forEach((item) => map.set(item.id, item));
    return map;
  }, [catalogItems]);
  // What a scan can add: like a pick, never an inactive item.
  const scanItems = useMemo(
    () =>
      productItems
        .filter((item) => !item.inactive)
        .map((item) => ({ ...item, detail: item.details.filter(Boolean).join(" · "), locationId: catalogMap.get(item.id)?.locationId })),
    [productItems, catalogMap],
  );

  const getCatalogHelperText = (catalog?: StoreCatalogItem) => {
    if (!catalog) {
      return "";
    }
    // The classification is optional: a line with none starts at its unit.
    const details = [catalog.categoryCode, catalog.categoryLabel, formatUnitLabel(catalog.unitLabel)].filter(Boolean);
    const components = catalog.componentCount || 0;
    if (catalog.compositionType === "inventory_components") {
      details.push(`${t("Made in house")} · ${t("{{count}} components", { count: components })}`);
    }
    if (catalog.compositionType === "bundle") {
      details.push(`${t("Bundle")} · ${t("{{count}} items", { count: components })}`);
    }
    const suppliers = catalog.supplierCount || 0;
    if (suppliers > 0) {
      details.push(t("{{count}} suppliers", { count: suppliers }));
    }
    return details.join(" · ");
  };

  useFormFill(open, [sale, recurring], () => {
    form.reset();
    const saved = recurring ?? sale;
    setRecurrence(recurring?.recurrence ?? DEFAULT_RECURRENCE);
    if (saved) {
      setCustomerId(saved.customerId?.toString() ?? "");
      setDate("nextDueDate" in saved ? saved.nextDueDate : saved.date.slice(0, 10));
      setPaymentMethod(saved.paymentMethod);
      setNotes(saved.notes || "");
      const mappedItems = (saved.items as Partial<CustomerSaleRecord["items"][number] & RecurringSaleRecord["items"][number]>[]).map((item) => ({
        id: item.id,
        catalogItemId: item.catalogItemId ?? "",
        ownName: item.catalogItemId ? undefined : item.name || t("Item"),
        quantity: item.quantity?.toString() ?? "1",
        unitPrice: item.unitPrice?.toString() ?? "0",
        pricesIncludeTax: item.pricesIncludeTax,
        discountAmount: item.discountAmount?.toString() ?? "0",
        // The group the line was saved with stays its own.
        taxGroupId: item.taxGroupId ?? "",
        notes: item.notes ?? "",
        // The units the line took stay chosen, so an edit sells the same ones.
        serials: (item.serials ?? []).join("\n"),
        lots: (item.lots ?? []).map((lot) => keyedLineRow({ lotNumber: lot.lotNumber, quantity: String(lot.quantity) })),
        // A line saved with a note opens showing it (its tax group is in the line's caption).
        showMore: Boolean(item.notes),
      }));
      lines.reset(mappedItems);
    } else {
      setCustomerId("");
      setDate(businessToday(timeZone));
      setPaymentMethod("cash");
      setPaymentStatus(DEFAULT_SALE_PAYMENT_STATUS);
      setPaidAmountInput("");
      setNotes("");
      // An empty line to fill, not a guessed item: a quick save must not sell something unpicked.
      lines.reset([]);
    }
  });

  const handleSave = async () => {
    const parsedCustomerId =
      customerId || null;

    // Each field says what is wrong under itself; the first one takes the focus.
    const data = form.check(customerSaleSchema, {
      customerId: parsedCustomerId,
      date,
      paymentMethod,
      notes: notes.trim() || undefined,
      items: itemRows.map((row) => ({
        id: row.ownName ? row.id : undefined,
        catalogItemId: row.catalogItemId || undefined,
        quantity: row.quantity,
        unitPrice: row.unitPrice,
        discountAmount: row.discountAmount || 0,
        taxGroupId: row.taxGroupId || undefined,
        notes: row.notes,
      })),
    }, {
      also: repeats ? { customerId: customerId ? undefined : t("Customer is required"), repeatUntil: recurrenceError(recurrence) } : {},
      name: (path) => path.replace(/^items\.(\d+)\./, (whole, index: string) => (itemRows[Number(index)] ? `${itemRows[Number(index)].key}.` : whole)),
    });
    if (!data) return;
    const preparedItems = data.items.map((item, index) => ({
      id: itemRows[index]?.id,
      catalogItemId: item.catalogItemId ?? undefined,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount,
      // Automatic is said (null): left out, a line of another record's sale would keep the group it was saved with.
      taxGroupId: item.taxGroupId ?? null,
      notes: item.notes || undefined,
      ...chosenUnits(itemRows[index], catalogMap.get(item.catalogItemId ?? "")?.trackingMode),
    }));

    const saleData = {
      customerId: parsedCustomerId,
      date,
      // How a saved sale was paid is its payments' to say, one recorded beside it a moment ago included.
      paymentMethod: paid.record?.paymentMethod ?? paymentMethod,
      // A saved sale's payments are recorded on their own (the sidecar): an edit leaves them as they are.
      ...(sale
        ? paidAtTotal(paid.record, due)
        : { paymentStatus, paidAmount: paymentStatus === "partial" ? Math.max(0, Number(paidAmountInput) || 0) : undefined }),
      notes: notes.trim() || undefined,
      items: preparedItems,
    };

    await save(
      async (atVersion) => {
        let name = sale?.id;
        if (repeats) {
          const saved = await saveRecurringSale({
            id: recurring?.id,
            expectedVersion: atVersion ?? recurring?.version,
            customerId,
            items: data.items.map(({ id: _id, ...item }, index) => ({ ...item, catalogItemId: item.catalogItemId!, pricesIncludeTax: itemRows[index]?.pricesIncludeTax })),
            paymentMethod,
            recurrence: normalizeRecurrence(recurrence) ?? DEFAULT_RECURRENCE,
            nextDueDate: date,
            notes: data.notes,
          });
          name = saved.customerName;
        } else if (sale) {
          await updateCustomerSale({ id: sale.id, version: atVersion ?? paid.record?.version ?? sale.version }, saleData);
        } else {
          await saveCustomerSale(saleData);
        }
        recordSavedToast(kind, { isNew, name });
      },
      {
        silent: true,
        onSaved: () => {
          onSaved?.();
          onClose();
        },
        onReload: onClose,
      },
    );
  };

  const hasCatalogItems = hasPickableCatalogItems(catalogItems);

  const handleAddItem = () => {
    if (!hasCatalogItems) return;
    lines.add();
    form.clear("items");
  };

  const handleCatalogChange = (index: number, value: string) => {
    if (!value) {
      // Back to its own name, and to what that was sold at: the item picked meanwhile wrote its own price over it.
      const { id, catalogItemId } = itemRows[index];
      const saved = catalogItemId ? sale?.items.find((item) => item.id === id) : undefined;
      if (saved) updateItemRow(index, { catalogItemId: "", unitPrice: String(saved.unitPrice ?? 0), discountAmount: String(saved.discountAmount ?? 0) });
      return;
    }
    updateItemRow(index, pickedItem(value, catalogMap.get(value)));
    pricing.customerPrice(value, Number(itemRows[index]?.quantity) || 1, (unitPrice) => updateItemRow(index, lookedUp(unitPrice)));
  };

  const handleRemoveItem = (index: number) => {
    const removed = itemRows[index];
    lines.remove(index);
    if (removed) LINE_FIELDS.forEach((field) => form.clear(`${removed.key}.${field}`));
  };

  const saleCurrency = (recurring ?? sale)?.currency ?? businessCurrency;
  const selectedCustomer = customer.records.find((c) => c.id === customerId);
  // Goods of it are back: the service keeps its items, and the figures the return was worked out from.
  const cameBack = sale != null && sale.returns.length > 0;
  /** The figures a line of another record's sale, or of one with goods back, was saved with, while nothing they come from is changed. */
  const savedFigures = (row: DraftSaleItem) => {
    const saved = sale && (isRecordSale(sale) || cameBack) ? sale.items.find((item) => item.id === row.id) : undefined;
    const now = { ...row, quantity: Number(row.quantity), unitPrice: Number(row.unitPrice), discountAmount: Number(row.discountAmount) };
    return saved && keepsFigures(saved, now) ? { net: saved.netAmount, tax: saved.taxAmount, gross: saved.lineTotal } : undefined;
  };
  const pricing = useLinePricing({
    open,
    customerId,
    customerTaxGroupId: selectedCustomer?.taxGroupId,
    itemTaxGroupId: (id) => catalogMap.get(id)?.taxGroupId,
    lines: itemRows.map((row) => ({ ...row, figures: savedFigures(row) })),
    currency: saleCurrency,
  });
  const lineTaxes = pricing.taxes;
  const saleTotal = pricing.gross;
  const automaticTaxGroup = (row: DraftSaleItem) => pricing.automaticTaxGroup(row.catalogItemId);

  const paid = usePaidRecord(sale ? paidSale(sale) : null);
  // What it comes to without what came back.
  const due = totalAfterReturns({ amount: saleTotal, returnedAmount: sale?.returnedAmount ?? 0 }, saleCurrency);
  const draftBalance = paid.record
    ? roundMoney(Math.max(0, due - paid.record.paidAmount), saleCurrency)
    : owed(due, Number(paidAmountInput) || 0, paymentStatus, saleCurrency);
  // Soft credit check (warn-only): the service excludes the edited sale and decides per currency.
  const { data: creditData } = useRpcQuery(
    api.customers.getCreditStatus,
    { customerId, excludeSaleId: sale?.id, draftBalance, currency: saleCurrency },
    // A recurring sale owes nothing yet.
    { enabled: open && !repeats && Boolean(customerId) && draftBalance > 0 },
  );
  const creditStatus = customerId && draftBalance > 0 ? creditData : undefined;
  const creditExceeded = Boolean(creditStatus?.exceeded);

  const handleCatalogItemCreated = (created: StoreCatalogItem) => {
    setAddedItems((prev) => [...prev, created]);
    // It fills the first unpicked line, so the new sale's empty line is not left behind.
    lines.fill((row = createDraftItem()) => ({ ...row, ...pickedItem(created.id, created) }), isBlankLine);
    form.clear("items");
  };

  /** One more of a scanned product: on the line that sells it, else on the empty line, else on a new one. */
  const handleScan = (id: string) => {
    const line = itemRows.find((row) => row.catalogItemId === id);
    const filled = line ?? itemRows.find(isBlankLine);
    // A quantity typed on the empty line is how many there are of what is scanned into it.
    const quantity = line ? roundQuantity((Number(line.quantity) || 0) + 1) : Number(filled?.quantity) || 1;
    if (line) updateItemRow(itemRows.indexOf(line), { quantity: String(quantity) });
    else lines.fill((row = createDraftItem()) => ({ ...row, ...pickedItem(id, catalogMap.get(id)), quantity: String(quantity) }), isBlankLine);
    if (filled) LINE_FIELDS.forEach((field) => form.clear(`${filled.key}.${field}`));
    form.clear("items");
    // The customer's price comes back later, perhaps after more scans: only the line still at this quantity takes it.
    pricing.customerPrice(id, quantity, (unitPrice) =>
      lines.transform((rows) => {
        const at = rows.findIndex((row) => row.catalogItemId === id);
        return rows.map((row, index) => (index === at && Number(row.quantity) === quantity ? { ...row, ...lookedUp(unitPrice) } : row));
      }),
    );
  };

  const sidecarActions: SidecarAction[] = [
    ...paymentsSidecarAction(paid),
    customer.quickAdd,
    // Its items stay as they were sold.
    ...(cameBack ? [] : [catalogQuickAdd(handleCatalogItemCreated)]),
  ];

  /** A line field's error wiring: the red edge and the reason's id. */
  const invalid = (key: string) => ({
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": errors[key] ? `${uid}-sale-error-${key}` : undefined,
  });
  const reason = (key: string) =>
    errors[key] ? <FieldError id={`${uid}-sale-error-${key}`}>{errors[key]}</FieldError> : null;

  const creditWarning = creditExceeded && creditStatus ? (
    <FieldWarning id={`${uid}-sale-credit-warning`}>
      {t("Credit limit warning: {{outstanding}} outstanding of a {{limit}} limit. This sale exceeds it.", {
        outstanding: formatMoney(creditStatus.outstanding, creditStatus.currency),
        limit: formatMoney(creditStatus.creditLimit ?? 0, creditStatus.currency),
      })}
    </FieldWarning>
  ) : null;

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      // Narrow enough that its quick-add buttons still fit beside it in a 1024px window.
      size="3xl"
      title={dialogWording(kind, isNew).title}
    >
      <div>
        <FieldSection title={t("Details")}>
          <FieldRow>
            <EntityPicker
              {...customer.picker}
              label={t("Customer")}
              {...(repeats
                ? { name: "customerId", required: true, error: errors.customerId }
                : { clearable: true, noneLabel: walkInLabel(), placeholder: walkInLabel() })}
            />

            <DatePickerField
              name="date"
              label={repeats ? t("Next due date") : t("Date")}
              required
              error={errors.date}
              value={date}
              onChange={(next) => {
                setDate(next);
                form.clear("date");
              }}
              // No sale is dated after the business day, nor after goods of it came back.
              disabledDates={repeats ? undefined : (day) => afterBusinessToday(timeZone)(day) || (cameBack && day > new Date(`${sale.returns[0]!.date}T00:00:00`))}
            />
          </FieldRow>
          {repeats ? (
            <RecurrenceFields
              required
              weekdays={false}
              value={recurrence}
              onChange={(next) => {
                setRecurrence(next);
                form.clear("repeatUntil");
              }}
              error={errors.repeatUntil}
            />
          ) : null}
        </FieldSection>

        <FieldSection title={t("Line items")} stacked>
          {cameBack ? <FieldHint>{t("Goods of this sale came back, so its items cannot change. Delete the return first")}</FieldHint> : null}
          <fieldset disabled={cameBack} className="contents">
          {!hasCatalogItems && !catalogLoading ? (
            <EmptyLine>
              {t("No catalog entries yet. Create them under Products & Services before recording sales.")}
            </EmptyLine>
          ) : null}

          {itemRows.length > 0 ? (
            <LineItemList>
              {itemRows.map((row, index) => {
                const catalog = row.catalogItemId ? catalogMap.get(row.catalogItemId) : undefined;
                const ownLine = row.ownName ? { id: row.key, name: row.ownName } : undefined;
                const { gross: lineTotal, tax: lineTax } = lineTaxes[index];
                const moreId = `${uid}-sale-line-more-${row.key}`;
                return (
                  <LineItemRow key={row.key}>
                    <LineItemFields>
                      <ProductPicker
                        name={`${row.key}.catalogItemId`}
                        label={t("Catalog item")}
                        required
                        items={ownLine ? [ownLine, ...productItems] : productItems}
                        value={row.catalogItemId || (ownLine?.id ?? "")}
                        onChange={(value) => {
                          if (!value) return;
                          handleCatalogChange(index, value === ownLine?.id ? "" : value);
                          form.clear(`${row.key}.catalogItemId`);
                        }}
                        error={Boolean(errors[`${row.key}.catalogItemId`])}
                        aria-describedby={invalid(`${row.key}.catalogItemId`)["aria-describedby"]}
                      />
                      <Field name={`${row.key}.quantity`}>
                        <FieldLabel htmlFor={`${uid}-sale-line-quantity-${row.key}`} required>
                          {t("Quantity")}
                        </FieldLabel>
                        <NumberInput
                          id={`${uid}-sale-line-quantity-${row.key}`}
                          {...QUANTITY_INPUT}
                          value={row.quantity}
                          onChange={(e) => {
                            updateItemRow(index, { quantity: e.target.value });
                            form.clear(`${row.key}.quantity`);
                          }}
                          {...pricing.quantityPricing(row.catalogItemId, (unitPrice) => updateItemRow(index, lookedUp(unitPrice)))}
                          aria-required="true"
                          {...invalid(`${row.key}.quantity`)}
                        />
                      </Field>
                      <Field name={`${row.key}.unitPrice`}>
                        <FieldLabel htmlFor={`${uid}-sale-line-price-${row.key}`} required>
                          {t("Unit price")}
                        </FieldLabel>
                        <MoneyInput
                          id={`${uid}-sale-line-price-${row.key}`}
                          currencyCode={saleCurrency}
                          value={row.unitPrice}
                          onChange={(e) => {
                            updateItemRow(index, { unitPrice: e.target.value });
                            form.clear(`${row.key}.unitPrice`);
                          }}
                          aria-required="true"
                          {...invalid(`${row.key}.unitPrice`)}
                        />
                      </Field>
                      <Field name={`${row.key}.discountAmount`}>
                        <FieldLabel htmlFor={`${uid}-sale-line-discount-${row.key}`}>{t("Discount")}</FieldLabel>
                        <MoneyInput
                          id={`${uid}-sale-line-discount-${row.key}`}
                          currencyCode={saleCurrency}
                          value={row.discountAmount}
                          onChange={(e) => {
                            updateItemRow(index, { discountAmount: e.target.value });
                            form.clear(`${row.key}.discountAmount`);
                          }}
                          {...invalid(`${row.key}.discountAmount`)}
                        />
                      </Field>
                      <LineItemTotal>{formatMoney(lineTotal, saleCurrency)}</LineItemTotal>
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
                        <Figure>{formatMoney(lineTax, saleCurrency)}</Figure>
                      </span>
                    </div>

                    <CollapsibleRegion open={row.showMore}>
                      <FieldRow id={moreId}>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-sale-line-tax-group-${row.key}`}>{t("Tax group")}</FieldLabel>
                          <TaxGroupPicker
                            id={`${uid}-sale-line-tax-group-${row.key}`}
                            value={row.taxGroupId}
                            onChange={(taxGroupId) => updateItemRow(index, { taxGroupId })}
                            inheritLabel={labelValue(t("Automatic"), groupLabel(automaticTaxGroup(row)))}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-sale-line-notes-${row.key}`}>{t("Item notes")}</FieldLabel>
                          <Input
                            id={`${uid}-sale-line-notes-${row.key}`}
                            value={row.notes}
                            onChange={(e) => updateItemRow(index, { notes: e.target.value })}
                            placeholder={t("Optional line item note")}
                            maxLength={LINE_MAX.notes}
                          />
                        </Field>
                      </FieldRow>
                    </CollapsibleRegion>

                    {!repeats && catalog?.trackingMode === "serial" ? (
                      <SerialsField
                        id={`${uid}-sale-line-serials-${row.key}`}
                        value={row.serials}
                        onChange={(serials) => updateItemRow(index, { serials })}
                        hint={t("Leave empty to sell the oldest serials first")}
                      />
                    ) : null}
                    {!repeats && catalog?.trackingMode === "lot" ? (
                      <LotRows
                        id={`${uid}-sale-line-lots-${row.key}`}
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

          <LineItemsFooter
            onAdd={handleAddItem}
            addDisabled={!hasCatalogItems || catalogLoading}
            extra={
              hasCatalogItems ? (
                <ScanField
                  className="w-64"
                  items={scanItems}
                  onScan={handleScan}
                  notFound={(code) => t("No product is sold from a stock item with the barcode {{code}}.", { code })}
                />
              ) : null
            }
          >
            {itemRows.length > 0 ? (
              <DocumentTotals net={pricing.net} tax={pricing.tax} total={saleTotal} currency={saleCurrency} />
            ) : null}
          </LineItemsFooter>
          </fieldset>
        </FieldSection>

        {paid.record ? (
          <FieldSection title={t("Payments")} stacked>
            <PaymentList payments={paid.record.payments} refunds={paid.record.refunds} currency={saleCurrency} />
            <LineItemTotals>
              {cameBack ? <LineItemTotalRow label={t("Returned goods")} value={formatMoney(-sale.returnedAmount, saleCurrency)} /> : null}
              <LineItemTotalRow label={t("Paid")} value={formatMoney(paid.record.paidAmount, saleCurrency)} />
              <LineItemTotalRow total label={t("Remaining")} value={formatMoney(draftBalance, saleCurrency)} />
            </LineItemTotals>
            <LoweredPaymentsWarning record={paid.record} total={due} currency={saleCurrency} />
            {creditWarning}
          </FieldSection>
        ) : (
        <FieldSection title={t("Payment")}>
          <FieldRow>
            <Field>
              <FieldLabel>{t("Payment method")}</FieldLabel>
              <Select value={paymentMethod} onValueChange={(value) => setPaymentMethod(value as PaymentMethod)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={PAYMENT_METHOD.options()} />
                </SelectContent>
              </Select>
            </Field>

            {/* Each sale it makes is unpaid. */}
            {repeats ? null : (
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
              {creditWarning}
            </Field>
            )}

            {!repeats && paymentStatus === "partial" ? (
              <Field>
                <FieldLabel htmlFor={`${uid}-sale-paid-amount`}>{t("Amount paid so far")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-sale-paid-amount`}
                  currencyCode={saleCurrency}
                  inputMode="decimal"
                  value={paidAmountInput}
                  onChange={(e) => setPaidAmountInput(e.target.value)}
                />
              </Field>
            ) : null}
          </FieldRow>
          {repeats ? <FieldHint>{t("Each sale is created unpaid. Record its payment when it arrives.")}</FieldHint> : null}
        </FieldSection>
        )}

        <NotesSection value={notes} onChange={setNotes} placeholder={t("Optional notes visible in reports")} />

        <FormDialogFooter cancel="Cancel" busy={loading}>
          <SaveButton isNew={isNew} onClick={() => void handleSave()} loading={loading}>
            {dialogWording(kind, isNew).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default CustomerSaleDialog;

function createDraftItem(): DraftSaleItem {
  return {
    catalogItemId: "",
    quantity: "1",
    unitPrice: "",
    discountAmount: "0",
    taxGroupId: "",
    notes: "",
    serials: "",
    lots: [],
    showMore: false,
  };
}
