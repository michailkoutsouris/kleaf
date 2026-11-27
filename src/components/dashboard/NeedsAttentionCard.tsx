import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Package,
  Coins,
  CalendarDays,
  RefreshCw,
  CheckCircle2,
  Handshake,
  Hourglass,
} from "@/components/ui/phosphor-icons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

type ReminderCategory =
  | "low_stock"
  | "receivable"
  | "bill_due"
  | "appointment"
  | "recurring_due"
  | "expiring_lot"
  | "follow_up";

interface Reminder {
  id: string;
  category: ReminderCategory;
  severity: "info" | "warning";
  title: string;
  detail: string;
  entityId?: string;
  amount?: number;
  date?: string;
  meta?: Record<string, number | string | boolean>;
}

function formatDetail(r: Reminder, money: (amount: number | undefined) => string): string {
  switch (r.category) {
    case "low_stock": {
      const stock = Number(r.meta?.stock ?? 0);
      const min = Number(r.meta?.min ?? 0);
      return stock <= 0
        ? t("Out of stock")
        : `${t("Low stock")}: ${stock} (${t("min")} ${min})`;
    }
    case "receivable":
      return `${t("Owes")} ${money(r.amount)}${r.date ? ` · ${r.date}` : ""}`;
    case "bill_due":
      return `${t("Unpaid bill")}: ${money(r.amount)}`;
    case "appointment":
      return t("Upcoming appointment");
    case "recurring_due":
      return `${r.meta?.overdue ? t("Overdue") : t("Due")} ${money(r.amount)} · ${r.date ?? ""}`;
    case "expiring_lot":
      return `${t("Expiring lot")} · ${r.meta?.lotNumber} (${r.meta?.quantity}) · ${formatDate(r.date)}`;
    case "follow_up":
      return `${t("Follow-up due")} · ${formatDate(r.date)}`;
    default:
      return r.detail;
  }
}

const CATEGORY_META: Record<
  ReminderCategory,
  { icon: typeof Package; route: (r: Reminder) => string }
> = {
  low_stock: { icon: Package, route: () => "/operations/inventory" },
  receivable: {
    icon: Coins,
    route: (r) => (r.meta?.customerId ? `/operations/customers/customer/${r.meta.customerId}` : "/operations/sales"),
  },
  bill_due: { icon: Coins, route: () => "/operations/suppliers-orders?tab=bills" },
  appointment: { icon: CalendarDays, route: () => "/operations/appointments" },
  recurring_due: { icon: RefreshCw, route: () => "/operations/suppliers-orders?tab=bills" },
  // The lot's item, with its lots open; the lead, open to move its follow-up.
  expiring_lot: { icon: Hourglass, route: (r) => `/operations/inventory?lots=${r.entityId}` },
  follow_up: { icon: Handshake, route: (r) => `/operations/crm?lead=${r.entityId}` },
};

// Reminders derived by the local service (reminders.listReminders): low stock,
// overdue receivables, unpaid bills, upcoming appointments, due recurring
// expenses, expiring lots and due follow-ups.
export function NeedsAttentionCard() {
  const navigate = useNavigate();
  const { formatAmount } = useOrganizationCurrency();
  const { data } = useRpcQuery<{
    reminders: Reminder[];
    counts: { total: number; warning: number };
  }>(api.reminders.listReminders, {});

  const reminders = useMemo(() => data?.reminders ?? [], [data?.reminders]);
  const warningCount = data?.counts.warning ?? 0;


  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-500" />
          {t("Needs attention")}
          {reminders.length > 0 ? (
            <Badge
              icon={null}
              variant={warningCount > 0 ? "destructive" : "secondary"}
            >
              {reminders.length}
            </Badge>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {reminders.length === 0 ? (
          <div className="flex items-center gap-2 rounded-md border border-border bg-secondary/30 px-3 py-4 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
            {t("All clear — nothing needs your attention.")}
          </div>
        ) : (
          <ul className="space-y-1.5">
            {reminders.slice(0, 12).map((r) => {
              const meta = CATEGORY_META[r.category];
              const Icon = meta.icon;
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => navigate(meta.route(r))}
                    className="flex w-full items-center gap-3 rounded-md border border-border bg-secondary/20 px-3 py-2 text-left transition-colors hover:bg-secondary/50"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${
                        r.severity === "warning"
                          ? "border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-500"
                          : "border-[rgb(var(--korvin-page-accent-rgb)_/_0.2)] bg-[rgb(var(--korvin-page-accent-rgb)_/_0.1)] text-[rgb(var(--korvin-page-accent-rgb))]"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {r.title}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {formatDetail(r, formatAmount)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
