import { BankIcon, CreditCardIcon, MoneyIcon, WalletIcon } from "@/components/ui/phosphor-icons";
import { defineVocabulary } from "@/lib/vocabulary";
import { PAYMENT_METHODS } from "@/shared/vocabularies";

/** How a sale (and the invoice made from it) was paid. */
export const PAYMENT_METHOD = defineVocabulary(PAYMENT_METHODS.entries, { cash: MoneyIcon, card: CreditCardIcon, transfer: BankIcon, other: WalletIcon });
