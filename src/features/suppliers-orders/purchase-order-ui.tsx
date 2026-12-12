import { VocabularyBadge } from "@/components/ui/badge";
import type { PurchaseOrder, PurchaseOrderStatus } from "./purchase-orders-storage";
import { Figure } from "@/components/ui/figure";
import { formatNumber, formatTotalsByCurrency } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { totalsByCurrency } from "@/shared/balances";
import { defineVocabulary } from "@/lib/vocabulary";
import { PURCHASE_ORDER_STATUSES } from "@/shared/vocabularies";

// Colour is the status: the accent marks the one an order waits in for its
// delivery, the semantic tones what their names say, the rest stay neutral.
export const PO_STATUS = defineVocabulary(PURCHASE_ORDER_STATUSES.entries);

export const PurchaseOrderStatusBadge = ({ status }: { status: PurchaseOrderStatus | string }) => (
  <VocabularyBadge vocabulary={PO_STATUS} value={status} />
);

/** What a supplier's orders come to: every order but the cancelled ones, one total per currency (one with none is the supplier's). */
export const purchaseVolume = (orders: PurchaseOrder[], supplierCurrency: string | null) =>
  totalsByCurrency(
    orders.filter((order) => order.status !== "cancelled").map((order) => ({ currency: order.currency, amount: order.total ?? 0 })),
    supplierCurrency,
  );

/** The facts over a supplier's orders: how many, and what they come to. */
export const purchaseFacts = (orders: PurchaseOrder[], supplierCurrency: string | null) => [
  { label: t("Orders"), value: <Figure>{formatNumber(orders.length)}</Figure> },
  { label: t("Purchase volume"), value: <Figure>{formatTotalsByCurrency(purchaseVolume(orders, supplierCurrency), supplierCurrency)}</Figure> },
];
