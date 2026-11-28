import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Package,
  Coins,
  CalendarDays,
  RefreshCw,
  CheckCircle2,
  ChevronRight,
  Handshake,
  Hourglass,
} from "@/components/ui/phosphor-icons";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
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
      return `${t("Owes")} ${money(r.amount)}${r.date ? ` · ${formatDate(r.date)}` : ""}`;
    case "bill_due":
      return `${t("Unpaid bill")}: ${money(r.amount)}`;
    case "appointment":
      return t("Upcoming appointment");
    case "recurring_due":
      return `${r.meta?.overdue ? t("Overdue") : t("Due")} ${money(r.amount)}${r.date ? ` · ${formatDate(r.date)}` : ""}`;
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
  { icon: typeof Package; group: GroupKey; route: (r: Reminder) => string }
> = {
  low_stock: { icon: Package, group: "stock", route: () => "/operations/inventory" },
  receivable: {
    icon: Coins,
    group: "collect",
    route: (r) => (r.meta?.customerId ? `/operations/customers/customer/${r.meta.customerId}` : "/operations/sales"),
  },
  bill_due: { icon: Coins, group: "pay", route: () => "/operations/suppliers-orders?tab=bills" },
  appointment: { icon: CalendarDays, group: "schedule", route: () => "/operations/appointments" },
  recurring_due: { icon: RefreshCw, group: "pay", route: () => "/operations/suppliers-orders?tab=bills" },
  // The lot's item, with its lots open; the lead, open to move its follow-up.
  expiring_lot: { icon: Hourglass, group: "stock", route: (r) => `/operations/inventory?lots=${r.entityId}` },
  follow_up: { icon: Handshake, group: "schedule", route: (r) => `/operations/crm?lead=${r.entityId}` },
};

// What to do about a reminder, in the order money and stock are chased.
type GroupKey = "collect" | "pay" | "stock" | "schedule";
const GROUPS: Array<{ key: GroupKey; title: string }> = [
  { key: "collect", title: "To collect" },
  { key: "pay", title: "To pay" },
  { key: "stock", title: "Stock" },
  { key: "schedule", title: "Schedule" },
];
/** How many of a group show before "Show all". */
const GROUP_PREVIEW = 3;

// Reminders derived by the local service (reminders.listReminders): low stock,
// overdue receivables, unpaid bills, upcoming appointments, due recurring
// expenses, expiring lots and due follow-ups. Grouped by what is done about
// them; each row opens the record where it is resolved.
export function NeedsAttentionCard() {
  const navigate = useNavigate();
  const { formatAmount } = useOrganizationCurrency();
  const { data, isPending } = useRpcQuery<{
    reminders: Reminder[];
    counts: { total: number; warning: number };
  }>(api.reminders.listReminders, {});

  const reminders = useMemo(() => data?.reminders ?? [], [data?.reminders]);
  const groups = useMemo(
    () =>
      GROUPS.map((group) => ({
        ...group,
        // What is overdue or out leads its group.
        reminders: reminders
          .filter((r) => CATEGORY_META[r.category]?.group === group.key)
          .sort((a, b) => Number(b.severity === "warning") - Number(a.severity === "warning")),
      })).filter((group) => group.reminders.length > 0),
    [reminders],
  );
  const [openGroups, setOpenGroups] = useState<ReadonlySet<GroupKey>>(new Set());

  return (
    <Card role="region" aria-labelledby="needs-attention-title">
      <CardHeader>
        <CardTitle id="needs-attention-title" className="flex items-center gap-2">
          {t("Needs attention")}
          {reminders.length > 0 ? (
            <Badge icon={null} variant="secondary">
              {reminders.length}
            </Badge>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isPending && !data ? (
          <div aria-busy="true" className="grid gap-x-8 gap-y-3 xl:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-4" />
            ))}
          </div>
        ) : reminders.length === 0 ? (
          <p className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground">
            <CheckCircle2 className="size-4 text-success" aria-hidden />
            {t("All clear — nothing needs your attention.")}
          </p>
        ) : (
          // Side by side only where a row's detail (amount, date) still fits beside its title.
          <div className="grid gap-x-8 gap-y-5 xl:grid-cols-2">
            {groups.map((group) => {
              const open = openGroups.has(group.key);
              const shown = open ? group.reminders : group.reminders.slice(0, GROUP_PREVIEW);
              const hidden = group.reminders.length - GROUP_PREVIEW;
              return (
                <section key={group.key} aria-labelledby={`attention-${group.key}`} className="min-w-0">
                  <h4
                    id={`attention-${group.key}`}
                    className="flex items-baseline gap-2 px-2 pb-1 text-[0.8125rem] font-semibold"
                  >
                    {t(group.title)}
                    <span className="font-mono text-xs font-normal tabular-nums text-muted-foreground">
                      {group.reminders.length}
                    </span>
                  </h4>
                  <ul>
                    {shown.map((r) => {
                      const meta = CATEGORY_META[r.category];
                      const Icon = meta.icon;
                      return (
                        <li key={r.id}>
                          <button
                            type="button"
                            onClick={() => navigate(meta.route(r))}
                            className="group/row flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-[0.8125rem] transition-colors duration-fast hover:bg-secondary"
                          >
                            {/* Colour is the status: what is overdue or out takes the warning tone. */}
                            <Icon
                              aria-hidden
                              className={cn(
                                "size-4 shrink-0",
                                r.severity === "warning"
                                  ? "text-[hsl(var(--warning-foreground))]"
                                  : "text-muted-foreground",
                              )}
                            />
                            <span className="min-w-0 shrink truncate font-medium">{r.title}</span>
                            <span className="min-w-0 flex-1 truncate text-muted-foreground">
                              {formatDetail(r, formatAmount)}
                            </span>
                            <ChevronRight
                              aria-hidden
                              className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover/row:opacity-100 group-focus-visible/row:opacity-100"
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {hidden > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="ml-0.5 text-muted-foreground"
                      aria-expanded={open}
                      onClick={() =>
                        setOpenGroups((current) => {
                          const next = new Set(current);
                          if (!next.delete(group.key)) next.add(group.key);
                          return next;
                        })
                      }
                    >
                      {open ? t("Show fewer") : t("Show all {{count}}").replace("{{count}}", String(group.reminders.length))}
                    </Button>
                  ) : null}
                </section>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
