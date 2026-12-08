import { keepPreviousData } from "@tanstack/react-query";

import { useTaxSettings } from "@/hooks/use-tax-settings";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { getResolvedPrices, type ResolvedPricesResult } from "@/lib/price-lists-storage";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { lineTaxGroupId, roundMoney } from "@/shared/tax-engine";

/** A document line as a form holds it: numbers stay text until read. */
export type PricedLine = {
  catalogItemId: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  /** The line's own tax group; "" takes the automatic one. */
  taxGroupId: string;
};

/**
 * The pricing of a sale's or quote's lines, as the local service saves them:
 * each line's taxes through the tax engine (its group is its own, else the
 * customer's, else the item's, else the business default; whether its price
 * includes tax is the price oracle's answer for the customer's list), the
 * totals as sums of the rounded lines, and the customer's own price for a
 * line when its item or quantity changes.
 */
export function useLinePricing({
  open,
  customerId,
  customerTaxGroupId,
  itemTaxGroupId,
  lines,
}: {
  open: boolean;
  customerId: string;
  customerTaxGroupId?: string | null;
  /** A catalog item's own tax group. */
  itemTaxGroupId: (catalogItemId: string) => string | null | undefined;
  lines: PricedLine[];
}) {
  const { toast } = useToast();
  const { settings, pricesIncludeTax, lineTaxes } = useTaxSettings();
  const { data: pricing } = useRpcQuery<ResolvedPricesResult>(
    api.priceLists.getResolvedPrices,
    {
      customerId: customerId || undefined,
      lines: lines.map((line) => ({ catalogItemId: line.catalogItemId || undefined, quantity: Number(line.quantity) || 1 })),
    },
    { enabled: open, placeholderData: keepPreviousData },
  );
  const taxes = lines.map((line, index) =>
    lineTaxes(
      (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) - (Number(line.discountAmount) || 0),
      pricing?.prices[index]?.pricesIncludeTax ?? pricesIncludeTax,
      line.taxGroupId,
      customerTaxGroupId,
      itemTaxGroupId(line.catalogItemId),
    ),
  );
  return {
    taxes,
    net: roundMoney(taxes.reduce((sum, line) => sum + line.net, 0)),
    tax: roundMoney(taxes.reduce((sum, line) => sum + line.tax, 0)),
    gross: roundMoney(taxes.reduce((sum, line) => sum + line.gross, 0)),
    /** The group a line gets when it names none. */
    automaticTaxGroup: (catalogItemId: string) => lineTaxGroupId(settings, customerTaxGroupId, itemTaxGroupId(catalogItemId)),
    /**
     * Asks the price oracle for the customer's price of an item (a tier or a
     * list's adjustment) and hands it to `apply`; the catalog price stays
     * when the customer has none.
     */
    customerPrice: (catalogItemId: string, quantity: number, apply: (unitPrice: string) => void) => {
      if (!customerId || !catalogItemId) return;
      getResolvedPrices(customerId, [{ catalogItemId, quantity: quantity > 0 ? quantity : 1 }]).then(
        (result) => {
          const price = result.prices[0];
          if (price?.unitPrice != null && price.source !== "default") apply(String(price.unitPrice));
        },
        (error: unknown) =>
          toast({
            title: t("Couldn't look up the customer's price"),
            description: error instanceof Error ? error.message : String(error),
            variant: "destructive",
          }),
      );
    },
  };
}
