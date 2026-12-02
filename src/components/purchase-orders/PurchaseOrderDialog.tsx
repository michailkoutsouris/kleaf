import { useState, useEffect, useMemo, useRef } from "react";
import SupplierDialog from "@/components/suppliers/SupplierDialog";
import InventoryItemDialog from "@/components/inventory/InventoryItemDialog";
import {
  ExpenseActionsDialog,
  billFromOrder,
} from "@/components/bills/ExpenseActionsDialog";
import { LocationSelect } from "@/components/locations/LocationSelect";
import { LocationDialog } from "@/components/locations/LocationDialog";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { Button } from "@/components/ui/button";
import { CurrencySelect } from "@/components/ui/currency-select";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { SearchField } from "@/components/ui/search-field";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { DataTableErrorState } from "@/components/ui/data-table-state";
import {
  LineItemActions,
  LineItemFields,
  LineItemFigure,
  LineItemList,
  LineItemRow,
  LineItemTotalRow,
  LineItemTotals,
} from "@/components/ui/line-items";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Plus,
  Trash2,
  SlidersHorizontal,
  Wallet,
  X,
  Save,
} from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { measureAsync } from "@/lib/performanceMarks";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  savePurchaseOrder,
  getPurchaseOrderById,
  type PurchaseOrder,
  type PurchaseOrderItem,
  type PurchaseOrderStatus,
  type InventorySupplier,
  type InventoryItem,
  type InventoryCategory,
} from "@/lib/storage";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { roundMoney } from "@/shared/tax-engine";
import { sanitizeText } from "@/lib/sanitize";
import { purchaseOrderSchema, validateInput } from "@/lib/validation";
import { formatMoney } from "@/shared/currency";
import { businessToday } from "@/lib/formats";


interface PurchaseOrderDialogProps {
  open: boolean;
  onClose: () => void;
  order?: PurchaseOrder;
  suppliers: InventorySupplier[];
  inventoryItems: InventoryItem[];
  categories?: InventoryCategory[];
  onUpdate: () => void;
}

interface OrderLineItem extends PurchaseOrderItem {
  tempId?: string;
}

type PurchaseOrderPaymentStatus = "unpaid" | "partial" | "paid";

const PurchaseOrderDialog = ({
  open,
  onClose,
  order,
  suppliers,
  inventoryItems,
  categories = [],
  onUpdate,
}: PurchaseOrderDialogProps) => {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const { settings: taxSettings, pricesIncludeTax, groupLabel, lineTaxes } = useTaxSettings();
  const [isLoading, setIsLoading] = useState(false);
  // An order being edited shows its skeleton until its saved values are in the
  // form, so the fields never mount on the previous record's (or empty) state.
  const [loadedOrderId, setLoadedOrderId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const isFetchingOrder = Boolean(order) && loadedOrderId !== order?.id && !loadFailed;
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<{ supplier?: string; items?: string }>({});
  const clearError = (field: "supplier" | "items") =>
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  const formRef = useRef<HTMLDivElement>(null);
  // Lines whose tax group is open.
  const [openLines, setOpenLines] = useState<ReadonlySet<string>>(new Set());
  const toggleLine = (lineId: string) =>
    setOpenLines((current) => {
      const next = new Set(current);
      if (!next.delete(lineId)) next.add(lineId);
      return next;
    });

  // Form state
  const [supplierId, setSupplierId] = useState<string>("");
  // Suppliers created via the sidecar quick-add, merged into the dropdown.
  const [extraSuppliers, setExtraSuppliers] = useState<InventorySupplier[]>([]);
  const allSuppliers = useMemo(
    () => [
      ...suppliers,
      ...extraSuppliers.filter((e) => !suppliers.some((s) => s.id === e.id)),
    ],
    [suppliers, extraSuppliers],
  );
  // Inventory items created via the sidecar quick-add, merged into the picker.
  const [extraItems, setExtraItems] = useState<InventoryItem[]>([]);
  const allInventoryItems = useMemo(
    () => [
      ...inventoryItems,
      ...extraItems.filter((e) => !inventoryItems.some((i) => i.id === e.id)),
    ],
    [inventoryItems, extraItems],
  );
  const [orderDate, setOrderDate] = useState<string>(
    businessToday()
  );
  const [expectedDate, setExpectedDate] = useState<string>("");
  // Order status is never edited here — new orders start as "draft" and change
  // state only through the actions dialog. We keep the current value so an edit
  // save preserves it.
  const [status, setStatus] = useState<PurchaseOrderStatus>("draft");
  const [currency, setCurrency] = useState<string | null>(null);
  const [shippingCost, setShippingCost] = useState<string>("0");
  const [discountAmount, setDiscountAmount] = useState<string>("0");
  const [paymentMethod, setPaymentMethod] = useState<string>("");
  // Preserved across saves; payment is managed via "Manage payment".
  const [paymentStatus, setPaymentStatus] =
    useState<PurchaseOrderPaymentStatus>("unpaid");
  const [shippingAddress, setShippingAddress] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [internalNotes, setInternalNotes] = useState<string>("");
  const [locationId, setLocationId] = useState<string>("");
  const [items, setItems] = useState<OrderLineItem[]>([]);

  // Item search
  const [itemSearchQuery, setItemSearchQuery] = useState("");

  const isEditing = !!order;
  const isReadOnly =
    order && ["received", "cancelled", "closed"].includes(order.status);
  const isEditingItemlessOrder =
    Boolean(order) && (order.itemCount ?? 0) === 0 && items.length === 0;

  // Fetch full order details when editing
  useEffect(() => {
    let cancelled = false;
    const fetchOrderDetails = async () => {
      if (order?.id && open) {
        setLoadFailed(false);
        try {
          const fullOrder = await getPurchaseOrderById(order.id);
          if (cancelled) return;
          if (!fullOrder) {
            setLoadFailed(true);
          } else {
            setSupplierId(String(fullOrder.supplierId));
            setOrderDate(fullOrder.orderDate);
            setExpectedDate(fullOrder.expectedDate || "");
            setStatus(fullOrder.status);
            setCurrency(fullOrder.currency || organizationCurrency);
            setShippingCost(String(fullOrder.shippingCost || 0));
            setDiscountAmount(String(fullOrder.discountAmount || 0));
            setPaymentMethod(fullOrder.paymentMethod || "");
            setPaymentStatus(
              (fullOrder.paymentStatus as PurchaseOrderPaymentStatus) ||
                "unpaid"
            );
            setShippingAddress(fullOrder.shippingAddress || "");
            setNotes(fullOrder.notes || "");
            setInternalNotes(fullOrder.internalNotes || "");
            setLocationId(fullOrder.locationId ?? "");
            setItems(
              (fullOrder.items || []).map((item, idx) => ({
                ...item,
                tempId: `existing-${idx}`,
              }))
            );
            // A line with its own tax group opens on it.
            setOpenLines(
              new Set((fullOrder.items || []).flatMap((item, idx) => (item.taxGroupId ? [`existing-${idx}`] : []))),
            );
            setLoadedOrderId(order.id);
          }
        } catch (error) {
          console.error("Error fetching order details:", error);
          if (!cancelled) setLoadFailed(true);
        }
      }
    };

    setErrors({});
    setOpenLines(new Set());
    setItemSearchQuery("");
    if (!open) {
      // The next opening reads the order again and starts from its skeleton.
      setLoadedOrderId(null);
      setLoadFailed(false);
    } else {
      if (order) {
        fetchOrderDetails();
      } else {
        // Reset form for new order
        setSupplierId("");
        setOrderDate(businessToday());
        setExpectedDate("");
        setStatus("draft");
        setCurrency(organizationCurrency);
        setShippingCost("0");
        setDiscountAmount("0");
        setPaymentMethod("");
        setPaymentStatus("unpaid");
        setShippingAddress("");
        setNotes("");
        setInternalNotes("");
        setLocationId("");
        setItems([]);
      }
    }
    return () => {
      cancelled = true;
    };
  }, [order, open, organizationCurrency, loadAttempt]);

  const formatCurrency = (amount: number) => {
    return formatMoney(amount, currency || organizationCurrency);
  };

  // Filter items by search and not already added
  const availableItems = useMemo(() => {
    const addedItemIds = new Set(items.map((i) => i.itemId));
    let filtered = allInventoryItems.filter(
      (item) => !addedItemIds.has(item.id),
    );

    if (itemSearchQuery) {
      const query = itemSearchQuery.toLowerCase();
      filtered = filtered.filter(
        (item) =>
          item.name.toLowerCase().includes(query) ||
          item.sku?.toLowerCase().includes(query)
      );
    }

    return filtered.slice(0, 20); // Limit results
  }, [allInventoryItems, items, itemSearchQuery]);

  const handleAddItem = (inventoryItem: InventoryItem) => {
    const newItem: OrderLineItem = {
      tempId: `new-${Date.now()}`,
      itemId: inventoryItem.id,
      itemName: inventoryItem.name,
      sku: inventoryItem.sku,
      quantityOrdered: 1,
      quantityReceived: 0,
      unitPrice: inventoryItem.costPrice || 0,
      discountPercent: 0,
      taxGroupId: null,
    };
    setItems([...items, newItem]);
    setItemSearchQuery("");
    clearError("items");
  };

  const handleRemoveItem = (tempId: string) => {
    setItems(items.filter((item) => item.tempId !== tempId));
  };

  const handleItemChange = (
    tempId: string,
    field: keyof OrderLineItem,
    value: string | number
  ) => {
    setItems(
      items.map((item) => {
        if (item.tempId !== tempId) return item;
        return { ...item, [field]: value };
      })
    );
  };

  // Each line through the tax engine as the local service saves it: its own
  // group, else the stock item's, else the business default; its price follows the business default basis.
  const itemTaxGroup = (itemId: string | undefined) => allInventoryItems.find((i) => i.id === itemId)?.taxGroupId ?? null;
  const taxedLines = items.map((item) =>
    lineTaxes(
      (Number(item.quantityOrdered) || 0) * (Number(item.unitPrice) || 0) * (1 - (Number(item.discountPercent) || 0) / 100),
      pricesIncludeTax,
      item.taxGroupId,
      itemTaxGroup(item.itemId),
    ),
  );
  // Totals are the sums of the rounded lines.
  const subtotal = isEditingItemlessOrder
    ? Number(order?.subtotal ?? 0)
    : roundMoney(taxedLines.reduce((sum, line) => sum + line.net, 0));
  const taxAmount = isEditingItemlessOrder
    ? Number(order?.taxAmount ?? 0)
    : roundMoney(taxedLines.reduce((sum, line) => sum + line.tax, 0));
  const linesGross = roundMoney(taxedLines.reduce((sum, line) => sum + line.gross, 0));

  const total = useMemo(() => {
    if (isEditingItemlessOrder) {
      return Number(order?.total ?? 0);
    }

    const shipping = Number(shippingCost) || 0;
    const discount = Number(discountAmount) || 0;
    return roundMoney(linesGross + shipping - discount);
  }, [discountAmount, isEditingItemlessOrder, order?.total, shippingCost, linesGross]);

  const handleSubmit = async () => {
    // Each reason goes under its field; focus lands on the first one.
    const refused = {
      supplier: supplierId ? undefined : t("Please select a supplier"),
      items: items.length === 0 && !isEditingItemlessOrder ? t("Please add at least one item") : undefined,
    };
    setErrors(refused);
    if (refused.supplier || refused.items) {
      formRef.current
        ?.querySelector<HTMLElement>(refused.supplier ? "#supplier" : "#purchase-order-item-search")
        ?.focus();
      return;
    }

    setIsLoading(true);
    try {
      if (isEditingItemlessOrder) {
        const orderData: Partial<PurchaseOrder> & { items: PurchaseOrderItem[] } = {
          id: order?.id,
          supplierId,
          orderDate,
          expectedDate: expectedDate || undefined,
          shippingCost: Number(shippingCost) || 0,
          discountAmount: Number(discountAmount) || 0,
          currency: sanitizeText(currency ?? "", 10) || organizationCurrency,
          paymentMethod: sanitizeText(paymentMethod, 50) || undefined,
          // Preserve the existing payment status; payment is managed on Expenses.
          paymentStatus,
          shippingAddress: sanitizeText(shippingAddress, 1000) || undefined,
          notes: sanitizeText(notes, 2000) || undefined,
          internalNotes: sanitizeText(internalNotes, 2000) || undefined,
          locationId: locationId || undefined,
          items: [],
        };

        await measureAsync("purchase-orders.save", () =>
          savePurchaseOrder(orderData),
        );
        toast({
          title: t("Changes saved"),
          description: t("Purchase order saved successfully"),
          actions: [toastLinks.orders()],
        });
        onUpdate();
        onClose();
        return;
      }

      const validation = validateInput(purchaseOrderSchema, {
        supplierId,
        orderDate,
        expectedDate: expectedDate || undefined,
        shippingCost: Number(shippingCost) || 0,
        discountAmount: Number(discountAmount) || 0,
        currency: sanitizeText(currency ?? "", 10) || organizationCurrency,
        paymentMethod: sanitizeText(paymentMethod, 50) || undefined,
        paymentStatus,
        shippingAddress: sanitizeText(shippingAddress, 1000) || undefined,
        notes: sanitizeText(notes, 2000) || undefined,
        internalNotes: sanitizeText(internalNotes, 2000) || undefined,
        items: items.map((item) => ({
          itemId: item.itemId,
          description: sanitizeText(item.description || "", 500) || undefined,
          quantityOrdered: Number(item.quantityOrdered) || 0,
          unitPrice: Number(item.unitPrice) || 0,
          discountPercent: Number(item.discountPercent) || 0,
          taxGroupId: item.taxGroupId || undefined,
          notes: sanitizeText(item.notes || "", 500) || undefined,
        })),
      });

      if (!validation.success) {
        toast({
          title: t("Validation error"),
          description: validation.error || t("Please review purchase order details"),
          variant: "destructive",
        });
        return;
      }

      const orderData: Partial<PurchaseOrder> & { items: PurchaseOrderItem[] } =
        {
          supplierId: validation.data.supplierId,
          orderDate: validation.data.orderDate,
          expectedDate: validation.data.expectedDate,
          shippingCost: validation.data.shippingCost,
          discountAmount: validation.data.discountAmount,
          currency: validation.data.currency,
          paymentMethod: validation.data.paymentMethod,
          paymentStatus: validation.data.paymentStatus,
          shippingAddress: validation.data.shippingAddress,
          notes: validation.data.notes,
          internalNotes: validation.data.internalNotes,
          locationId: locationId || undefined,
          items: validation.data.items.map((item) => ({
            itemId: item.itemId,
            description: item.description,
            quantity: item.quantityOrdered,
            quantityOrdered: item.quantityOrdered,
            unitPrice: item.unitPrice,
            discountPercent: item.discountPercent,
            taxGroupId: item.taxGroupId,
            notes: item.notes,
          })),
        };

      if (isEditing && order) {
        orderData.id = order.id;
        // Preserve the current status — it changes only via the actions dialog.
        orderData.status = status;
      }

      await measureAsync("purchase-orders.save", () =>
        savePurchaseOrder(orderData),
      );

      toast({
        title: t("Changes saved"),
        description: isEditing
          ? t("Purchase order updated successfully")
          : t("Purchase order created successfully"),
          actions: [toastLinks.orders()],
      });

      onUpdate();
      onClose();
    } catch (error) {
      console.error("Error saving purchase order:", error);
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to save purchase order. Please try again."),
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSupplierCreated = (created?: InventorySupplier) => {
    if (!created) return;
    setExtraSuppliers((prev) =>
      prev.some((s) => s.id === created.id) ? prev : [...prev, created],
    );
    setSupplierId(String(created.id));
    clearError("supplier");
  };

  const handleInventoryItemCreated = (created?: InventoryItem) => {
    if (!created) return;
    setExtraItems((prev) =>
      prev.some((i) => i.id === created.id) ? prev : [...prev, created],
    );
    // Auto-select into the open order as a new line item.
    handleAddItem(created);
  };

  const sidecarActions: SidecarAction[] = [
    // Payment lives in its own pane — offered only for an already-saved order.
    ...(order
      ? [
          {
            id: "payment",
            label: t("Manage payment"),
            icon: Wallet,
            render: ({ close }) => (
              <ExpenseActionsDialog
                open
                onClose={close}
                bill={billFromOrder(order)}
                onSaved={({ status }) => {
                  setPaymentStatus(
                    status === "partially_paid" ? "partial" : status,
                  );
                  onUpdate();
                }}
              />
            ),
          } as SidecarAction,
        ]
      : []),
    {
      id: "supplier",
      label: t("New supplier"),
      icon: OPERATION_MODULE_ICONS["suppliers-orders"],
      render: ({ close }) => (
        <SupplierDialog open onClose={close} onUpdate={handleSupplierCreated} />
      ),
    },
    {
      id: "inventory-item",
      label: t("New inventory item"),
      icon: OPERATION_MODULE_ICONS["inventory"],
      render: ({ close }) => (
        <InventoryItemDialog
          open
          onClose={close}
          categories={categories}
          onUpdate={handleInventoryItemCreated}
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

  const supplierError = errors.supplier;
  const itemsError = errors.items;
  const currencyCode = currency || organizationCurrency;

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        contentClassName="max-w-4xl"
        title={
          isEditing
            ? isReadOnly
              ? t("View Purchase Order")
              : t("Edit Purchase Order")
            : t("New Purchase Order")
        }
      >
        {/* Not a <form>: the supplier options load after the dialog opens, and
            a form's native mirror of the select would reset the saved value. */}
        {loadFailed ? (
          <DataTableErrorState onRetry={() => setLoadAttempt((attempt) => attempt + 1)} />
        ) : isFetchingOrder ? (
          <SkeletonRegion className="space-y-5 py-2">
            <div aria-hidden="true" className="grid gap-4 md:grid-cols-2">
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
              <Skeleton className="h-8" />
            </div>
            <Skeleton aria-hidden="true" className="h-28" />
          </SkeletonRegion>
        ) : (
          <div ref={formRef}>
            <FieldSection title={t("Order")}>
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="supplier">
                    {t("Supplier")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Select
                    value={supplierId}
                    onValueChange={(value) => {
                      setSupplierId(value);
                      clearError("supplier");
                    }}
                    disabled={isReadOnly}
                  >
                    <SelectTrigger
                      id="supplier"
                      aria-required="true"
                      aria-invalid={supplierError ? true : undefined}
                      aria-describedby={supplierError ? "supplier-error" : undefined}
                    >
                      <SelectValue placeholder={t("Select supplier")} />
                    </SelectTrigger>
                    <SelectContent>
                      {allSuppliers.map((supplier) => (
                        <SelectItem key={supplier.id} value={String(supplier.id)}>
                          {supplier.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {supplierError && <FieldError id="supplier-error">{supplierError}</FieldError>}
                </Field>

                <LocationSelect
                  value={locationId}
                  onChange={setLocationId}
                  id="purchase-order-location"
                  label={t("Delivery location")}
                  disabled={isReadOnly}
                  showQuickAdd={false}
                />

                <DatePickerField
                  label={t("Order Date")}
                  required
                  valueType="string"
                  value={orderDate}
                  onChange={setOrderDate}
                  disabled={isReadOnly}
                />

                <DatePickerField
                  label={t("Expected Delivery")}
                  valueType="string"
                  value={expectedDate}
                  onChange={setExpectedDate}
                  disabled={isReadOnly}
                />
              </div>
            </FieldSection>

            {/* One column: a line needs the dialog's whole width. */}
            <FieldSection title={t("Items")} className="md:grid-cols-1">
              {!isReadOnly ? (
                <div className="grid gap-2">
                  <SearchField
                    id="purchase-order-item-search"
                    placeholder={t("Search inventory items...")}
                    value={itemSearchQuery}
                    onChange={(e) => setItemSearchQuery(e.target.value)}
                    onClear={() => setItemSearchQuery("")}
                    clearLabel={t("Clear search")}
                    aria-invalid={itemsError ? true : undefined}
                    aria-describedby={itemsError ? "purchase-order-items-error" : undefined}
                  />
                  {availableItems.length > 0 ? (
                    <div className="rounded-lg border border-border">
                      {!itemSearchQuery && (
                        <p className="px-3 pt-2 text-xs text-muted-foreground">
                          {t("Browse inventory items, or type to filter")}
                        </p>
                      )}
                      <ScrollArea className="max-h-40">
                        <div className="grid gap-0.5 p-1">
                          {availableItems.map((item) => (
                            <Button
                              key={item.id}
                              type="button"
                              variant="ghost"
                              className="h-auto w-full justify-between gap-3 px-2 py-1.5 text-left"
                              onClick={() => handleAddItem(item)}
                            >
                              <span className="flex min-w-0 items-baseline gap-2">
                                <span className="truncate font-medium">{item.name}</span>
                                <span className="shrink-0 font-mono text-xs text-muted-foreground">{item.sku}</span>
                              </span>
                              <span className="flex shrink-0 items-center gap-2 font-mono text-xs tabular-nums text-muted-foreground">
                                {formatCurrency(item.costPrice)}
                                <Plus />
                              </span>
                            </Button>
                          ))}
                        </div>
                      </ScrollArea>
                    </div>
                  ) : (
                    <p className="text-[0.8125rem] text-muted-foreground">
                      {itemSearchQuery
                        ? t("No inventory items found matching your search.")
                        : t("No inventory items available. Add an inventory item first.")}
                    </p>
                  )}
                </div>
              ) : null}
              {itemsError && <FieldError id="purchase-order-items-error">{itemsError}</FieldError>}

              {items.length > 0 ? (
                <LineItemList>
                  {items.map((item, index) => {
                    const lineId = item.tempId!;
                    const moreId = `po-line-more-${lineId}`;
                    const showMore = openLines.has(lineId);
                    return (
                      <LineItemRow key={lineId}>
                        <LineItemFields>
                          <div className="min-w-0 md:pt-[1.4375rem]">
                            <p className="truncate text-[0.8125rem] font-medium leading-[var(--control-h)]">
                              {item.itemName}
                            </p>
                          </div>
                          <Field>
                            <FieldLabel htmlFor={`po-line-qty-${lineId}`}>{t("Qty")}</FieldLabel>
                            <Input
                              id={`po-line-qty-${lineId}`}
                              type="number"
                              min="1"
                              max="99999999.99"
                              step="1"
                              value={item.quantityOrdered}
                              onChange={(e) => handleItemChange(lineId, "quantityOrdered", Number(e.target.value))}
                              disabled={isReadOnly}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor={`po-line-price-${lineId}`}>{t("Unit cost")}</FieldLabel>
                            <MoneyInput
                              id={`po-line-price-${lineId}`}
                              currencyCode={currency}
                              min="0"
                              max="99999999.99"
                              step="0.01"
                              value={item.unitPrice}
                              onChange={(e) => handleItemChange(lineId, "unitPrice", e.target.value)}
                              disabled={isReadOnly}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor={`po-line-discount-${lineId}`}>{t("Discount %")}</FieldLabel>
                            <Input
                              id={`po-line-discount-${lineId}`}
                              type="number"
                              min="0"
                              max="100"
                              step="1"
                              value={item.discountPercent || 0}
                              onChange={(e) => handleItemChange(lineId, "discountPercent", Number(e.target.value))}
                              disabled={isReadOnly}
                            />
                          </Field>
                          <Field>
                            <FieldLabel className="ml-auto">{t("Line total")}</FieldLabel>
                            <LineItemFigure>{formatCurrency(taxedLines[index].gross)}</LineItemFigure>
                          </Field>
                          <LineItemActions>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t("Tax group")}
                              aria-expanded={showMore}
                              aria-controls={moreId}
                              data-state={showMore ? "on" : "off"}
                              onClick={() => toggleLine(lineId)}
                            >
                              <SlidersHorizontal />
                            </Button>
                            {!isReadOnly && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                className="korvin-dialog-danger-action"
                                onClick={() => handleRemoveItem(lineId)}
                                aria-label={t("Remove item")}
                              >
                                <Trash2 />
                              </Button>
                            )}
                          </LineItemActions>
                        </LineItemFields>

                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          <span className="min-w-0 truncate font-mono">{item.sku}</span>
                          {/* What the line is taxed with shows without opening it. */}
                          <span className="flex shrink-0 items-baseline gap-1.5">
                            <span>{groupLabel(item.taxGroupId || itemTaxGroup(item.itemId) || taxSettings.defaultTaxGroup || null)} ·</span>
                            <span>{t("Tax")}</span>
                            <span className="font-mono tabular-nums">{formatCurrency(taxedLines[index].tax)}</span>
                          </span>
                        </div>

                        <CollapsibleRegion open={showMore}>
                          <div id={moreId} className="grid gap-3 md:grid-cols-2">
                            <Field>
                              <FieldLabel htmlFor={`po-line-tax-group-${lineId}`}>{t("Tax group")}</FieldLabel>
                              <TaxGroupSelect
                                id={`po-line-tax-group-${lineId}`}
                                value={item.taxGroupId ?? ""}
                                onChange={(taxGroupId) => handleItemChange(lineId, "taxGroupId", taxGroupId)}
                                inheritLabel={`${t("Automatic")}: ${groupLabel(itemTaxGroup(item.itemId) ?? taxSettings.defaultTaxGroup ?? null)}`}
                                disabled={isReadOnly}
                              />
                            </Field>
                          </div>
                        </CollapsibleRegion>
                      </LineItemRow>
                    );
                  })}
                </LineItemList>
              ) : isReadOnly || isEditingItemlessOrder ? (
                <p className="text-[0.8125rem] text-muted-foreground">{t("No items on this order.")}</p>
              ) : null}

              <LineItemTotals>
                <LineItemTotalRow label={t("Subtotal")} value={formatCurrency(subtotal)} />
                <LineItemTotalRow label={t("Tax")} value={formatCurrency(taxAmount)} />
                {Number(shippingCost) ? (
                  <LineItemTotalRow label={t("Shipping")} value={formatCurrency(Number(shippingCost))} />
                ) : null}
                {Number(discountAmount) ? (
                  <LineItemTotalRow label={t("Discount")} value={`-${formatCurrency(Number(discountAmount))}`} />
                ) : null}
                <LineItemTotalRow total label={t("Total")} value={formatCurrency(total)} />
              </LineItemTotals>
            </FieldSection>

            <FieldSection title={t("Costs")}>
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="shippingCost">{t("Shipping Cost")}</FieldLabel>
                  <MoneyInput
                    id="shippingCost"
                    currencyCode={currency}
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    value={shippingCost}
                    onChange={(e) => setShippingCost(e.target.value)}
                    containerClassName="w-full"
                    disabled={isReadOnly}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="discountAmount">{t("Order Discount")}</FieldLabel>
                  <MoneyInput
                    id="discountAmount"
                    currencyCode={currency}
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    containerClassName="w-full"
                    disabled={isReadOnly}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="currency">{t("Currency")}</FieldLabel>
                  <CurrencySelect
                    id="currency"
                    value={currencyCode}
                    onValueChange={setCurrency}
                    disabled={isReadOnly}
                  />
                </Field>
              </div>
            </FieldSection>

            <FieldSection title={t("Notes")}>
              <Field>
                <FieldLabel htmlFor="notes">{t("Notes")}</FieldLabel>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("Notes visible to supplier")}
                  maxLength={2000}
                  rows={2}
                  disabled={isReadOnly}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="internalNotes">{t("Internal Notes")}</FieldLabel>
                <Textarea
                  id="internalNotes"
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  placeholder={t("Internal notes (not visible to supplier)")}
                  maxLength={2000}
                  rows={2}
                  disabled={isReadOnly}
                />
              </Field>
            </FieldSection>
          </div>
        )}

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isLoading}>
            <X />
            {isReadOnly ? t("Close") : t("Cancel")}
          </Button>
          {!isReadOnly && (
            <Button type="button" onClick={handleSubmit} loading={isLoading} disabled={isFetchingOrder || loadFailed}>
              {isEditing ? <Save /> : <Plus />}
              {isEditing ? t("Update Purchase Order") : t("Add Purchase Order")}
            </Button>
          )}
        </FormDialogFooter>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default PurchaseOrderDialog;
