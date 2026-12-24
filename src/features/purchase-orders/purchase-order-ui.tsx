import { VocabularyBadge } from "@/components/ui/badge";
import type { PurchaseOrder } from "./purchase-orders-storage";
import { Figure } from "@/components/ui/figure";
import { formatNumber, formatTotalsByCurrency } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { totalsByCurrency } from "@/shared/balances";
import { defineVocabulary } from "@/lib/vocabulary";
import {
  ACTIVE_PURCHASE_ORDER_STATUSES,
  isLiveExpense,
  OWING_PAYMENT_STATUSES,
  PURCHASE_ORDER_STATUSES,
  type PurchaseOrderStatus,
} from "@/shared/vocabularies";
import type { TileFilters } from "@/components/ui/data-table/tile-filters";

// Colour is the status: the accent marks the one an order waits in for its
// delivery, the semantic tones what their names say, the rest stay neutral.
export const PO_STATUS = defineVocabulary(PURCHASE_ORDER_STATUSES.entries);

export const PurchaseOrderStatusBadge = ({ status }: { status: PurchaseOrderStatus | string }) => (
  <VocabularyBadge vocabulary={PO_STATUS} value={status} />
);

/** What a supplier's orders come to: every order but the cancelled ones, one total per currency (one with none is the supplier's). */
export const purchaseVolume = (orders: PurchaseOrder[], supplierCurrency: string | null) =>
  totalsByCurrency(
    orders.filter(isLiveExpense).map((order) => ({ currency: order.currency, amount: order.total ?? 0 })),
    supplierCurrency,
  );

/** The facts over a supplier's orders: how many, and what they come to. */
export const purchaseFacts = (orders: PurchaseOrder[], supplierCurrency: string | null) => [
  { label: t("Orders"), value: <Figure>{formatNumber(orders.length)}</Figure> },
  { label: t("Purchase volume"), value: <Figure>{formatTotalsByCurrency(purchaseVolume(orders, supplierCurrency), supplierCurrency)}</Figure> },
];

// The filters a metric tile, or the dashboard's link, opens the orders and
// expenses tables with (useTileFilters). They live here, not in the table
// files, so the dashboard's link does not load the tables.
export const PURCHASE_ORDER_FILTERS = {
  active: [{ id: "status", value: [...ACTIVE_PURCHASE_ORDER_STATUSES] }],
  received: [{ id: "status", value: ["received"] }],
} satisfies Record<string, TileFilters>;

export const BILL_FILTERS = {
  owing: [{ id: "status", value: [...OWING_PAYMENT_STATUSES] }],
  expenses: [{ id: "type", value: ["expense"] }],
} satisfies Record<string, TileFilters>;
