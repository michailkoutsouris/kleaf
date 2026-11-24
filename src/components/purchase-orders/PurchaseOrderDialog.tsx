import { useState, useEffect, useMemo } from "react";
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
import { PricingSummary } from "@/components/ui/pricing-summary";
import { SearchField } from "@/components/ui/search-field";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { EmptyState } from "@/components/ui/state";
import {
  Plus,
  Trash2,
  Package,
  Coins,
  FileText,
  Loader2,
  Wallet,
  X,
  Save,
} from "@/components/ui/phosphor-icons";
import { t, getLanguage } from "@/lib/i18n";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { measureAsync } from "@/lib/performanceMarks";
import { useToast } from "@/hooks/use-toast";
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
import { TabbedFormContent, TabbedFormShell } from "@/components/ui/tabbed-form-shell";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { sanitizeText } from "@/lib/sanitize";
import { purchaseOrderSchema, validateInput } from "@/lib/validation";
import { formatMoney } from "@/shared/currency";

// The VAT rates in use in Greece: mainland (24/13/6), reduced Aegean-island
// rates (17/9/4), and 0% (exempt / intra-community).
const VAT_RATES = [0, 4, 6, 9, 13, 17, 24];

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
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingOrder, setIsFetchingOrder] = useState(false);
  const [activeTab, setActiveTab] = useState("basic");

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
    new Date().toISOString().slice(0, 10)
  );
  const [expectedDate, setExpectedDate] = useState<string>("");
  // Order status is never edited here — new orders start as "draft" and change
  // state only through the actions dialog. We keep the current value so an edit
  // save preserves it.
  const [status, setStatus] = useState<PurchaseOrderStatus>("draft");
  const [currency, setCurrency] = useState<string>("EUR");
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
    const fetchOrderDetails = async () => {
      if (order?.id && open) {
        setIsFetchingOrder(true);
        try {
          const fullOrder = await getPurchaseOrderById(order.id);
          if (fullOrder) {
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
          }
        } catch (error) {
          console.error("Error fetching order details:", error);
        } finally {
          setIsFetchingOrder(false);
        }
      }
    };

    if (open) {
      if (order) {
        fetchOrderDetails();
      } else {
        // Reset form for new order
        setSupplierId("");
        setOrderDate(new Date().toISOString().slice(0, 10));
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
        setActiveTab("basic");
      }
    }
  }, [order, open, organizationCurrency]);

  const formatCurrency = (amount: number) => {
    return formatMoney(amount, currency || organizationCurrency, {
      locale: getLanguage() === "el" ? "el-GR" : "en-US",
    });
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
      taxRate: 24,
      lineTotal: inventoryItem.costPrice || 0,
    };
    setItems([...items, newItem]);
    setItemSearchQuery("");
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

        const updated = { ...item, [field]: value };

        // Recalculate line total
        const qty = Number(updated.quantityOrdered) || 0;
        const price = Number(updated.unitPrice) || 0;
        const discount = Number(updated.discountPercent) || 0;
        const taxRate = Number(updated.taxRate) || 0;

        const baseAmount = qty * price * (1 - discount / 100);
        updated.lineTotal = baseAmount * (1 + taxRate / 100);

        return updated;
      })
    );
  };

  // Calculate totals
  const subtotal = useMemo(() => {
    if (isEditingItemlessOrder) {
      return Number(order?.subtotal ?? 0);
    }

    return items.reduce((sum, item) => {
      const qty = Number(item.quantityOrdered) || 0;
      const price = Number(item.unitPrice) || 0;
      const discount = Number(item.discountPercent) || 0;
      return sum + qty * price * (1 - discount / 100);
    }, 0);
  }, [isEditingItemlessOrder, items, order?.subtotal]);

  const taxAmount = useMemo(() => {
    if (isEditingItemlessOrder) {
      return Number(order?.taxAmount ?? 0);
    }

    return items.reduce((sum, item) => {
      const qty = Number(item.quantityOrdered) || 0;
      const price = Number(item.unitPrice) || 0;
      const discount = Number(item.discountPercent) || 0;
      const taxRate = Number(item.taxRate) || 0;
      const base = qty * price * (1 - discount / 100);
      return sum + base * (taxRate / 100);
    }, 0);
  }, [isEditingItemlessOrder, items, order?.taxAmount]);

  const total = useMemo(() => {
    if (isEditingItemlessOrder) {
      return Number(order?.total ?? 0);
    }

    const shipping = Number(shippingCost) || 0;
    const discount = Number(discountAmount) || 0;
    return subtotal + taxAmount + shipping - discount;
  }, [discountAmount, isEditingItemlessOrder, order?.total, shippingCost, subtotal, taxAmount]);

  const handleSubmit = async () => {
    // Validation
    if (!supplierId) {
      toast({
        title: t("Validation error"),
        description: t("Please select a supplier"),
        variant: "destructive",
      });
      return;
    }

    if (items.length === 0 && !isEditingItemlessOrder) {
      toast({
        title: t("Validation error"),
        description: t("Please add at least one item"),
        variant: "destructive",
      });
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
          currency: sanitizeText(currency, 10) || organizationCurrency,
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
        currency: sanitizeText(currency, 10) || organizationCurrency,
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
          taxRate: Number(item.taxRate) || 24,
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
            taxRate: item.taxRate,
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

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        module="suppliers-orders"
        contentClassName="max-w-4xl"
        title={
          isEditing
            ? isReadOnly
              ? t("View Purchase Order")
              : t("Edit Purchase Order")
            : t("New Purchase Order")
        }
      >
        {/* Universal pricing block — pinned at the top, visible across tabs. */}
        <PricingSummary
          className="mb-4 flex-shrink-0"
          currency={currency}
          rows={[
            { label: t("Subtotal"), value: subtotal },
            { label: t("Tax"), value: taxAmount },
            { label: t("Shipping"), value: Number(shippingCost) || 0 },
            {
              label: t("Discount"),
              value: Number(discountAmount) || 0,
              negative: true,
            },
          ]}
          total={total}
        />

        {isFetchingOrder ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
          <TabbedFormShell
            value={activeTab}
            onValueChange={setActiveTab}
            listClassName="grid w-full grid-cols-1 sm:grid-cols-3"
            triggers={
              <>
                <TabsTrigger value="basic">
                  <FileText />
                  {t("Basic Info")}
                </TabsTrigger>
                <TabsTrigger value="items">
                  <Package />
                  {t("Items")} ({items.length})
                </TabsTrigger>
                <TabsTrigger value="shipping">
                  <Coins />
                  {t("Financial")}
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
                  <Field>
                    <FieldLabel htmlFor="supplier">{t("Supplier")} <span className="korvin-dialog-required">*</span></FieldLabel>
                    <Select
                      value={supplierId}
                      onValueChange={setSupplierId}
                      disabled={isReadOnly}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t("Select supplier")} />
                      </SelectTrigger>
                      <SelectContent>
                        {allSuppliers.map((supplier) => (
                          <SelectItem
                            key={supplier.id}
                            value={String(supplier.id)}
                          >
                            {supplier.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>

                  <LocationSelect
                    value={locationId}
                    onChange={setLocationId}
                    id="purchase-order-location"
                    label={t("Delivery location")}
                    disabled={isReadOnly}
                    showQuickAdd={false}
                  />
                </div>

                <div className="grid gap-4 md:grid-cols-2">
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

                <div className="grid gap-4 md:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="notes">{t("Notes")}</FieldLabel>
                    <Textarea
                      id="notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t("Notes visible to supplier")}
                      maxLength={2000}
                      rows={3}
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
                      rows={3}
                      disabled={isReadOnly}
                    />
                  </Field>
                </div>
              </TabbedFormContent>

              {/* Items Tab */}
              <TabbedFormContent
                value="items"
                className="space-y-4"
              >
                {/* Add Item — heading on top, search + results below (vertical,
                    so it never forces the dialog to overflow sideways). */}
                {!isReadOnly ? (
                  <div className="space-y-2">
                    <h4 className="text-sm font-medium">{t("Add Item")}</h4>
                    <SearchField
                      placeholder={t("Search inventory items...")}
                      value={itemSearchQuery}
                      onChange={(e) => setItemSearchQuery(e.target.value)}
                      onClear={() => setItemSearchQuery("")}
                      clearLabel={t("Clear search")}
                    />
                    {availableItems.length > 0 ? (
                      <Card>
                        {!itemSearchQuery && (
                          <div className="px-3 pt-2 text-xs text-muted-foreground">
                            {t("Browse inventory items, or type to filter")}
                          </div>
                        )}
                        <ScrollArea className="max-h-40">
                          <div className="p-2">
                            {availableItems.map((item) => (
                              <Button
                                key={item.id}
                                variant="ghost"
                                className="w-full justify-start text-left h-auto py-2"
                                onClick={() => handleAddItem(item)}
                              >
                                <div className="flex flex-col items-start">
                                  <span className="font-medium">
                                    {item.name}
                                  </span>
                                  <span className="text-xs text-muted-foreground">
                                    {item.sku} • {formatCurrency(item.costPrice)}
                                  </span>
                                </div>
                              </Button>
                            ))}
                          </div>
                        </ScrollArea>
                      </Card>
                    ) : itemSearchQuery ? (
                      <EmptyState
                        density="compact"
                        className="border-0 bg-transparent py-2"
                        title={t(
                          "No inventory items found matching your search.",
                        )}
                      />
                    ) : (
                      <EmptyState
                        density="compact"
                        className="border-0 bg-transparent py-2"
                        title={t(
                          "No inventory items available. Add an inventory item first.",
                        )}
                      />
                    )}
                  </div>
                ) : null}

                {items.length === 0 ? (
                  <div className="korvin-dialog-empty py-8 text-center">
                    {t("No items added yet. Search and add items above.")}
                  </div>
                ) : (
                    <div className="w-full overflow-x-auto">
                      <Table className="min-w-[680px]">
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("Item")}</TableHead>
                          <TableHead className="w-24">{t("Qty")}</TableHead>
                          <TableHead className="w-28">{t("Price")}</TableHead>
                          <TableHead className="w-24">
                            {t("Discount %")}
                          </TableHead>
                          <TableHead className="w-20">{t("VAT %")}</TableHead>
                          <TableHead className="w-28 text-right">
                            {t("Total")}
                          </TableHead>
                          {!isReadOnly && <TableHead className="w-12" />}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {items.map((item) => (
                          <TableRow key={item.tempId}>
                            <TableCell>
                              <div>
                                <div className="font-medium">
                                  {item.itemName}
                                </div>
                                <div className="text-xs text-muted-foreground">
                                  {item.sku}
                                </div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Input
                                type="number"
                                min="1"
                                max="99999999.99"
                                step="1"
                                value={item.quantityOrdered}
                                onChange={(e) =>
                                  handleItemChange(
                                    item.tempId!,
                                    "quantityOrdered",
                                    Number(e.target.value)
                                  )
                                }
                                className="w-20"
                                disabled={isReadOnly}
                              />
                            </TableCell>
                            <TableCell>
                              <MoneyInput
                                currencyCode={currency}
                                min="0"
                                max="99999999.99"
                                step="0.01"
                                value={item.unitPrice}
                                onChange={(e) =>
                                  handleItemChange(
                                    item.tempId!,
                                    "unitPrice",
                                    e.target.value
                                  )
                                }
                                containerClassName="w-24"
                                disabled={isReadOnly}
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                type="number"
                                min="0"
                                max="100"
                                step="1"
                                value={item.discountPercent || 0}
                                onChange={(e) =>
                                  handleItemChange(
                                    item.tempId!,
                                    "discountPercent",
                                    Number(e.target.value)
                                  )
                                }
                                className="w-20"
                                disabled={isReadOnly}
                              />
                            </TableCell>
                            <TableCell>
                              <Select
                                value={String(item.taxRate ?? 24)}
                                onValueChange={(v) =>
                                  handleItemChange(
                                    item.tempId!,
                                    "taxRate",
                                    Number(v)
                                  )
                                }
                                disabled={isReadOnly}
                              >
                                <SelectTrigger className="w-18">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {VAT_RATES.map((rate) => (
                                    <SelectItem key={rate} value={String(rate)}>
                                      {rate}%
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {formatCurrency(item.lineTotal || 0)}
                            </TableCell>
                            {!isReadOnly && (
                              <TableCell>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="korvin-dialog-danger-action h-8 w-8"
                                  onClick={() => handleRemoveItem(item.tempId!)}
                                  aria-label={t("Remove item")}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                      </Table>
                    </div>
                )}
              </TabbedFormContent>

              {/* Financial Tab */}
              <TabbedFormContent
                value="shipping"
                className="space-y-4"
              >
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
                    <FieldLabel htmlFor="discountAmount">
                      {t("Order Discount")}
                    </FieldLabel>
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
                </div>

                <Field>
                  <FieldLabel htmlFor="currency">{t("Currency")}</FieldLabel>
                  <CurrencySelect
                    id="currency"
                    value={currency}
                    onValueChange={setCurrency}
                    disabled={isReadOnly}
                  />
                </Field>
              </TabbedFormContent>
          </TabbedFormShell>
            </>
        )}

        <FormDialogFooter>
          <Button
            variant="outline"
            onClick={onClose}
            disabled={isLoading}
          >
            <X />
            {isReadOnly ? t("Close") : t("Cancel")}
          </Button>
          {!isReadOnly && (
            <Button
              onClick={handleSubmit}
              disabled={isLoading}
            >
              {isEditing ? <Save /> : <Plus />}
              {isLoading
                ? t("Saving...")
                : isEditing
                ? t("Update Purchase Order")
                : t("Add Purchase Order")}
            </Button>
          )}
        </FormDialogFooter>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default PurchaseOrderDialog;
