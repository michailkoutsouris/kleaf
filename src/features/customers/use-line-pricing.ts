import { useRef, type FocusEvent } from "react";
import { keepPreviousData } from "@tanstack/react-query";

import { useBusinessCurrency } from "@/context/BusinessContext";
import { useTaxSettings } from "@/hooks/use-tax-settings";
import { t } from "@/lib/i18n";
import { getResolvedPrices } from "./price-lists-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { lineAmount, lineTaxGroupId } from "@/shared/tax-engine";
import { roundMoney } from "@/shared/rounding";
import { errorToast } from "@/lib/errors";

/** A document line as a form holds it: numbers stay text until read. */
export type PricedLine = {
  catalogItemId: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  /** The line's own tax group; "" takes the automatic one. */
  taxGroupId: string;
  /** Whether its price has its tax in it, when that was agreed with the price; the price oracle says for any other. */
  pricesIncludeTax?: boolean;
  /** What the line comes to when that is not worked out here: the figures it was saved with. */
  figures?: LineFigures;
};
type LineFigures = { net: number; tax: number; gross: number };

/**
 * The pricing of a sale's or quote's lines, as the local service saves them:
 * each line's taxes through the tax engine (its group is its own, else the
 * customer's, else the item's, else the business default; whether its price
 * includes tax is the price oracle's answer for the customer's list, unless the line says), the
 * totals as sums of the rounded lines, and the customer's own price for a
 * line when its item or quantity changes.
 */
export function useLinePricing({
  open,
  customerId,
  customerTaxGroupId,
  itemTaxGroupId,
  lines,
  currency,
}: {
  open: boolean;
  customerId: string;
  customerTaxGroupId?: string | null;
  /** A catalog item's own tax group. */
  itemTaxGroupId: (catalogItemId: string) => string | null | undefined;
  lines: PricedLine[];
  /** The document's currency; the business currency when omitted. */
  currency?: string | null;
}) {
  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const resolvedCurrency = currency ?? businessCurrency;
  const { settings, pricesIncludeTax, lineTaxes } = useTaxSettings();
  const { data: pricing, isPlaceholderData } = useRpcQuery(
    api.priceLists.getResolvedPrices,
    {
      customerId: customerId || undefined,
      lines: lines.map((line) => ({ catalogItemId: line.catalogItemId || undefined, quantity: Number(line.quantity) || 1 })),
    },
    { enabled: open, placeholderData: keepPreviousData },
  );
  const taxes: LineFigures[] = lines.map((line, index) =>
    line.figures ?? lineTaxes(
      lineAmount(Number(line.quantity) || 0, Number(line.unitPrice) || 0, Number(line.discountAmount) || 0, resolvedCurrency),
      line.pricesIncludeTax ?? pricing?.prices?.[index]?.pricesIncludeTax ?? pricesIncludeTax,
      [line.taxGroupId, customerTaxGroupId, itemTaxGroupId(line.catalogItemId)],
      resolvedCurrency,
    ),
  );

  /**
   * Asks the price oracle for the customer's price of an item (a tier or a
   * list's adjustment) and hands it to `apply`; the catalog price stays
   * when the customer has none.
   */
  const customerPrice = (catalogItemId: string, quantity: number, apply: (unitPrice: string) => void) => {
    if (!customerId || !catalogItemId) return;
    getResolvedPrices(customerId, [{ catalogItemId, quantity: quantity > 0 ? quantity : 1 }]).then(
      (result) => {
        const price = result.prices[0];
        if (price?.unitPrice != null && price.source !== "default") apply(String(price.unitPrice));
      },
      (error: unknown) =>
        errorToast(t("Couldn't look up the customer's price"), error),
    );
  };
  const focusedQuantity = useRef(0);

  return {
    /** The price oracle has answered for this customer and these items: before that, a price is taken as the business default says. */
    ready: pricing !== undefined && !isPlaceholderData,
    taxes,
    net: roundMoney(taxes.reduce((sum, line) => sum + line.net, 0), resolvedCurrency),
    tax: roundMoney(taxes.reduce((sum, line) => sum + line.tax, 0), resolvedCurrency),
    gross: roundMoney(taxes.reduce((sum, line) => sum + line.gross, 0), resolvedCurrency),
    /** Whether line `index`'s price includes tax, from the customer's price list or the business default. */
    linePricesIncludeTax: (index: number) => pricing?.prices?.[index]?.pricesIncludeTax ?? pricesIncludeTax,
    /** The group a line gets when it names none. */
    automaticTaxGroup: (catalogItemId: string) => lineTaxGroupId(settings, customerTaxGroupId, itemTaxGroupId(catalogItemId)),
    customerPrice,
    /**
     * The quantity input's handlers: left with another quantity it asks for the
     * customer's price at it (a tier); left as it was, a price typed by hand stays.
     */
    quantityPricing: (catalogItemId: string, apply: (unitPrice: string) => void) => ({
      onFocus: (event: FocusEvent<HTMLInputElement>) => {
        focusedQuantity.current = Number(event.target.value);
      },
      onBlur: (event: FocusEvent<HTMLInputElement>) => {
        const quantity = Number(event.target.value);
        if (quantity !== focusedQuantity.current) customerPrice(catalogItemId, quantity, apply);
      },
    }),
  };
}
