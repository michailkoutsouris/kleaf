// One Needs attention item's detail line, worded in the window's language from
// what the local service computed (reminders.listReminders). The dashboard's
// Needs attention card and the notification center's attention rows share it.
import { formatDate, formatNumber } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import type { RpcResult } from "@/lib/rpc-api";

/** The Needs attention categories, as reminders.listReminders gives them. */
export type AttentionCategory = RpcResult<"reminders.listReminders">["reminders"][number]["category"];

export interface AttentionFacts {
  category: string;
  amount?: number;
  date?: string;
  meta?: Record<string, number | string | boolean>;
}

/** The detail line, from the facts the service sent (it sends no text of its own). */
export function formatAttentionDetail(r: AttentionFacts, money: (amount: number | undefined) => string): string {
  switch (r.category as AttentionCategory) {
    case "low_stock": {
      const stock = Number(r.meta?.stock ?? 0);
      const min = Number(r.meta?.min ?? 0);
      return stock <= 0 ? t("Out of stock") : labelValue(t("Low stock"), t("{{stock}} (min {{min}})", { stock: formatNumber(stock), min: formatNumber(min) }));
    }
    case "receivable":
      return `${t("Owes {{amount}}", { amount: money(r.amount) })}${r.date ? ` · ${formatDate(r.date)}` : ""}`;
    case "bill_due":
      return labelValue(t("Unpaid bill"), money(r.amount));
    case "appointment":
      return t("Upcoming appointment");
    case "recurring_due":
      return `${r.meta?.overdue ? t("Overdue") : t("Due")} ${money(r.amount)}${r.date ? ` · ${formatDate(r.date)}` : ""}`;
    case "expiring_lot":
      return `${t("Expiring lot")} · ${r.meta?.lotNumber} (${formatNumber(Number(r.meta?.quantity ?? 0))}) · ${formatDate(r.date)}`;
    case "follow_up":
      return `${t("Follow-up due")} · ${formatDate(r.date)}`;
    default:
      return "";
  }
}
