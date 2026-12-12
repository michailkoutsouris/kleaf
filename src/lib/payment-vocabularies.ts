// The payment words several features share (sales, invoices, quotes,
// purchase orders, expenses, customers), kept here so that none of them
// imports another feature to word a payment.
import { BankIcon, CreditCardIcon, MoneyIcon, WalletIcon } from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";
import { PAYMENT_METHODS, PAYMENT_STATUSES } from "@/shared/vocabularies";

/** How a sale, an invoice or an order was paid. */
export const PAYMENT_METHOD = defineVocabulary(PAYMENT_METHODS.entries, { cash: MoneyIcon, card: CreditCardIcon, transfer: BankIcon, other: WalletIcon });

/** How much of an amount is paid: expenses, orders and sales. */
export const PAYMENT_STATUS = defineVocabulary(PAYMENT_STATUSES.entries);
