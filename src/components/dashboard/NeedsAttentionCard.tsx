import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Package,
  Euro,
  CalendarDays,
  RefreshCw,
  CheckCircle2,
} from "@/components/ui/phosphor-icons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { t } from "@/lib/i18n";
import { useAuth } from "@/context/AuthContext";

type ReminderCategory =
  | "low_stock"
  | "receivable"
  | "bill_due"
  | "appointment"
  | "recurring_due";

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

function formatDetail(r: Reminder): string {
  const money = (v: unknown) => `€${Number(v ?? 0).toFixed(2)}`;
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
    default:
      return r.detail;
  }
}

const CATEGORY_META: Record<
  ReminderCategory,
  { icon: typeof Package; route: string }
> = {
  low_stock: { icon: Package, route: "/operations/inventory" },
  receivable: { icon: Euro, route: "/operations/sales" },
  bill_due: { icon: Euro, route: "/operations/suppliers-orders?tab=bills" },
  appointment: { icon: CalendarDays, route: "/operations/appointments" },
  recurring_due: { icon: RefreshCw, route: "/operations/suppliers-orders?tab=bills" },
};

// Reminders derived server-side (reminders.listReminders) — low stock, overdue
// receivables, unpaid bills, upcoming appointments, due recurring expenses.
export function NeedsAttentionCard() {
  const navigate = useNavigate();
  const { hasOrganization } = useAuth();
  const { data } = useRpcQuery<{
    reminders: Reminder[];
    counts: { total: number; warning: number };
  }>(api.reminders.listReminders, {}, { enabled: hasOrganization });

  const reminders = useMemo(() => data?.reminders ?? [], [data?.reminders]);
  const warningCount = data?.counts.warning ?? 0;

  if (!hasOrganization) return null;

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
                    onClick={() => navigate(meta.route)}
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
                        {formatDetail(r)}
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
