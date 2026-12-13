import { useEffect, useRef, useState, useMemo, useId } from "react";
import { useLineRows } from "@/hooks/use-line-rows";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useSupplierPicker } from "@/features/suppliers/supplier-picker";
import { inventoryPickerItem } from "@/features/inventory/inventory-picker";
import { inventoryItemQuickAdd } from "@/features/inventory/inventory-quick-add";
import {
  paymentSidecarAction,
  usePaymentActions,
  billFromOrder,
} from "./OrderPayment";
import { useLocationPicker } from "@/features/locations/location-picker";
import { EntityPicker, useAddedRecords } from "@/components/ui/entity-picker";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { CurrencyPicker } from "@/components/ui/currency-picker";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { NumberInput } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { ProductPicker } from "@/components/ui/product-picker";
import {
  Field,
  FieldError,
  FieldHint,
  FieldLabel,
  FieldRow,
  FieldSection,
  NotesSection,
} from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import {
  DocumentTotals,
  LineItemActions,
  LineItemFields,
  LineItemList,
  LineItemRow,
  LineItemTotal,
} from "@/components/ui/line-items";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { TrashIcon, SlidersHorizontalIcon } from "@/components/ui/phosphor-icons";
import { labelValue, t } from "@/lib/i18n";
import {
  savePurchaseOrder,
  type PurchaseOrder,
  type PurchaseOrderItem,
  type PurchaseOrderLineDraft,
} from "./purchase-orders-storage";
import type { InventoryItem } from "@/features/inventory/inventory-storage";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { roundMoney, QUANTITY_INPUT } from "@/shared/rounding";
import { maxLengths } from "@/lib/validation";
import { purchaseOrderSchema } from "./form-schemas";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { businessToday, formatMoney } from "@/lib/formats";
import { ErrorState, EmptyLine } from "@/components/ui/state";
import { Figure, Code } from "@/components/ui/figure";
import {
  DEFAULT_BILL_PAYMENT_STATUS,
  DEFAULT_PURCHASE_ORDER_STATUS,
  CLOSED_PURCHASE_ORDER_STATUSES,
  type PaymentStatus,
  type PurchaseOrderStatus,
} from "@/shared/vocabularies";
import { useSave } from "@/hooks/use-save";
import { percentLineAmount } from "@/shared/tax-engine";
import { recordSavedToast } from "@/lib/record-toasts";
import { PercentInput } from "@/components/ui/percent-input";
import { dialogWording } from "@/lib/record-wording";
import { FIELD_LABELS } from "@/shared/field-labels";


const MAX = maxLengths(purchaseOrderSchema);

interface PurchaseOrderDialogProps {
  open: boolean;
  onClose: () => void;
  order?: PurchaseOrder;
  onSaved?: () => void;
}

/** A line on the form: what is saved, plus what the row shows. */
type OrderLineItem = Omit<PurchaseOrderLineDraft, "unitPrice"> & {
  /** As typed while it is edited (a number from the order or the picked item). */
  unitPrice: number | string;
} &
  Partial<Pick<PurchaseOrderItem, "itemName" | "sku" | "quantityReceived">> & {
    /** The line's tax group is shown (it opens on a line that has its own). */
    showMore?: boolean;
  };

// Lines are added by picking an item, so an order has no blank line to fill.
const noBlankLine = (): OrderLineItem => {
  throw new Error("A purchase order line comes from a picked item");
};


const PurchaseOrderDialog = ({
  open,
  onClose,
  order,
  onSaved,
}: PurchaseOrderDialogProps) => {
  const { timeZone } = useBusiness();
  const uid = useId();
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const form = useFormErrors<"supplierId" | "items">();
  const { fields, errors } = form;
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const { settings: taxSettings, pricesIncludeTax, groupLabel, lineTaxes } = useTaxSettings();
  const { saving: isLoading, save, conflictDialog } = useSave();
  // An order being edited shows its skeleton until its saved values are in the
  // form, so the fields never mount on the previous record's (or empty) state.
  const orderQuery = useRpcQuery(
    api.purchaseOrders.getPurchaseOrder,
    { id: order?.id ?? "" },
    { enabled: open && Boolean(order) },
  );
  const fullOrder = order ? orderQuery.data : undefined;
  const loadFailed = Boolean(order) && (orderQuery.isError || orderQuery.data === null);
  const isFetchingOrder = Boolean(order) && !fullOrder && !loadFailed;

  const [supplierId, setSupplierId] = useState<string>("");
  const supplier = useSupplierPicker({
    value: supplierId,
    onChange: (id) => {
      setSupplierId(id);
      form.clear("supplierId");
    },
  });
  const { data: inventoryItems } = useRpcQuery(api.inventory.listInventoryItems, {}, { enabled: open });
  const [allInventoryItems, addInventoryItem] = useAddedRecords(inventoryItems, (item) => item.id);
  const [orderDate, setOrderDate] = useState<string>(
    businessToday(timeZone)
  );
  const [expectedDate, setExpectedDate] = useState<string>("");
  // Order status is never edited here — new orders start as "draft" and change
  // state only through the actions dialog. We keep the current value so an edit
  // save preserves it.
  const [status, setStatus] = useState<PurchaseOrderStatus>(DEFAULT_PURCHASE_ORDER_STATUS);
  const [currency, setCurrency] = useState<string | null>(null);
  const [shippingCost, setShippingCost] = useState<string>("0");
  const [discountAmount, setDiscountAmount] = useState<string>("0");
  // Preserved across saves; payment is managed via "Manage payment".
  const [paymentStatus, setPaymentStatus] =
    useState<PaymentStatus>(DEFAULT_BILL_PAYMENT_STATUS);
  const [notes, setNotes] = useState<string>("");
  const [internalNotes, setInternalNotes] = useState<string>("");
  const [locationId, setLocationId] = useState<string>("");
  const location = useLocationPicker({ value: locationId, onChange: setLocationId });
  const lines = useLineRows(noBlankLine, { keepOne: false });
  const items = lines.rows;

  const isEditing = !!order;
  const isReadOnly =
    order && CLOSED_PURCHASE_ORDER_STATUSES.includes(order.status);
  // Keep track of which order was filled so background refetches (e.g. sidecar payment) never wipe unsaved edits.
  const filledFor = useRef<string | null>(null);
  const [latestVersion, setLatestVersion] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!open) {
      filledFor.current = null;
      return;
    }
    if (!order) {
      if (filledFor.current === "__new__") return;
      filledFor.current = "__new__";
      form.reset();
      setSupplierId("");
      setOrderDate(businessToday(timeZone));
      setExpectedDate("");
      setStatus(DEFAULT_PURCHASE_ORDER_STATUS);
      setCurrency(businessCurrency);
      setShippingCost("0");
      setDiscountAmount("0");
      setPaymentStatus(DEFAULT_BILL_PAYMENT_STATUS);
      setNotes("");
      setInternalNotes("");
      setLocationId("");
      setLatestVersion(undefined);
      lines.reset([]);
      return;
    }
    if (fullOrder && fullOrder.id === order.id) {
      setLatestVersion((current) =>
        current == null || (fullOrder.version ?? 0) > current ? fullOrder.version : current,
      );
      if (filledFor.current === order.id) return;
      filledFor.current = order.id;
      form.reset();
      setSupplierId(fullOrder.supplierId);
      setOrderDate(fullOrder.orderDate);
      setExpectedDate(fullOrder.expectedDate || "");
      setStatus(fullOrder.status ?? DEFAULT_PURCHASE_ORDER_STATUS);
      setCurrency(fullOrder.currency || businessCurrency);
      setShippingCost(String(fullOrder.shippingCost || 0));
      setDiscountAmount(String(fullOrder.discountAmount || 0));
      setPaymentStatus(fullOrder.paymentStatus ?? DEFAULT_BILL_PAYMENT_STATUS);
      setNotes(fullOrder.notes || "");
      setInternalNotes(fullOrder.internalNotes || "");
      setLocationId(fullOrder.locationId ?? "");
      lines.reset((fullOrder.items ?? []).map((item) => ({ ...item, showMore: Boolean(item.taxGroupId) })));
    }
  }, [open, order, fullOrder, businessCurrency, timeZone, form, lines]);

  // An order is in its supplier's currency, else the business currency.
  const formatCurrency = (amount: number) => formatMoney(amount, currency || businessCurrency);

  const availableItems = useMemo(() => {
    const addedItemIds = new Set(items.map((i) => i.itemId));
    return allInventoryItems.filter((item) => !addedItemIds.has(item.id));
  }, [allInventoryItems, items]);

  const handleAddItem = (inventoryItem: InventoryItem) => {
    lines.add({
      itemId: inventoryItem.id,
      itemName: inventoryItem.name,
      sku: inventoryItem.sku,
      quantityOrdered: 1,
      quantityReceived: 0,
      unitPrice: inventoryItem.costPrice || 0,
      discountPercent: 0,
      taxGroupId: null,
    });
    form.clear("items");
  };


  // Each line through the tax engine as the local service saves it: its own
  // group, else the stock item's, else the business default; its price follows the business default basis.
  const orderCurrency = (currency ?? "").trim() || businessCurrency;
  const itemTaxGroup = (itemId: string | undefined) => allInventoryItems.find((i) => i.id === itemId)?.taxGroupId ?? null;
  const taxedLines = items.map((item) =>
    lineTaxes(
      percentLineAmount(item.quantityOrdered || 0, Number(item.unitPrice) || 0, Number(item.discountPercent) || 0, orderCurrency),
      pricesIncludeTax,
      [item.taxGroupId, itemTaxGroup(item.itemId)],
      orderCurrency,
    ),
  );
  // Totals are the sums of the rounded lines.
  const subtotal = roundMoney(taxedLines.reduce((sum, line) => sum + line.net, 0), orderCurrency);
  const taxAmount = roundMoney(taxedLines.reduce((sum, line) => sum + line.tax, 0), orderCurrency);
  const linesGross = roundMoney(taxedLines.reduce((sum, line) => sum + line.gross, 0), orderCurrency);
  const total = roundMoney(linesGross + (Number(shippingCost) || 0) - (Number(discountAmount) || 0), orderCurrency);

  const handleSubmit = async () => {
    const header = {
      supplierId,
      orderDate,
      expectedDate: expectedDate || undefined,
      shippingCost: Number(shippingCost) || 0,
      discountAmount: Number(discountAmount) || 0,
      currency: (currency ?? "").trim() || businessCurrency || "",
      // The order keeps its payment status; payment is managed from its menu.
      paymentStatus,
      notes: notes.trim() || undefined,
      internalNotes: internalNotes.trim() || undefined,
    };

    const data = form.check(purchaseOrderSchema, {
      ...header,
      items: items.map((item) => ({
        itemId: item.itemId,
        description: (item.description || "").trim() || undefined,
        quantityOrdered: item.quantityOrdered || 0,
        unitPrice: Number(item.unitPrice) || 0,
        discountPercent: Number(item.discountPercent) || 0,
        taxGroupId: item.taxGroupId || undefined,
        notes: (item.notes || "").trim() || undefined,
      })),
    });
    if (!data) return;

    const orderData: Parameters<typeof savePurchaseOrder>[0] = {
      supplierId: data.supplierId,
      orderDate: data.orderDate,
      expectedDate: data.expectedDate,
      shippingCost: data.shippingCost,
      discountAmount: data.discountAmount,
      currency: data.currency,
      paymentStatus: data.paymentStatus,
      notes: data.notes,
      internalNotes: data.internalNotes,
      locationId: locationId || undefined,
      items: data.items.map((item, index) => ({
        id: items[index]?.id,
        itemId: item.itemId,
        description: item.description,
        quantityOrdered: item.quantityOrdered,
        unitPrice: item.unitPrice,
        discountPercent: item.discountPercent,
        taxGroupId: item.taxGroupId,
        notes: item.notes,
      })),
      ...(isEditing && order ? { id: order.id, version: latestVersion ?? fullOrder?.version ?? order.version, status } : {}),
    };

    await save(
      async (atVersion) => {
        const saved = await savePurchaseOrder(
          atVersion != null ? { ...orderData, version: atVersion } : orderData,
        );
        recordSavedToast("purchase_order", { isNew: !isEditing, name: saved.id });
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

  const handleInventoryItemCreated = (created?: InventoryItem) => {
    if (!created) return;
    addInventoryItem(created);
    // Auto-select into the open order as a new line item.
    handleAddItem(created);
  };

  const payment = usePaymentActions(order ? billFromOrder(order) : null, ({ status, version }) => {
    setPaymentStatus(status);
    if (version != null) setLatestVersion(version);
    onSaved?.();
  });
  const sidecarActions: SidecarAction[] = [
    // Payment is a menu on its own button — offered only for an already-saved order.
    ...(order ? [paymentSidecarAction(billFromOrder(order), payment)] : []),
    supplier.quickAdd,
    inventoryItemQuickAdd(handleInventoryItemCreated),
    location.quickAdd,
  ];

  const itemsError = errors.items;
  const currencyCode = currency || businessCurrency;

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="4xl"
      title={isReadOnly ? t("View purchase order") : dialogWording("purchase_order", !isEditing).title}
    >
      {loadFailed ? (
        <ErrorState onRetry={() => void orderQuery.refetch()} />
      ) : isFetchingOrder ? (
        <LinesSkeleton controls count={4} />
      ) : (
        <div>
          <FieldSection title={t("Order")}>
            <FieldRow>
              <EntityPicker
                {...supplier.picker}
                id={`${uid}-supplier`}
                name="supplierId"
                label={t("Supplier")}
                required
                error={errors.supplierId}
                disabled={isReadOnly}
              />

              <EntityPicker
                {...location.picker}
                id={`${uid}-purchase-order-location`}
                label={t("Delivery location")}
                required
                disabled={isReadOnly}
              />

              <DatePickerField
                label={t("Order date")}
                required
                value={orderDate}
                onChange={setOrderDate}
                disabled={isReadOnly}
              />

              <DatePickerField
                label={t("Expected delivery")}
                value={expectedDate}
                onChange={setExpectedDate}
                disabled={isReadOnly}
              />
            </FieldRow>
          </FieldSection>

          {/* One column: a line needs the dialog's whole width. */}
          <FieldSection title={t("Items")} stacked>
            {!isReadOnly ? (
              <Field name="items" className="gap-2">
                <ProductPicker
                  id={`${uid}-purchase-order-item-search`}
                  aria-label={t("Add item")}
                  items={availableItems.map((item) => inventoryPickerItem(item, item.costPrice, currency || businessCurrency))}
                  onChange={(id) => {
                    const item = availableItems.find((candidate) => candidate.id === id);
                    if (item) handleAddItem(item);
                  }}
                  disabled={allInventoryItems.length === 0}
                  error={Boolean(itemsError)}
                  aria-describedby={itemsError ? `${uid}-purchase-order-items-error` : undefined}
                />
                {allInventoryItems.length === 0 ? (
                  <FieldHint>{t("No inventory items available. Add an inventory item first.")}</FieldHint>
                ) : null}
              </Field>
            ) : null}
            {itemsError && <FieldError id={`${uid}-purchase-order-items-error`}>{itemsError}</FieldError>}

            {items.length > 0 ? (
              <LineItemList>
                {items.map((item, index) => {
                  const lineId = item.key;
                  const moreId = `${uid}-po-line-more-${lineId}`;
                  const showMore = Boolean(item.showMore);
                  return (
                    <LineItemRow key={lineId}>
                      <LineItemFields>
                        <div className="min-w-0">
                          <p className="truncate text-control font-medium leading-[var(--control-h)]">
                            {item.itemName}
                          </p>
                        </div>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-po-line-qty-${lineId}`}>{t(FIELD_LABELS.quantity)}</FieldLabel>
                          <NumberInput
                            id={`${uid}-po-line-qty-${lineId}`}
                            {...QUANTITY_INPUT}
                            value={item.quantityOrdered}
                            onChange={(e) => lines.update(index, { quantityOrdered: Number(e.target.value) })}
                            disabled={isReadOnly}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-po-line-price-${lineId}`}>{t(FIELD_LABELS.unitCost)}</FieldLabel>
                          <MoneyInput
                            id={`${uid}-po-line-price-${lineId}`}
                            currencyCode={currency}
                            value={item.unitPrice}
                            onChange={(e) => lines.update(index, { unitPrice: e.target.value })}
                            disabled={isReadOnly}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-po-line-discount-${lineId}`}>{t("Discount")}</FieldLabel>
                          <PercentInput
                            id={`${uid}-po-line-discount-${lineId}`}
                            step="1"
                            value={item.discountPercent || 0}
                            onChange={(e) => lines.update(index, { discountPercent: Number(e.target.value) })}
                            disabled={isReadOnly}
                          />
                        </Field>
                        <LineItemTotal>{formatCurrency(taxedLines[index].gross)}</LineItemTotal>
                        <LineItemActions>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("Tax group")}
                            aria-expanded={showMore}
                            aria-controls={moreId}
                            data-state={showMore ? "on" : "off"}
                            onClick={() => lines.update(index, { showMore: !showMore })}
                          >
                            <SlidersHorizontalIcon />
                          </Button>
                          {!isReadOnly && (
                            <Button
                              type="button"
                              variant="danger"
                              size="icon-sm"
                              onClick={() => lines.remove(index)}
                              aria-label={t("Remove item")}
                            >
                              <TrashIcon />
                            </Button>
                          )}
                        </LineItemActions>
                      </LineItemFields>

                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <Code className="min-w-0 truncate">{item.sku}</Code>
                        {/* What the line is taxed with shows without opening it. */}
                        <span className="flex shrink-0 items-baseline gap-1.5">
                          <span>{groupLabel(item.taxGroupId || itemTaxGroup(item.itemId) || taxSettings.defaultTaxGroup || null)} ·</span>
                          <span>{t("Tax")}</span>
                          <Figure>{formatCurrency(taxedLines[index].tax)}</Figure>
                        </span>
                      </div>

                      <CollapsibleRegion open={showMore}>
                        <FieldRow id={moreId}>
                          <Field>
                            <FieldLabel htmlFor={`${uid}-po-line-tax-group-${lineId}`}>{t("Tax group")}</FieldLabel>
                            <TaxGroupPicker
                              id={`${uid}-po-line-tax-group-${lineId}`}
                              value={item.taxGroupId ?? ""}
                              onChange={(taxGroupId) => lines.update(index, { taxGroupId })}
                              inheritLabel={labelValue(t("Automatic"), groupLabel(itemTaxGroup(item.itemId) ?? taxSettings.defaultTaxGroup ?? null))}
                              disabled={isReadOnly}
                            />
                          </Field>
                        </FieldRow>
                      </CollapsibleRegion>
                    </LineItemRow>
                  );
                })}
              </LineItemList>
            ) : isReadOnly ? (
              <EmptyLine>{t("No items on this order.")}</EmptyLine>
            ) : null}

            <DocumentTotals
              net={subtotal}
              discount={Number(discountAmount)}
              shipping={Number(shippingCost)}
              tax={taxAmount}
              total={total}
              currency={currency || businessCurrency}
            />
          </FieldSection>

          <FieldSection title={t("Costs")}>
            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-shippingCost`}>{t("Shipping cost")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-shippingCost`}
                  currencyCode={currency}
                  value={shippingCost}
                  onChange={(e) => setShippingCost(e.target.value)}
                  disabled={isReadOnly}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor={`${uid}-discountAmount`}>{t("Order discount")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-discountAmount`}
                  currencyCode={currency}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  disabled={isReadOnly}
                />
              </Field>

              <CurrencyPicker
                id={`${uid}-currency`}
                label={t("Currency")}
                value={currencyCode ?? undefined}
                onChange={setCurrency}
                disabled={isReadOnly}
              />
            </FieldRow>
          </FieldSection>

          <NotesSection
            value={notes}
            onChange={setNotes}
            placeholder={t("Notes visible to supplier")}
            maxLength={MAX.notes}
            disabled={isReadOnly}
          />
          <NotesSection
            title={t("Internal notes")}
            value={internalNotes}
            onChange={setInternalNotes}
            placeholder={t("Internal notes (not visible to supplier)")}
            maxLength={MAX.internalNotes}
            disabled={isReadOnly}
          />
        </div>
      )}

      <FormDialogFooter cancel={isReadOnly ? "Close" : "Cancel"} busy={isLoading}>
        {!isReadOnly && (
          <SaveButton isNew={!isEditing} onClick={handleSubmit} loading={isLoading} disabled={isFetchingOrder || loadFailed}>
            {dialogWording("purchase_order", !isEditing).save}
          </SaveButton>
        )}
      </FormDialogFooter>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default PurchaseOrderDialog;
