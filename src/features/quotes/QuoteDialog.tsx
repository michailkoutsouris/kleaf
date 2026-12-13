import { useEffect, useMemo, useRef, useState, useId } from "react";
import * as z from "zod";
import { useLineRows } from "@/hooks/use-line-rows";

import { EmptyLine, ErrorState } from "@/components/ui/state";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { useCustomerPicker } from "@/features/customers/customer-picker";
import { EntityPicker, useAddedRecords } from "@/components/ui/entity-picker";
import { catalogPickerItem, hasPickableCatalogItems } from "@/features/products-services/catalog-picker";
import { catalogQuickAdd } from "@/features/products-services/catalog-quick-add";
import { Button } from "@/components/ui/button";
import {
  type SidecarAction,
} from "@/components/ui/dialog-sidecar";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, NotesSection } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { DocumentTotals, LineItemActions, LineItemFields, LineItemList, LineItemRow, LineItemsFooter, LineItemTotal } from "@/components/ui/line-items";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { NumberInput } from "@/components/ui/input";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { MoneyInput } from "@/components/ui/money-input";
import { SlidersHorizontalIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { TaxGroupPicker } from "@/features/settings/TaxGroupPicker";
import { ProductPicker } from "@/components/ui/product-picker";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { useLinePricing } from "@/features/customers/use-line-pricing";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { formatMoney, NUMERIC_DATE } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { DocumentLanguageSelect } from "@/components/documents/DocumentLanguageSelect";
import type { StoreCatalogItem } from "@/features/products-services/catalog-storage";
import { saveQuote, type QuoteRecord } from "./quotes-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import type { Language } from "@/shared/i18n-core";
import { useSave } from "@/hooks/use-save";
import { quoteLineSchema } from "./form-schemas";
import { recordSavedToast } from "@/lib/record-toasts";
import { walkInLabel } from "@/lib/walk-in";
import { dialogWording } from "@/lib/record-wording";

type CatalogOption = {
  id: string;
  customName: string;
  categoryLabel?: string;
  defaultPrice?: number;
  costPrice?: number | null;
  taxGroupId?: string | null;
  isActive?: boolean;
};

type QuoteLine = {
  catalogItemId: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  /** The line's own tax group; "" takes the automatic one. */
  taxGroupId: string;
  /** The line's tax group is shown (it is folded away until asked for, or already set). */
  showMore: boolean;
};

const emptyLine = (): QuoteLine => ({
  catalogItemId: "",
  quantity: "1",
  unitPrice: "",
  discountAmount: "0",
  taxGroupId: "",
  showMore: false,
});

/** A line as quoteLineSchema reads it (blank strings fail instead of reading as 0). */
const lineValues = (row: QuoteLine) => ({
  catalogItemId: row.catalogItemId,
  quantity: row.quantity.trim() === "" ? Number.NaN : Number(row.quantity),
  unitPrice: row.unitPrice.trim() === "" ? Number.NaN : Number(row.unitPrice),
});
const quoteLinesSchema = z.object({
  items: z.array(quoteLineSchema).min(1, "Add at least one product or service"),
});
type QuoteLineField = "catalogItemId" | "quantity" | "unitPrice";

interface QuoteDialogProps {
  open: boolean;
  onClose: () => void;
  quote?: QuoteRecord | null;
}

export function QuoteDialog({ open, onClose, quote }: QuoteDialogProps) {
  const uid = useId();
  const { currencyCode } = useBusinessCurrency();
  const { groupLabel } = useTaxSettings();
  const quoteCurrency = quote?.currency ?? currencyCode;
  const money = (value: number) => formatMoney(value, quoteCurrency);

  const [customerId, setCustomerId] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const { documentLanguage: businessLanguage } = useBusiness();
  const [language, setLanguage] = useState<Language>(businessLanguage);
  const [notes, setNotes] = useState("");
  const lines = useLineRows(emptyLine);
  const { rows, update: updateRow, remove: handleRemoveItem } = lines;
  const { saving: busy, save, conflictDialog } = useSave();
  // Why a line was refused, keyed as `${row.key}.${field}`; cleared as each field is edited.
  const form = useFormErrors<string>();
  const { fields, errors } = form;

  // Editing: listQuotes omits line items, so fetch the full quote to load its lines.
  const quoteQuery = useRpcQuery(
    api.quotes.getQuote,
    { id: quote?.id },
    { enabled: open && Boolean(quote?.id) },
  );
  const fullQuote = quote ? quoteQuery.data : undefined;
  const loadFailed = Boolean(quote) && (quoteQuery.isError || quoteQuery.data === null);
  const isFetchingQuote = Boolean(quote) && !fullQuote && !loadFailed;

  const { data: catalogData } = useRpcQuery(
    api.catalog.listCatalogItems,
    {},
    { enabled: open },
  );
  const [catalog, addCatalogItem] = useAddedRecords(catalogData, (c) => c.id);
  const customer = useCustomerPicker({ value: customerId, onChange: setCustomerId });
  const productItems = useMemo(
    () =>
      catalog.map((c) => catalogPickerItem(c, currencyCode)),
    [catalog, currencyCode],
  );
  const catalogById = useMemo(() => {
    const m = new Map<string, CatalogOption>();
    catalog.forEach((c) => m.set(c.id, c));
    return m;
  }, [catalog]);
  const hasCatalog = hasPickableCatalogItems(catalog);

  // Fill lines once per opened quote ID so opening another quote never shows stale lines and refetches never wipe edits.
  const filledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      filledFor.current = null;
      return;
    }
    if (!quote) {
      if (filledFor.current === "__new__") return;
      filledFor.current = "__new__";
      form.reset();
      setCustomerId("");
      setValidUntil("");
      setLanguage(businessLanguage);
      setNotes("");
      lines.reset([]);
      return;
    }
    if (filledFor.current !== quote.id) {
      form.reset();
      setCustomerId(quote.customerId ?? "");
      setValidUntil(quote.validUntil ?? "");
      setLanguage(quote.language);
      setNotes(quote.notes ?? "");
      lines.reset([]);
      if (fullQuote && fullQuote.id === quote.id) {
        filledFor.current = quote.id;
        lines.reset(
          (fullQuote.items ?? []).map((i) => ({
            catalogItemId: i.catalogItemId ?? "",
            quantity: String(i.quantity),
            unitPrice: String(i.unitPrice),
            discountAmount: String(i.discountAmount ?? 0),
            taxGroupId: i.taxGroupId ?? "",
            showMore: Boolean(i.taxGroupId),
          })),
        );
      }
    }
  }, [open, quote, fullQuote, businessLanguage, form, lines]);

  const onPickCatalog = (index: number, value: string) => {
    const cat = catalogById.get(value);
    // Always take the newly picked product's sell price, even over a typed one;
    // a customer price list (pricing.customerPrice) then overrides it.
    updateRow(index, {
      catalogItemId: value,
      unitPrice: cat?.defaultPrice != null ? String(cat.defaultPrice) : "",
    });
    pricing.customerPrice(value, Number(rows[index]?.quantity) || 1, (unitPrice) => updateRow(index, { unitPrice }));
  };

  const pricing = useLinePricing({
    open,
    customerId,
    customerTaxGroupId: customer.records.find((c) => c.id === customerId)?.taxGroupId,
    itemTaxGroupId: (id) => catalogById.get(id)?.taxGroupId,
    lines: rows,
    currency: quoteCurrency,
  });
  const lineTotals = pricing.taxes;
  const automaticTaxGroup = (r: QuoteLine) => pricing.automaticTaxGroup(r.catalogItemId);

  const submit = async () => {
    const parsed = form.check(
      quoteLinesSchema,
      { items: rows.map(lineValues) },
      { name: (path) => path.replace(/^items\.(\d+)\./, (whole, index: string) => (rows[Number(index)] ? `${rows[Number(index)].key}.` : whole)) },
    );
    if (!parsed) return;
    await save(
      async (atVersion) => {
        const saved = await saveQuote({
          id: quote?.id,
          version: atVersion ?? fullQuote?.version ?? quote?.version,
          customerId: customerId || undefined,
          validUntil: validUntil || undefined,
          language,
          notes: notes.trim() || undefined,
          items: parsed.items.map((item, index) => ({
            catalogItemId: item.catalogItemId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountAmount: Number(rows[index]?.discountAmount) || 0,
            taxGroupId: rows[index]?.taxGroupId || undefined,
          })),
        });
        recordSavedToast("quote", { isNew: !quote, name: saved.id });
      },
      {
        silent: true,
        errorTitle: t("Couldn't save the quote"),
        onSaved: onClose,
        onReload: onClose,
      },
    );
  };

  const handleCatalogCreated = (created: StoreCatalogItem) => {
    addCatalogItem(created);
    lines.fill(
      { ...emptyLine(), catalogItemId: created.id, unitPrice: created.defaultPrice != null ? String(created.defaultPrice) : "" },
      (row) => !row.catalogItemId,
    );
  };

  const sidecarActions: SidecarAction[] = [
    customer.quickAdd,
    catalogQuickAdd(handleCatalogCreated),
  ];

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      quickAdd={sidecarActions}
      size="3xl"
      title={dialogWording("quote", !quote).title}
    >
      <div>
        {loadFailed ? (
          <ErrorState onRetry={() => void quoteQuery.refetch()} />
        ) : isFetchingQuote ? (
          <LinesSkeleton controls count={3} />
        ) : (
        <>
        <FieldSection title={t("Details")}>
          <FieldRow>
            <EntityPicker
              {...customer.picker}
              id={`${uid}-quote-customer`}
              label={t("Customer")}
              clearable
              noneLabel={walkInLabel()}
            />
            <DatePickerField
              label={t("Valid until")}
              displayFormat={NUMERIC_DATE}
              value={validUntil}
              onChange={setValidUntil}
            />
            <Field>
              <FieldLabel htmlFor={`${uid}-quote-language`}>{t("Document language")}</FieldLabel>
              <DocumentLanguageSelect value={language} onChange={setLanguage} id={`${uid}-quote-language`} />
            </Field>
          </FieldRow>
        </FieldSection>

        <FieldSection title={t("Items")} stacked>
          {!hasCatalog ? (
            <EmptyLine>
              {t("No catalog entries yet. Create them under Products & Services before preparing a quote.")}
            </EmptyLine>
          ) : (
            <LineItemList>
              {rows.map((row, index) => {
                const cat = row.catalogItemId ? catalogById.get(row.catalogItemId) : undefined;
                const moreId = `${uid}-quote-line-more-${row.key}`;
                const keyFor = (field: QuoteLineField) => `${row.key}.${field}`;
                const wrong = (field: QuoteLineField) => errors[keyFor(field)];
                const invalid = (field: QuoteLineField) => ({
                  "aria-invalid": wrong(field) ? (true as const) : undefined,
                  "aria-describedby": wrong(field) ? `${uid}-quote-error-${row.key}-${field}` : undefined,
                });
                const reason = (field: QuoteLineField) =>
                  wrong(field) ? <FieldError id={`${uid}-quote-error-${row.key}-${field}`}>{wrong(field)}</FieldError> : null;
                const clear = (field: QuoteLineField) => {
                  form.clear(keyFor(field));
                };
                return (
                  <LineItemRow key={row.key}>
                    <LineItemFields>
                      <ProductPicker
                        name={keyFor("catalogItemId")}
                        label={t("Catalog item")}
                        required
                        items={productItems}
                        value={row.catalogItemId}
                        onChange={(v) => {
                          if (!v) return;
                          onPickCatalog(index, v);
                          clear("catalogItemId");
                          // The item's price comes with it.
                          if (catalogById.get(v)?.defaultPrice != null) clear("unitPrice");
                        }}
                        error={Boolean(wrong("catalogItemId"))}
                        aria-describedby={invalid("catalogItemId")["aria-describedby"]}
                      />
                      <Field name={keyFor("quantity")}>
                        <FieldLabel htmlFor={`${uid}-quote-line-quantity-${row.key}`} required>
                          {t("Quantity")}
                        </FieldLabel>
                        <NumberInput
                          id={`${uid}-quote-line-quantity-${row.key}`}
                          min="0"
                          step="any"
                          value={row.quantity}
                          onChange={(e) => {
                            updateRow(index, { quantity: e.target.value });
                            clear("quantity");
                          }}
                          onBlur={(e) => pricing.customerPrice(row.catalogItemId, Number(e.target.value), (unitPrice) => updateRow(index, { unitPrice }))}
                          aria-required="true"
                          {...invalid("quantity")}
                        />
                      </Field>
                      <Field name={keyFor("unitPrice")}>
                        <FieldLabel htmlFor={`${uid}-quote-line-price-${row.key}`} required>
                          {t("Unit price")}
                        </FieldLabel>
                        <MoneyInput
                          id={`${uid}-quote-line-price-${row.key}`}
                          currencyCode={quoteCurrency}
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
                        <FieldLabel htmlFor={`${uid}-quote-line-discount-${row.key}`}>{t("Discount")}</FieldLabel>
                        <MoneyInput
                          id={`${uid}-quote-line-discount-${row.key}`}
                          currencyCode={quoteCurrency}
                          value={row.discountAmount}
                          onChange={(e) => updateRow(index, { discountAmount: e.target.value })}
                        />
                      </Field>
                      <LineItemTotal>{money(lineTotals[index].gross)}</LineItemTotal>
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
                          variant="danger"
                          size="icon-sm"
                          onClick={() => handleRemoveItem(index)}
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
                            ? labelValue(t("Purchase cost"), money(cat.costPrice))
                            : t("No purchase cost recorded")}
                        </span>
                        <span>{groupLabel(row.taxGroupId || automaticTaxGroup(row))}</span>
                      </p>
                    ) : null}

                    <CollapsibleRegion open={row.showMore}>
                      <FieldRow id={moreId}>
                        <Field>
                          <FieldLabel htmlFor={`${uid}-quote-line-tax-group-${row.key}`}>{t("Tax group")}</FieldLabel>
                          <TaxGroupPicker
                            id={`${uid}-quote-line-tax-group-${row.key}`}
                            value={row.taxGroupId}
                            onChange={(taxGroupId) => updateRow(index, { taxGroupId })}
                            inheritLabel={labelValue(t("Automatic"), groupLabel(automaticTaxGroup(row)))}
                          />
                        </Field>
                      </FieldRow>
                    </CollapsibleRegion>
                  </LineItemRow>
                );
              })}
            </LineItemList>
          )}

          <LineItemsFooter addDisabled={!hasCatalog} onAdd={() => lines.add()}>
            {hasCatalog ? (
              <DocumentTotals
                net={pricing.net}
                discount={rows.reduce((sum, row) => sum + (Number(row.discountAmount) || 0), 0)}
                tax={pricing.tax}
                total={pricing.gross}
                currency={quoteCurrency}
              />
            ) : null}
          </LineItemsFooter>
        </FieldSection>

        <NotesSection value={notes} onChange={setNotes} />
        </>
        )}

        <FormDialogFooter cancel="Cancel" busy={busy}>
          <SaveButton isNew={!quote} onClick={() => void submit()} loading={busy} disabled={isFetchingQuote || loadFailed}>
            {dialogWording("quote", !quote).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
}
