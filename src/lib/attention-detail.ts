// One Needs attention item's title and detail line, worded in the window's
// language from the facts the local service computed (reminders.listReminders).
// The dashboard's Needs attention card and the notification center's
// attention rows share them.
import { formatDate, formatMoney, formatNumber } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { defineVocabulary } from "@/lib/vocabulary";
import { walkInLabel } from "@/lib/walk-in";
import { APPOINTMENT_TYPES, type AttentionFacts } from "@/shared/vocabularies";

const APPOINTMENT_TYPE_LABEL = defineVocabulary(APPOINTMENT_TYPES.entries).label;

/** The title: the record's own name, else what lists call such a record (a walk-in customer, the appointment's type), else its id. */
export function formatAttentionTitle(r: AttentionFacts): string {
  if (r.name) return r.name;
  if (r.category === "receivable") return walkInLabel();
  if (r.category === "appointment") return APPOINTMENT_TYPE_LABEL(r.meta.appointmentType);
  return r.entityId ?? "";
}

/** The detail line, from the facts the service sent (it sends no text of its own). */
export function formatAttentionDetail(r: AttentionFacts): string {
  // An amount is shown in its record's currency.
  const money = (facts: { amount: number; currency: string | null }) => formatMoney(facts.amount, facts.currency);
  const due = (facts: { amount: number; currency: string | null; date?: string }, overdue: boolean) =>
    `${labelValue(overdue ? t("Overdue") : t("Due"), money(facts))}${facts.date ? ` · ${formatDate(facts.date)}` : ""}`;
  switch (r.category) {
    case "low_stock": {
      const { stock, min } = r.meta;
      return stock <= 0 ? t("Out of stock") : labelValue(t("Low stock"), t("{{stock}} (min {{min}})", { stock: formatNumber(stock), min: formatNumber(min) }));
    }
    case "receivable":
      // A sale's own day after "Overdue" would read as the day it was due.
      return due(r.meta.noDueDate ? { ...r, date: undefined } : r, r.meta.overdue ?? true);
    case "bill_due":
      return r.meta ? due(r, r.meta.overdue) : labelValue(t("Unpaid expense"), money(r));
    case "appointment":
      return t("Upcoming appointment");
    case "recurring_due":
      return due(r, r.meta.overdue);
    case "recurring_sale":
      // Named by its customer, like the money they owe already: it says that this one is still to be made.
      return `${t("Recurring sale")} · ${due(r, r.meta.overdue)}`;
    case "expiring_lot":
      return `${r.meta.expired ? t("Expired lot") : t("Expiring lot")} · ${r.meta.lotNumber} (${formatNumber(r.meta.quantity)}) · ${formatDate(r.date)}`;
    case "follow_up":
      return `${t("Follow-up due")} · ${formatDate(r.date)}`;
    default:
      return "";
  }
}
