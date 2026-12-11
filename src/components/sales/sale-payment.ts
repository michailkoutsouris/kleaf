import { BankIcon, CreditCardIcon, MoneyIcon, WalletIcon } from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";
import { SALE_PAYMENT_METHODS } from "@/shared/vocabularies";

/** How a sale (and the invoice made from it) was paid. */
export const SALE_PAYMENT_METHOD = defineVocabulary(SALE_PAYMENT_METHODS.entries, { cash: MoneyIcon, card: CreditCardIcon, transfer: BankIcon, other: WalletIcon });
