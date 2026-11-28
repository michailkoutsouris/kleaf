import { useState, useEffect, useMemo, useRef } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import {
  getCreditStatus,
  getResolvedPrices,
  type CreditStatus,
  type ResolvedPricesResult,
} from "@/lib/price-lists-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import CustomerDialog from "@/components/customers/CustomerDialog";
import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import { Button } from "@/components/ui/button";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldLabel, FieldSection, FieldWarning } from "@/components/ui/field";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { LineItemActions, LineItemFields, LineItemFigure, LineItemList, LineItemRow, LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import { MoneyInput } from "@/components/ui/money-input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { formatISO } from "date-fns";
import { Trash2, Banknote, CreditCard, Landmark, SlidersHorizontal, Wallet, X, Save, Plus } from "@/components/ui/phosphor-icons";
import {
  getCustomers,
  getCatalogItems,
  saveCustomerSale,
  updateCustomerSale,
  createCatalogItem,
  type Customer,
  type StoreCatalogItem,
  type CustomerSaleRecord,
} from "@/lib/storage";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { computeLineTaxes, lineTaxGroupId, roundMoney } from "@/shared/tax-engine";
import { sanitizeText } from "@/lib/sanitize";
import { customerSaleSchema, validateInput } from "@/lib/validation";
import { formatMoney } from "@/shared/currency";
import { formatUnitLabel } from "@/lib/unit-options";

type DraftSaleItem = {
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
  lots: Array<{ lotNumber: string; quantity: string }>;
  /** The line's tax group and note are shown (they are folded away until asked for, or already set). */
  showMore: boolean;
  /** The item's name as the sale saved it, for an item the catalog no longer lists. */
  savedName?: string;
};

/** What is wrong with the form, by field: "items", or a line's field as `${index}.${field}`. */
type SaleErrors = Record<string, string>;
const LINE_FIELDS = ["catalogItemId", "quantity", "unitPrice", "discountAmount"] as const;

/** The units a line chose of its tracked item, as the sale saves them (none: the oldest go first). */
const chosenUnits = (row: DraftSaleItem, trackingMode: StoreCatalogItem["trackingMode"]) => {
  if (trackingMode === "serial") {
    const serials = row.serials.split(/[\n,;]+/).map((serial) => serial.trim()).filter(Boolean);
    return serials.length ? { serials } : {};
  }
  if (trackingMode === "lot") {
    const lots = row.lots
      .filter((lot) => lot.lotNumber.trim() && Number(lot.quantity) > 0)
      .map((lot) => ({ lotNumber: lot.lotNumber.trim(), quantity: Number(lot.quantity) }));
    return lots.length ? { lots } : {};
  }
  return {};
};

interface CustomerSaleDialogProps {
  open: boolean;
  onClose: () => void;
  sale?: CustomerSaleRecord;
  onSave: () => void;
}

const CustomerSaleDialog = ({
  open,
  onClose,
  sale,
  onSave,
}: CustomerSaleDialogProps) => {
  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const { settings: taxSettings, pricesIncludeTax: catalogPricesIncludeTax, wording } = useTaxSettings();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState<string>("unknown");
  const [date, setDate] = useState<Date>();
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [paymentStatus, setPaymentStatus] = useState<"paid" | "partial" | "unpaid">("paid");
  const [paidAmountInput, setPaidAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [catalogItems, setCatalogItems] = useState<StoreCatalogItem[]>([]);
  const [itemRows, setItemRows] = useState<DraftSaleItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [creditStatus, setCreditStatus] = useState<CreditStatus | null>(null);
  // Shown under the field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<SaleErrors>({});
  const formRef = useRef<HTMLDivElement>(null);
  const clearError = (key: string) =>
    setErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });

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
    if (catalog.managedFromInventory) {
      details.push(t("Managed from inventory"));
    }
    if (catalog.isMadeInHouse) {
      details.push(`${t("Made in house")} · ${catalog.componentCount || 0} ${t("components")}`);
    }
    if (catalog.itemType === "bundle") {
      details.push(`${t("Bundle")} · ${catalog.componentCount || 0} ${t("items")}`);
    }
    if ((catalog.supplierCount || 0) > 0) {
      details.push(`${catalog.supplierCount} ${t("suppliers")}`);
    }
    return details.join(" · ");
  };

  useEffect(() => {
    if (open) {
      setErrors({});
      loadCustomers();
      loadCatalog();
      if (sale) {
        setCustomerId(
          sale.customerId === null || sale.customerId === undefined
            ? "unknown"
            : sale.customerId.toString()
        );
        setDate(new Date(sale.date));
        setPaymentMethod(sale.paymentMethod || "cash");
        setPaymentStatus(sale.paymentStatus ?? "paid");
        setPaidAmountInput(
          sale.paymentStatus === "partial" ? String(sale.paidAmount ?? "") : "",
        );
        setNotes(sale.notes || "");
        const mappedItems = (sale.items || []).map((item) => ({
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
          savedName: item.name,
        }));
        setItemRows(mappedItems);
      } else {
        setCustomerId("unknown");
        setDate(new Date());
        setPaymentMethod("cash");
        setPaymentStatus("paid");
        setPaidAmountInput("");
        setNotes("");
        setItemRows([]);
      }
    }
  }, [open, sale]);

  const loadCustomers = async () => {
    try {
      const data = await getCustomers();
      setCustomers(data);
    } catch (error) {
      console.error("Error loading customers:", error);
    }
  };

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

  useEffect(() => {
    if (!open || sale || !catalogItems.length) {
      return;
    }
    if (itemRows.length === 0) {
      const defaultItem =
        catalogItems.find((entry) => entry.isActive) ?? catalogItems[0];
      if (defaultItem) {
        setItemRows([createDraftItem(defaultItem)]);
      }
    }
  }, [catalogItems, open, sale, itemRows.length]);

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
      customerId === "unknown" || customerId === "" ? null : customerId;

    // Each field says what is wrong under itself; the first one takes the focus.
    const refused: SaleErrors = {};
    if (!itemRows.length) refused.items = t("Add at least one product or service");
    itemRows.forEach((row, index) => {
      if (!row.catalogItemId) refused[`${index}.catalogItemId`] = t("Select a catalog item");
      const quantity = Number(row.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) refused[`${index}.quantity`] = t("Quantity must be greater than zero");
      const unitPrice = Number(row.unitPrice);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) refused[`${index}.unitPrice`] = t("Unit price must be valid");
      const discountAmount = Number(row.discountAmount || 0);
      if (!Number.isFinite(discountAmount) || discountAmount < 0) refused[`${index}.discountAmount`] = t("Discount must be zero or positive");
    });
    setErrors(refused);
    const firstRefused = Object.keys(refused)[0];
    if (firstRefused) {
      formRef.current?.querySelector<HTMLElement>(`[data-field="${firstRefused}"]`)?.focus();
      return;
    }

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
        date: formatISO(date, { representation: "date" }),
        paymentMethod,
        notes: sanitizeText(notes, 2000) || undefined,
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
        date: formatISO(date, { representation: "date" }),
        paymentMethod,
        paymentStatus,
        paidAmount:
          paymentStatus === "partial"
            ? Math.max(0, Number(paidAmountInput) || 0)
            : undefined,
        notes: sanitizeText(notes, 2000) || undefined,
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
      });

      onSave();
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
    const defaultItem =
      catalogItems.find((entry) => entry.isActive) ?? catalogItems[0];
    setItemRows((prev) => [...prev, createDraftItem(defaultItem)]);
    clearError("items");
  };

  // Customer-specific pricing: ask the server's price oracle for the line's
  // unit price (tier / % adjustment); default prices are left untouched.
  const resolveRowPrice = (index: number, catalogItemId: string, quantity: number) => {
    const custId = customerId === "unknown" || customerId === "" ? undefined : customerId;
    if (!custId || !catalogItemId) return;
    void getResolvedPrices(custId, [{ catalogItemId, quantity: quantity > 0 ? quantity : 1 }])
      .then((res) => {
        const p = res.prices[0];
        if (p?.unitPrice != null && p.source !== "default") {
          updateItemRow(index, { unitPrice: String(p.unitPrice) });
        }
      })
      .catch(() => undefined); // pricing hint only — never block the dialog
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
    const row = itemRows[index];
    resolveRowPrice(index, value, Number(row?.quantity) || 1);
  };

  const handleRemoveItem = (index: number) => {
    setItemRows((prev) => prev.filter((_, idx) => idx !== index));
    setErrors({}); // the lines below move up: an error would point at the wrong one
  };

  const selectedCustomer = customers.find((c) => c.id === customerId);
  /** The group a line gets when it names none: the customer's, else the item's, else the business default. */
  const automaticTaxGroup = (row: DraftSaleItem) =>
    lineTaxGroupId(taxSettings, selectedCustomer?.tax_group_id, catalogMap.get(row.catalogItemId)?.taxGroupId);
  const taxGroupLabel = (id: string | null) =>
    wording(taxSettings.taxGroups?.find((group) => group.id === id)?.label) || t("No tax");

  // Whether each line's price includes tax: the price oracle's answer for the
  // customer's list (a catalog price follows the business default), as the
  // local service saves the line.
  const { data: pricing } = useRpcQuery<ResolvedPricesResult>(
    api.priceLists.getResolvedPrices,
    {
      customerId: customerId === "unknown" || customerId === "" ? undefined : customerId,
      lines: itemRows.map((row) => ({ catalogItemId: row.catalogItemId || undefined, quantity: Number(row.quantity) || 1 })),
    },
    { enabled: open, placeholderData: keepPreviousData },
  );

  // The same engine the local service saves the line with.
  const calculateLineTaxes = (row: DraftSaleItem, index: number) => {
    const quantity = Number(row.quantity) || 0;
    const unitPrice = Number(row.unitPrice) || 0;
    const discount = Number(row.discountAmount) || 0;
    return computeLineTaxes(taxSettings, {
      amount: Math.max(0, roundMoney(quantity * unitPrice - discount)),
      pricesIncludeTax: pricing?.prices[index]?.pricesIncludeTax ?? catalogPricesIncludeTax,
      taxGroupId: row.taxGroupId || automaticTaxGroup(row),
    });
  };

  const lineTaxes = itemRows.map(calculateLineTaxes);
  // Totals are the sums of the rounded lines.
  const saleTotal = roundMoney(lineTaxes.reduce((sum, line) => sum + line.gross, 0));
  const saleTax = roundMoney(lineTaxes.reduce((sum, line) => sum + line.tax, 0));
  const saleNet = roundMoney(lineTaxes.reduce((sum, line) => sum + line.net, 0));

  // Soft credit check (warn-only) + customer-specific re-pricing when the
  // selected customer changes.
  useEffect(() => {
    if (!open || customerId === "unknown" || customerId === "") {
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
  const handleCustomerCreated = (created?: Customer) => {
    if (!created) {
      void loadCustomers();
      return;
    }
    setCustomers((prev) =>
      prev.some((c) => c.id === created.id) ? prev : [...prev, created],
    );
    setCustomerId(created.id.toString());
  };

  const handleCatalogItemCreated = (created: StoreCatalogItem) => {
    setCatalogItems((prev) =>
      prev.some((item) => item.id === created.id) ? prev : [...prev, created],
    );
    setItemRows((prev) => [...prev, createDraftItem(created)]);
  };

  const sidecarActions: SidecarAction[] = [
    {
      id: "customer",
      label: t("New customer"),
      icon: OPERATION_MODULE_ICONS.customers,
      render: ({ close }) => (
        <CustomerDialog
          open
          onClose={close}
          onUpdate={handleCustomerCreated}
        />
      ),
    },
    {
      id: "catalog",
      label: t("New product / service"),
      icon: OPERATION_MODULE_ICONS["products-services"],
      render: ({ close }) => (
        <CatalogItemDialog
          open
          mode="create"
          manualMode
          onClose={close}
          onSubmit={async (payload) => {
            const created = await createCatalogItem({
              ...payload,
              manualTemplate: payload.manualTemplate,
            });
            handleCatalogItemCreated(created);
          }}
        />
      ),
    },
  ];

  /** A line field's error wiring: the red edge, the reason's id and where focus goes. */
  const invalid = (key: string) => ({
    "data-field": key,
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": errors[key] ? `sale-error-${key}` : undefined,
  });
  const reason = (key: string) =>
    errors[key] ? <FieldError id={`sale-error-${key}`}>{errors[key]}</FieldError> : null;

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        // Narrow enough that its quick-add buttons still fit beside it in a 1024px window.
        contentClassName="max-w-3xl"
        title={sale ? t("Edit Customer Sale") : t("Record Customer Sale")}
      >
        {/* Not a <form>: inside one, a Radix Select mirrors itself in a native select and
          resets a value whose option has not loaded yet (the customer, the catalog item).
          The footer's primary button saves; the shell sends Enter to it. */}
        <div ref={formRef}>
          <FieldSection title={t("Details")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Customer")}</FieldLabel>
                <Select value={customerId} onValueChange={setCustomerId}>
                  <SelectTrigger>
                    <SelectValue placeholder={t("Select customer")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unknown">{t("Unknown customer")}</SelectItem>
                    {customers.map((customer) => (
                      <SelectItem key={customer.id} value={customer.id.toString()}>
                        {customer.full_name}
                        {customer.company_name && customer.company_name !== customer.full_name && ` (${customer.company_name})`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <DatePickerField
                label={t("Date")}
                required
                value={date}
                onChange={setDate}
                disabledDates={(date) => date > new Date()}
              />
            </div>
          </FieldSection>

          <FieldSection title={t("Line items")} className="md:grid-cols-1">
            {!hasCatalogItems && !catalogLoading ? (
              <p className="text-[0.8125rem] text-muted-foreground">
                {t("No catalog entries yet. Create them under Products & Services before recording sales.")}
              </p>
            ) : null}

            {itemRows.length > 0 ? (
              <LineItemList>
                {itemRows.map((row, index) => {
                  const catalog = row.catalogItemId ? catalogMap.get(row.catalogItemId) : undefined;
                  const { gross: lineTotal, tax: lineTax } = lineTaxes[index];
                  const moreId = `sale-line-more-${index}`;
                  return (
                    <LineItemRow key={index}>
                      <LineItemFields>
                        <Field>
                          <FieldLabel>
                            {t("Catalog item")} <span className="korvin-dialog-required">*</span>
                          </FieldLabel>
                          <Select
                            value={row.catalogItemId ? row.catalogItemId : ""}
                            onValueChange={(value) => {
                              handleCatalogChange(index, value);
                              clearError(`${index}.catalogItemId`);
                            }}
                          >
                            <SelectTrigger aria-required="true" {...invalid(`${index}.catalogItemId`)}>
                              <SelectValue placeholder={t("Select item")} />
                            </SelectTrigger>
                            <SelectContent>
                              {/* A saved line whose item the catalog no longer lists still names it. */}
                              {row.catalogItemId && !catalog && !catalogLoading ? (
                                <SelectItem value={row.catalogItemId}>{row.savedName || row.catalogItemId}</SelectItem>
                              ) : null}
                              {catalogItems.map((item) => (
                                <SelectItem key={item.id} value={item.id.toString()}>
                                  {item.customName}
                                  {!item.isActive && ` (${t("Inactive")})`}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`sale-line-quantity-${index}`}>
                            {t("Quantity")} <span className="korvin-dialog-required">*</span>
                          </FieldLabel>
                          <Input
                            id={`sale-line-quantity-${index}`}
                            type="number"
                            min="0.0001"
                            max="99999999.99"
                            step="0.01"
                            value={row.quantity}
                            onChange={(e) => {
                              updateItemRow(index, { quantity: e.target.value });
                              clearError(`${index}.quantity`);
                            }}
                            onBlur={(e) => resolveRowPrice(index, row.catalogItemId, Number(e.target.value))}
                            aria-required="true"
                            {...invalid(`${index}.quantity`)}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`sale-line-price-${index}`}>
                            {t("Unit price")} <span className="korvin-dialog-required">*</span>
                          </FieldLabel>
                          <MoneyInput
                            id={`sale-line-price-${index}`}
                            currencyCode={organizationCurrency}
                            min="0.0001"
                            max="99999999.99"
                            step="0.01"
                            value={row.unitPrice}
                            onChange={(e) => {
                              updateItemRow(index, { unitPrice: e.target.value });
                              clearError(`${index}.unitPrice`);
                            }}
                            aria-required="true"
                            {...invalid(`${index}.unitPrice`)}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`sale-line-discount-${index}`}>{t("Discount")}</FieldLabel>
                          <MoneyInput
                            id={`sale-line-discount-${index}`}
                            currencyCode={organizationCurrency}
                            min="0"
                            max="99999999.99"
                            step="0.01"
                            value={row.discountAmount}
                            onChange={(e) => {
                              updateItemRow(index, { discountAmount: e.target.value });
                              clearError(`${index}.discountAmount`);
                            }}
                            {...invalid(`${index}.discountAmount`)}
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
                            <SlidersHorizontal />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleRemoveItem(index)}
                            disabled={itemRows.length === 1}
                            className="korvin-dialog-danger-action"
                            aria-label={t("Remove item")}
                          >
                            <Trash2 />
                          </Button>
                        </LineItemActions>
                      </LineItemFields>

                      {/* The line's reasons, together: a column 88px wide cannot hold one. */}
                      {LINE_FIELDS.some((field) => errors[`${index}.${field}`]) ? (
                        <div className="grid gap-0.5">{LINE_FIELDS.map((field) => <span key={field}>{reason(`${index}.${field}`)}</span>)}</div>
                      ) : null}

                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate">{getCatalogHelperText(catalog)}</span>
                        <span className="flex shrink-0 items-baseline gap-1.5">
                          {/* What the line is taxed with shows without opening it. */}
                          <span>{taxGroupLabel(row.taxGroupId || automaticTaxGroup(row))} ·</span>
                          <span>{t("Tax")}</span>
                          <span className="font-mono tabular-nums">{formatMoney(lineTax, organizationCurrency)}</span>
                        </span>
                      </div>

                      <CollapsibleRegion open={row.showMore}>
                        <div id={moreId} className="grid gap-3 md:grid-cols-2">
                          <Field>
                            <FieldLabel htmlFor={`sale-line-tax-group-${index}`}>{t("Tax group")}</FieldLabel>
                            <TaxGroupSelect
                              id={`sale-line-tax-group-${index}`}
                              value={row.taxGroupId}
                              onChange={(taxGroupId) => updateItemRow(index, { taxGroupId })}
                              inheritLabel={`${t("Automatic")}: ${taxGroupLabel(automaticTaxGroup(row))}`}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor={`sale-line-notes-${index}`}>{t("Item notes")}</FieldLabel>
                            <Input
                              id={`sale-line-notes-${index}`}
                              value={row.notes}
                              onChange={(e) => updateItemRow(index, { notes: e.target.value })}
                              placeholder={t("Optional line item note")}
                              maxLength={500}
                            />
                          </Field>
                        </div>
                      </CollapsibleRegion>

                      {catalog?.trackingMode === "serial" ? (
                        <Field>
                          <FieldLabel htmlFor={`sale-line-serials-${index}`}>{t("Serial numbers")}</FieldLabel>
                          <Textarea
                            id={`sale-line-serials-${index}`}
                            value={row.serials}
                            onChange={(e) => updateItemRow(index, { serials: e.target.value })}
                            placeholder={t("One serial per line, matching the quantity")}
                            rows={2}
                            aria-describedby={`sale-line-serials-hint-${index}`}
                          />
                          <p id={`sale-line-serials-hint-${index}`} className="text-xs text-muted-foreground">
                            {t("Leave empty to sell the oldest serials first")}
                          </p>
                        </Field>
                      ) : null}
                      {catalog?.trackingMode === "lot" ? (
                        <div className="space-y-2">
                          <FieldLabel>{t("Lot allocations")}</FieldLabel>
                          {row.lots.map((lot, lotIndex) => {
                            const setLot = (updates: Partial<DraftSaleItem["lots"][number]>) =>
                              updateItemRow(index, { lots: row.lots.map((l, i) => (i === lotIndex ? { ...l, ...updates } : l)) });
                            return (
                              <div key={lotIndex} className="grid grid-cols-[1fr_88px_auto] items-center gap-2">
                                <Input
                                  value={lot.lotNumber}
                                  onChange={(e) => setLot({ lotNumber: e.target.value })}
                                  placeholder={t("Lot number")}
                                  aria-label={t("Lot number")}
                                />
                                <Input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={lot.quantity}
                                  onChange={(e) => setLot({ quantity: e.target.value })}
                                  placeholder={t("Qty")}
                                  aria-label={t("Quantity")}
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => updateItemRow(index, { lots: row.lots.filter((_, i) => i !== lotIndex) })}
                                  aria-label={t("Remove line")}
                                >
                                  <X />
                                </Button>
                              </div>
                            );
                          })}
                          <div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => updateItemRow(index, { lots: [...row.lots, { lotNumber: "", quantity: row.quantity }] })}
                            >
                              <Plus />
                              {t("Add lot")}
                            </Button>
                          </div>
                          <p className="text-xs text-muted-foreground">{t("Leave empty to take the earliest-expiring lots first")}</p>
                        </div>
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
                <Plus />
                {t("Add item")}
              </Button>
              {itemRows.length > 0 ? (
                <LineItemTotals>
                  <LineItemTotalRow label={t("Net")} value={formatMoney(saleNet, organizationCurrency)} />
                  <LineItemTotalRow label={t("Total tax")} value={formatMoney(saleTax, organizationCurrency)} />
                  <LineItemTotalRow total label={t("Total")} value={formatMoney(saleTotal, organizationCurrency)} />
                </LineItemTotals>
              ) : null}
            </div>
          </FieldSection>

          <FieldSection title={t("Payment")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel>{t("Payment Method")}</FieldLabel>
                <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="cash">
                      <span className="inline-flex items-center gap-2">
                        <Banknote className="h-4 w-4" />
                        {t("Cash")}
                      </span>
                    </SelectItem>
                    <SelectItem value="card">
                      <span className="inline-flex items-center gap-2">
                        <CreditCard className="h-4 w-4" />
                        {t("Card")}
                      </span>
                    </SelectItem>
                    <SelectItem value="transfer">
                      <span className="inline-flex items-center gap-2">
                        <Landmark className="h-4 w-4" />
                        {t("Bank Transfer")}
                      </span>
                    </SelectItem>
                    <SelectItem value="other">
                      <span className="inline-flex items-center gap-2">
                        <Wallet className="h-4 w-4" />
                        {t("Other")}
                      </span>
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel>{t("Payment Status")}</FieldLabel>
                <Select
                  value={paymentStatus}
                  onValueChange={(v) => setPaymentStatus(v as "paid" | "partial" | "unpaid")}
                >
                  <SelectTrigger aria-describedby={creditExceeded ? "sale-credit-warning" : undefined}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="paid">{t("Paid")}</SelectItem>
                    <SelectItem value="partial">{t("Partially Paid")}</SelectItem>
                    <SelectItem value="unpaid">{t("Unpaid (on credit)")}</SelectItem>
                  </SelectContent>
                </Select>
                {creditExceeded && creditStatus ? (
                  <FieldWarning id="sale-credit-warning">
                    {t("Credit limit warning")}: {formatMoney(creditStatus.outstanding, organizationCurrency)} {t("outstanding of")} {formatMoney(creditStatus.creditLimit ?? 0, organizationCurrency)} {t("limit — this sale exceeds it.")}
                  </FieldWarning>
                ) : null}
              </Field>

              {paymentStatus === "partial" ? (
                <Field>
                  <FieldLabel htmlFor="sale-paid-amount">{t("Amount paid so far")}</FieldLabel>
                  <MoneyInput
                    id="sale-paid-amount"
                    currencyCode={organizationCurrency}
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={paidAmountInput}
                    onChange={(e) => setPaidAmountInput(e.target.value)}
                  />
                </Field>
              ) : null}
            </div>
          </FieldSection>

          <FieldSection title={t("Notes")}>
            <Field>
              <FieldLabel htmlFor="notes" className="sr-only">{t("Notes")}</FieldLabel>
              <Textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("Optional notes visible in reports")}
                maxLength={2000}
                rows={2}
              />
            </Field>
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
              <X />
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={() => void handleSave()} loading={loading}>
              {sale ? <Save /> : <Plus />}
              {sale ? t("Update Sale") : t("Add Sale")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
};

export default CustomerSaleDialog;

const createDraftItem = (catalog?: StoreCatalogItem): DraftSaleItem => ({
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
