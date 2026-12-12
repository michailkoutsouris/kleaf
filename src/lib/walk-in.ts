import { t } from "@/lib/i18n";

/** What screens call a record with no customer: the term its documents print (document-wording's walkInCustomer). */
export const walkInLabel = () => t("Walk-in customer");
/** A record's customer as screens name it: its stored name, else the walk-in term. */
export const customerOrWalkIn = (name: string | null | undefined) => name?.trim() || walkInLabel();
