import { BankIcon, CreditCardIcon, MoneyIcon, WalletIcon } from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";
import type { CustomerSalePaymentMethod } from "@/lib/vehicles-storage";

/** How a sale (and the invoice made from it) was paid. */
export const SALE_PAYMENT_METHOD = defineVocabulary<CustomerSalePaymentMethod>({
  cash: { label: "Cash", icon: MoneyIcon },
  card: { label: "Card", icon: CreditCardIcon },
  transfer: { label: "Bank Transfer", icon: BankIcon },
  other: { label: "Other", icon: WalletIcon },
});

/**
 * Some sales were saved with the supplier enum's "bank_transfer"; they read as "transfer".
 * shortcut: a read-time alias, until F05's data migration rewrites the stored value.
 */
export function normalizeSalePaymentMethod(paymentMethod: string | undefined) {
  return paymentMethod === "bank_transfer" ? "transfer" : paymentMethod;
}

/** A sale's payment method as words, legacy values included. */
export const salePaymentMethodLabel = (paymentMethod: string | undefined) =>
  SALE_PAYMENT_METHOD.label(normalizeSalePaymentMethod(paymentMethod));
