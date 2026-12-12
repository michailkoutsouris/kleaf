// One Needs attention item's detail line, worded in the window's language from
// what the local service computed (reminders.listReminders). The dashboard's
// Needs attention card and the notification center's attention rows share it.
import { formatDate, formatMoney, formatNumber } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import type { AttentionFacts } from "@/shared/vocabularies";

/** The detail line, from the facts the service sent (it sends no text of its own). */
export function formatAttentionDetail(r: AttentionFacts): string {
  // An amount is shown in its record's currency.
  const money = (facts: { amount: number; currency: string | null }) => formatMoney(facts.amount, facts.currency);
  switch (r.category) {
    case "low_stock": {
      const { stock, min } = r.meta;
      return stock <= 0 ? t("Out of stock") : labelValue(t("Low stock"), t("{{stock}} (min {{min}})", { stock: formatNumber(stock), min: formatNumber(min) }));
    }
    case "receivable":
      return `${t("Owes {{amount}}", { amount: money(r) })}${r.date ? ` · ${formatDate(r.date)}` : ""}`;
    case "bill_due":
      return labelValue(t("Unpaid bill"), money(r));
    case "appointment":
      return t("Upcoming appointment");
    case "recurring_due":
      return `${labelValue(r.meta.overdue ? t("Overdue") : t("Due"), money(r))}${r.date ? ` · ${formatDate(r.date)}` : ""}`;
    case "expiring_lot":
      return `${r.meta.expired ? t("Expired lot") : t("Expiring lot")} · ${r.meta.lotNumber} (${formatNumber(r.meta.quantity)}) · ${formatDate(r.date)}`;
    case "follow_up":
      return `${t("Follow-up due")} · ${formatDate(r.date)}`;
    default:
      return "";
  }
}
