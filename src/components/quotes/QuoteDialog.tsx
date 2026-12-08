import { useEffect, useMemo, useRef, useState } from "react";

import CustomerDialog from "@/components/customers/CustomerDialog";
import CatalogItemDialog from "@/components/catalog/CatalogItemDialog";
import { Button } from "@/components/ui/button";
import {
  DialogSidecarHost,
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import { LineItemActions, LineItemFields, LineItemFigure, LineItemList, LineItemRow, LineItemTotalRow, LineItemTotals } from "@/components/ui/line-items";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { MoneyInput } from "@/components/ui/money-input";
import { PlusIcon, FloppyDiskIcon, SlidersHorizontalIcon, TrashIcon, XIcon } from "@/components/ui/phosphor-icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { TaxGroupSelect } from "@/components/taxes/TaxGroupSelect";
import { ProductPicker } from "@/components/ui/product-picker";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { NUMERIC_DATE } from "@/lib/formats";
import { getLanguage, t } from "@/lib/i18n";
import { DOCUMENT_LANGUAGE_OPTIONS } from "@/lib/invoice-format";
import { OPERATION_MODULE_ICONS } from "@/lib/operation-icons";
import { getResolvedPrices, type ResolvedPricesResult } from "@/lib/price-lists-storage";
import { saveQuote, type QuoteRecord } from "@/lib/quotes-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { createCatalogItem, type Customer } from "@/lib/storage";
import { formatMoney } from "@/shared/currency";
import type { DocumentLanguage } from "@/shared/document-wording";
import { lineTaxGroupId, roundMoney } from "@/shared/tax-engine";

type CustomerOption = {
  // customers.listCustomers returns the internal surrogate as `id` and the
  // client-facing key as `publicId` — the quote FK stores the publicId.
  publicId: string;
  fullName?: string;
  companyName?: string;
  customerType?: string;
  taxGroupId?: string | null;
};
type CatalogOption = {
  id: string;
  customName: string;
  categoryLabel?: string;
  defaultPrice?: number;
  costPrice?: number | null;
  taxGroupId?: string | null;
  isActive?: boolean;
};

type LineRow = {
  catalogItemId: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  /** The line's own tax group; "" takes the automatic one. */
  taxGroupId: string;
  /** The line's tax group is shown (it is folded away until asked for, or already set). */
  showMore: boolean;
};

const emptyLine: LineRow = {
  catalogItemId: "",
  quantity: "1",
  unitPrice: "",
  discountAmount: "0",
  taxGroupId: "",
  showMore: false,
};

interface QuoteDialogProps {
  open: boolean;
  onClose: () => void;
  quote?: QuoteRecord | null;
  onSaved?: (quote: QuoteRecord) => void;
}

export function QuoteDialog({ open, onClose, quote, onSaved }: QuoteDialogProps) {
  const { toast } = useToast();
  const { currencyCode } = useOrganizationCurrency();
  const { settings: taxSettings, pricesIncludeTax: catalogPricesIncludeTax, groupLabel, lineTaxes } = useTaxSettings();
  const money = (value: number) => formatMoney(value, currencyCode);

  const [customerId, setCustomerId] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [language, setLanguage] = useState<DocumentLanguage>(getLanguage());
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<LineRow[]>([{ ...emptyLine }]);
  const [busy, setBusy] = useState(false);
  // Why nothing could be saved, under the first line's fields; cleared as they are filled.
  const [errors, setErrors] = useState<{ catalogItemId?: string; quantity?: string; unitPrice?: string }>({});
  const formRef = useRef<HTMLDivElement>(null);

  // Editing: listQuotes omits line items, so fetch the full quote to load its
  // lines (without this, editing an existing quote showed an empty line grid).
  const { data: fullQuote } = useRpcQuery<QuoteRecord | null>(
    api.quotes.getQuote,
    { id: quote?.id },
    { enabled: open && Boolean(quote?.id) },
  );

  const { data: customerData } = useRpcQuery<CustomerOption[]>(
    api.customers.listCustomers,
    {},
    { enabled: open },
  );
  const { data: catalogData } = useRpcQuery<CatalogOption[]>(
    api.catalog.listCatalogItems,
    {},
    { enabled: open },
  );
  const customers = useMemo(() => customerData ?? [], [customerData]);
  const catalog = useMemo(
    () => (catalogData ?? []).filter((c) => c.isActive !== false),
    [catalogData],
  );
  const productItems = useMemo(
    () => catalog.map((c) => ({ id: c.id, name: c.customName, details: [c.categoryLabel, typeof c.defaultPrice === "number" && formatMoney(c.defaultPrice, currencyCode)] })),
    [catalog, currencyCode],
  );
  const catalogById = useMemo(() => {
    const m = new Map<string, CatalogOption>();
    catalog.forEach((c) => m.set(c.id, c));
    return m;
  }, [catalog]);
  const hasCatalog = catalog.length > 0;

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (quote) {
      setCustomerId(quote.customerPublicId ?? "");
      setValidUntil(quote.validUntil ?? "");
      setLanguage(quote.language ?? "el");
      setNotes(quote.notes ?? "");
      // Line rows are filled from the full quote below.
    } else {
      setCustomerId("");
      setValidUntil("");
      setLanguage(getLanguage());
      setNotes("");
      setRows([{ ...emptyLine }]);
    }
  }, [open, quote]);

  // Populate line rows once the full quote (with its items) resolves.
  useEffect(() => {
    if (!open || !quote) return;
    const items = fullQuote?.items;
    if (!items) return;
    setRows(
      items.length
        ? items.map((i) => ({
            catalogItemId: i.catalogItemId ?? "",
            quantity: String(i.quantity),
            unitPrice: String(i.unitPrice),
            discountAmount: String(i.discountAmount ?? 0),
            taxGroupId: i.taxGroupId ?? "",
            showMore: false,
          }))
        : [{ ...emptyLine }],
    );
  }, [open, quote, fullQuote]);

  const updateRow = (index: number, patch: Partial<LineRow>) =>
    setRows((cur) => cur.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  // Customer-specific pricing: ask the server's price oracle for the line's
  // unit price (tier / % adjustment); default prices are left untouched.
  const resolveRowPrice = (index: number, catalogItemId: string, quantity: number) => {
    if (!customerId || !catalogItemId) return;
    void getResolvedPrices(customerId, [{ catalogItemId, quantity: quantity > 0 ? quantity : 1 }])
      .then((res) => {
        const p = res.prices[0];
        if (p?.unitPrice != null && p.source !== "default") {
          updateRow(index, { unitPrice: String(p.unitPrice) });
        }
      })
      .catch(() => undefined); // pricing hint only — never block the dialog
  };

  const onPickCatalog = (index: number, value: string) => {
    const cat = catalogById.get(value);
    // Always adopt the newly-picked product's sell price — a customer price
    // list (resolveRowPrice) then overrides it. Keeping the previous price
    // when switching products was the "price stuck" bug.
    updateRow(index, {
      catalogItemId: value,
      unitPrice: cat?.defaultPrice != null ? String(cat.defaultPrice) : "",
    });
    resolveRowPrice(index, value, Number(rows[index]?.quantity) || 1);
  };

  // Remove is always available: the sole line resets to empty instead of being
  // undeletable.
  const handleRemoveItem = (index: number) =>
    setRows((cur) =>
      cur.length === 1 ? [{ ...emptyLine }] : cur.filter((_, i) => i !== index),
    );

  // Whether each line's price includes tax: the price oracle's answer for the
  // customer's list (a catalog price follows the business default), as the
  // local service saves the quote, and a customer sale.
  const { data: pricing } = useRpcQuery<ResolvedPricesResult>(
    api.priceLists.getResolvedPrices,
    {
      customerId: customerId || undefined,
      lines: rows.map((r) => ({ catalogItemId: r.catalogItemId || undefined, quantity: Number(r.quantity) || 1 })),
    },
    { enabled: open },
  );
  const customerTaxGroup = customers.find((c) => c.publicId === customerId)?.taxGroupId;
  /** The group a line gets when it names none: the customer's, else the item's, else the business default. */
  const automaticTaxGroup = (r: LineRow) => lineTaxGroupId(taxSettings, customerTaxGroup, catalogById.get(r.catalogItemId)?.taxGroupId);
  const lineTotals = rows.map((r, index) =>
    lineTaxes(
      (Number(r.quantity) || 0) * (Number(r.unitPrice) || 0) - (Number(r.discountAmount) || 0),
      pricing?.prices[index]?.pricesIncludeTax ?? catalogPricesIncludeTax,
      r.taxGroupId,
      customerTaxGroup,
      catalogById.get(r.catalogItemId)?.taxGroupId,
    ),
  );
  // Totals are the sums of the rounded lines.
  const subtotal = roundMoney(lineTotals.reduce((s, l) => s + l.net, 0));
  const vatTotal = roundMoney(lineTotals.reduce((s, l) => s + l.tax, 0));
  const total = roundMoney(lineTotals.reduce((s, l) => s + l.gross, 0));

  const validRows = rows.filter(
    (r) => r.catalogItemId && Number(r.quantity) > 0 && Number(r.unitPrice) > 0,
  );

  const submit = async () => {
    // A quote needs one complete line: say what the first line lacks, under the field.
    if (validRows.length === 0) {
      const first = rows[0];
      const refused = {
        catalogItemId: first?.catalogItemId ? undefined : t("Select a catalog item"),
        quantity: Number(first?.quantity) > 0 ? undefined : t("Quantity must be greater than zero"),
        unitPrice: Number(first?.unitPrice) > 0 ? undefined : t("Unit price must be valid"),
      };
      setErrors(refused);
      const field = refused.catalogItemId ? "catalogItemId" : refused.quantity ? "quantity" : "unitPrice";
      const target = formRef.current?.querySelector<HTMLElement>(`[data-field="${field}"]`);
      // A picker's field holds its trigger: focus that.
      (target?.querySelector<HTMLElement>("button, input, textarea") ?? target)?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const saved = await saveQuote({
        id: quote?.id,
        version: quote?.version,
        customerId: customerId || undefined,
        validUntil: validUntil || undefined,
        language,
        notes: notes.trim() || undefined,
        items: validRows.map((r) => ({
          catalogItemId: r.catalogItemId,
          quantity: Number(r.quantity),
          unitPrice: Number(r.unitPrice),
          discountAmount: Number(r.discountAmount) || 0,
          taxGroupId: r.taxGroupId || undefined,
        })),
      });
      toast({
        title: quote ? t("Quote updated") : t("Quote created"),
        description: `${saved.id} — ${
          quote ? t("Your changes were saved.") : t("The quote is ready to send.")
        }`,
        actions: [toastLinks.quotes()],
      });
      onSaved?.(saved);
      onClose();
    } catch (error) {
      toast({
        title: t("Couldn't save the quote"),
        description:
          error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const customerLabel = (c: CustomerOption) =>
    c.customerType === "business"
      ? c.companyName || c.fullName || c.publicId
      : c.fullName || c.publicId;

  // Sidecar quick-add — mirrors the Customer Sale dialog so quotes speak the
  // same workflow language (create a missing customer or catalog item inline).
  const handleCustomerCreated = (created?: Customer) => {
    if (created?.id) setCustomerId(created.id);
  };
  const handleCatalogCreated = (created: { id: string; defaultPrice?: number }) => {
    setRows((cur) => {
      const firstEmpty = cur.findIndex((r) => !r.catalogItemId);
      const line: LineRow = {
        ...emptyLine,
        catalogItemId: created.id,
        unitPrice: created.defaultPrice != null ? String(created.defaultPrice) : "",
      };
      if (firstEmpty >= 0) return cur.map((r, i) => (i === firstEmpty ? line : r));
      return [...cur, line];
    });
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
            handleCatalogCreated(created);
          }}
        />
      ),
    },
  ];

  return (
    <DialogSidecarHost
      open={open}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      actions={sidecarActions}
    >
      <FormDialogShell
        contentClassName="sm:max-w-3xl"
        title={quote ? t("Edit quote") : t("New quote")}
      >
        {/* Not a <form>: inside one, a Radix Select mirrors itself in a native select and
          resets a value whose option has not loaded yet (the customer, the catalog item).
          The footer's primary button saves; the shell sends Enter to it. */}
        <div ref={formRef}>
          <FieldSection title={t("Details")}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="quote-customer">{t("Customer")}</FieldLabel>
                <Select value={customerId || undefined} onValueChange={setCustomerId}>
                  <SelectTrigger id="quote-customer">
                    <SelectValue placeholder={t("Select customer")} />
                  </SelectTrigger>
                  <SelectContent>
                    {customers.map((c) => (
                      <SelectItem key={c.publicId} value={c.publicId}>
                        {customerLabel(c)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <DatePickerField
                valueType="string"
                label={t("Valid until")}
                placeholder={t("Pick a date")}
                displayFormat={NUMERIC_DATE}
                value={validUntil}
                onChange={setValidUntil}
              />
              <Field>
                <FieldLabel htmlFor="quote-language">{t("Document language")}</FieldLabel>
                <Select value={language} onValueChange={(value) => setLanguage(value as DocumentLanguage)}>
                  <SelectTrigger id="quote-language">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DOCUMENT_LANGUAGE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </FieldSection>

          <FieldSection title={t("Items")} stacked>
            {!hasCatalog ? (
              <p className="text-control text-muted-foreground">
                {t("No catalog entries yet. Create them under Products & Services before preparing a quote.")}
              </p>
            ) : (
              <LineItemList>
                {rows.map((row, index) => {
                  const cat = row.catalogItemId ? catalogById.get(row.catalogItemId) : undefined;
                  const moreId = `quote-line-more-${index}`;
                  // Only the first line reports: a quote needs one complete line, and that is where it starts.
                  const wrong = (field: keyof typeof errors) => (index === 0 ? errors[field] : undefined);
                  const invalid = (field: keyof typeof errors) => ({
                    "data-field": index === 0 ? field : undefined,
                    "aria-invalid": wrong(field) ? (true as const) : undefined,
                    "aria-describedby": wrong(field) ? `quote-error-${field}` : undefined,
                  });
                  const reason = (field: keyof typeof errors) =>
                    wrong(field) ? <FieldError id={`quote-error-${field}`}>{wrong(field)}</FieldError> : null;
                  const clear = (field: keyof typeof errors) => {
                    if (wrong(field)) setErrors((current) => ({ ...current, [field]: undefined }));
                  };
                  return (
                    <LineItemRow key={index}>
                      <LineItemFields>
                        <Field data-field={index === 0 ? "catalogItemId" : undefined}>
                          <FieldLabel>
                            {t("Catalog item")} <span className="kleaf-dialog-required">*</span>
                          </FieldLabel>
                          <ProductPicker
                            items={productItems}
                            value={row.catalogItemId || undefined}
                            onChange={(v) => {
                              if (!v) return;
                              onPickCatalog(index, v);
                              clear("catalogItemId");
                              // The item's price comes with it.
                              if (catalogById.get(v)?.defaultPrice) clear("unitPrice");
                            }}
                            allowClear={false}
                            placeholder={t("Select a catalog item")}
                            searchPlaceholder={t("Search catalog items...")}
                            invalid={Boolean(wrong("catalogItemId"))}
                            describedBy={invalid("catalogItemId")["aria-describedby"]}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`quote-line-quantity-${index}`}>
                            {t("Quantity")} <span className="kleaf-dialog-required">*</span>
                          </FieldLabel>
                          <Input
                            id={`quote-line-quantity-${index}`}
                            type="number"
                            min="0"
                            step="any"
                            value={row.quantity}
                            onChange={(e) => {
                              updateRow(index, { quantity: e.target.value });
                              clear("quantity");
                            }}
                            onBlur={(e) => resolveRowPrice(index, row.catalogItemId, Number(e.target.value))}
                            aria-required="true"
                            {...invalid("quantity")}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`quote-line-price-${index}`}>
                            {t("Unit price")} <span className="kleaf-dialog-required">*</span>
                          </FieldLabel>
                          <MoneyInput
                            id={`quote-line-price-${index}`}
                            currencyCode={currencyCode}
                            min="0"
                            step="any"
                            value={row.unitPrice}
                            onChange={(e) => {
                              updateRow(index, { unitPrice: e.target.value });
                              clear("unitPrice");
                            }}
                            aria-required="true"
                            {...invalid("unitPrice")}
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`quote-line-discount-${index}`}>{t("Discount")}</FieldLabel>
                          <MoneyInput
                            id={`quote-line-discount-${index}`}
                            currencyCode={currencyCode}
                            min="0"
                            step="any"
                            value={row.discountAmount}
                            onChange={(e) => updateRow(index, { discountAmount: e.target.value })}
                          />
                        </Field>
                        <Field>
                          <FieldLabel className="ml-auto">{t("Line total")}</FieldLabel>
                          <LineItemFigure>{money(lineTotals[index].gross)}</LineItemFigure>
                        </Field>
                        <LineItemActions>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("Tax group")}
                            aria-expanded={row.showMore}
                            aria-controls={moreId}
                            data-state={row.showMore ? "on" : "off"}
                            onClick={() => updateRow(index, { showMore: !row.showMore })}
                          >
                            <SlidersHorizontalIcon />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleRemoveItem(index)}
                            className="kleaf-dialog-danger-action"
                            aria-label={t("Remove line")}
                          >
                            <TrashIcon />
                          </Button>
                        </LineItemActions>
                      </LineItemFields>

                      {/* The line's reasons, together: a column 88px wide cannot hold one. */}
                      {wrong("catalogItemId") || wrong("quantity") || wrong("unitPrice") ? (
                        <div className="grid gap-0.5">
                          {reason("catalogItemId")}
                          {reason("quantity")}
                          {reason("unitPrice")}
                        </div>
                      ) : null}

                      {/* What the line is taxed with shows without opening it. */}
                      {cat ? (
                        <p className="flex flex-wrap justify-between gap-x-4 text-xs text-muted-foreground">
                          <span>
                            {cat.costPrice != null
                              ? `${t("Purchase cost")}: ${money(cat.costPrice)}`
                              : t("No purchase cost recorded")}
                          </span>
                          <span>{groupLabel(row.taxGroupId || automaticTaxGroup(row))}</span>
                        </p>
                      ) : null}

                      <CollapsibleRegion open={row.showMore}>
                        <div id={moreId} className="grid gap-3 md:grid-cols-2">
                          <Field>
                            <FieldLabel htmlFor={`quote-line-tax-group-${index}`}>{t("Tax group")}</FieldLabel>
                            <TaxGroupSelect
                              id={`quote-line-tax-group-${index}`}
                              value={row.taxGroupId}
                              onChange={(taxGroupId) => updateRow(index, { taxGroupId })}
                              inheritLabel={`${t("Automatic")}: ${groupLabel(automaticTaxGroup(row))}`}
                            />
                          </Field>
                        </div>
                      </CollapsibleRegion>
                    </LineItemRow>
                  );
                })}
              </LineItemList>
            )}

            <div className="flex flex-wrap items-start justify-between gap-4">
              <Button
                type="button"
                variant="outline"
                disabled={!hasCatalog}
                onClick={() => setRows((cur) => [...cur, { ...emptyLine }])}
              >
                <PlusIcon />
                {t("Add line")}
              </Button>
              {hasCatalog ? (
                <LineItemTotals>
                  <LineItemTotalRow label={t("Subtotal")} value={money(subtotal)} />
                  <LineItemTotalRow label={t("Tax")} value={money(vatTotal)} />
                  <LineItemTotalRow total label={t("Total")} value={money(total)} />
                </LineItemTotals>
              ) : null}
            </div>
          </FieldSection>

          <FieldSection title={t("Notes")}>
            <Field>
              <FieldLabel htmlFor="quote-notes" className="sr-only">{t("Notes")}</FieldLabel>
              <Textarea
                id="quote-notes"
                value={notes}
                placeholder={t("Optional")}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                maxLength={2000}
              />
            </Field>
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              <XIcon />
              {t("Cancel")}
            </Button>
            <Button type="button" onClick={() => void submit()} loading={busy}>
              {quote ? <FloppyDiskIcon /> : <PlusIcon />}
              {quote ? t("Save changes") : t("Create quote")}
            </Button>
          </FormDialogFooter>
        </div>
      </FormDialogShell>
    </DialogSidecarHost>
  );
}
