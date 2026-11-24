import { CheckCircle2, CircleOff, Loader2 } from "@/components/ui/phosphor-icons";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import type { BroToolEnd, BroToolStart } from "@/lib/bro-client";

// Human labels for each read tool (mirrors worker/src/bro/tools.ts names).
const TOOL_LABELS: Record<string, string> = {
  list_customers: "Looking up customers",
  list_products_and_services: "Looking up products & services",
  list_inventory_items: "Looking up inventory",
  list_low_stock_items: "Checking low stock",
  list_suppliers: "Looking up suppliers",
  list_purchase_orders: "Looking up purchase orders",
  list_sales: "Looking up sales",
  list_invoices: "Looking up invoices",
  list_vehicles: "Looking up vehicles",
  list_repair_orders: "Looking up repair orders",
  list_appointments: "Looking up appointments",
  list_recent_activity: "Reviewing recent activity",
  // Write tools (shown while executing an approved action).
  save_customer: "Saving customer",
  save_supplier: "Saving supplier",
  save_inventory_item: "Saving inventory item",
  record_stock_movement: "Recording stock movement",
  save_product_or_service: "Saving product / service",
  save_expense_bill: "Recording expense bill",
};

const rowCount = (result: unknown): number | null => {
  if (Array.isArray(result)) return result.length;
  if (result && typeof result === "object") {
    const r = result as Record<string, unknown>;
    if (Array.isArray(r.rows)) return r.rows.length;
    if (Array.isArray(r.entries)) return r.entries.length;
    if (Array.isArray(r.items)) return r.items.length;
  }
  return null;
};

interface BroToolCardProps {
  tool: BroToolStart | BroToolEnd;
  done: boolean;
}

export function BroToolCard({ tool, done }: BroToolCardProps) {
  const label = t(TOOL_LABELS[tool.name] ?? tool.name);
  const end = done ? (tool as BroToolEnd) : null;
  const ok = end?.ok ?? true;
  const count = end ? rowCount(end.result) : null;

  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md border px-3 py-2 text-xs",
        !done && "border-border bg-muted/40 text-muted-foreground",
        done && ok && "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
        done && !ok && "border-destructive/30 bg-destructive/10 text-destructive",
      )}
    >
      {!done ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
      ) : ok ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <CircleOff className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="min-w-0 flex-1 truncate font-medium">{label}</span>
      {count != null ? (
        <span className="shrink-0 tabular-nums opacity-80">
          {count} {count === 1 ? t("result") : t("results")}
        </span>
      ) : null}
    </div>
  );
}
