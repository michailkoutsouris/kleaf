import { useEffect, useMemo, useState } from "react";

import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FilterToolbar } from "@/components/ui/data-table/data-table-toolbar";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import {
  type FilterSection,
  type FilterValues,
} from "@/components/ui/table-filters";
import {
  RotateCcw,
  Pencil,
  PlusCircle,
  Trash2,
  Monitor,
  AlertTriangle,
  CalendarGlyph,
  CheckCircle2,
  Clock,
  X,
} from "@/components/ui/phosphor-icons";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import { toast } from "@/hooks/use-toast";
import { rpcQuery } from "@/lib/rpc-client";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { queryClient } from "@/lib/query-client";
import { reverseActivity } from "@/lib/storage";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { cn } from "@/lib/utils";

type ActivityAction = "create" | "update" | "delete" | "reverse";

interface ActivityEntry {
  id: string;
  createdAt: number;
  /** Where the change came from: "desktop", "browser" or "mcp:<agent name>". */
  changeSource: string | null;
  action: ActivityAction;
  entityType: string;
  entityPublicId: string | null;
  entityLabel: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reversedAt: number | null;
  reversalOfId: string | null;
  reversible: boolean;
}

interface ReverseBlocker {
  label: string;
  count: number;
}

interface ReverseAnalysis {
  entryId: string;
  action: string;
  entityType: string;
  entityPublicId: string | null;
  entityLabel: string | null;
  alreadyReversed: boolean;
  reversible: boolean;
  canReverse: boolean;
  blockers: ReverseBlocker[];
  reason: string | null;
}

// Localized display name per entity type (entity_type stored snake_case).
const ENTITY_TYPE_LABELS: Record<string, string> = {
  customer: "Customer",
  customer_import: "Customer import",
  supplier_import: "Supplier import",
  catalog_import: "Catalog import",
  opening_stock_import: "Opening stock import",
  vehicle: "Vehicle",
  inventory_item: "Inventory item",
  inventory_supplier: "Supplier",
  inventory_category: "Category",
  product_service: "Product / service",
  customer_sale: "Sale",
  invoice: "Invoice",
  fiscal_document: "Recorded fiscal document",
  purchase_order: "Purchase order",
  service_appointment: "Appointment",
  repair_order: "Repair order",
  booking: "Booking",
  rental_agreement: "Rental",
  vehicle_sales_listing: "Vehicle listing",
  register_closure: "Register closure",
  settings: "Settings",
  personnel: "Personnel",
  work_shift: "Shift",
  location: "Location",
  quote: "Quote",
  lead: "Lead",
  lead_activity: "Lead activity",
  price_list: "Price list",
  recurring_expense: "Recurring expense",
  calendar_event: "Calendar event",
  calendar_source: "Calendar",
  vehicle_check_in: "Check-in entry",
  inventory_serial: "Serial number",
  product_component: "Product component",
  bundle_component: "Bundle component",
  product_supplier: "Supplier link",
};
const entityTypeLabel = (type: string) =>
  t(ENTITY_TYPE_LABELS[type] ?? type.replace(/_/g, " "));

const ACTION_META: Record<
  ActivityAction,
  { label: string; Icon: typeof PlusCircle; pill: string }
> = {
  create: {
    label: "Created",
    Icon: PlusCircle,
    pill: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
  update: {
    label: "Updated",
    Icon: Pencil,
    pill: "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  delete: {
    label: "Deleted",
    Icon: Trash2,
    pill: "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  reverse: {
    label: "Reversed",
    Icon: RotateCcw,
    pill: "border-slate-500/25 bg-slate-500/10 text-slate-700 dark:text-slate-300",
  },
};

const META_FIELDS = new Set([
  "id",
  "public_id",
  "organization_id",
  "store_id",
  "created_at",
  "updated_at",
  "sync_id",
  "version",
  "created_by_user_id",
  "updated_by_user_id",
  "deleted_at",
  "deleted_by_user_id",
  "avatar_key",
]);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const humanizeField = (key: string) =>
  key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const formatValue = (v: unknown): string => {
  if (v == null || v === "") return "—";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > 48 ? `${s.slice(0, 48)}…` : s;
};

interface FieldDiff {
  key: string;
  label: string;
  before: string;
  after: string;
}

// Changed business fields between two snapshots (skips meta + uuid refs).
const diffFields = (
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): FieldDiff[] => {
  if (!before || !after) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: FieldDiff[] = [];
  for (const key of keys) {
    if (META_FIELDS.has(key)) continue;
    const b = before[key];
    const a = after[key];
    if (JSON.stringify(b) === JSON.stringify(a)) continue;
    if (typeof b === "string" && UUID_RE.test(b)) continue;
    if (typeof a === "string" && UUID_RE.test(a)) continue;
    out.push({
      key,
      label: humanizeField(key),
      before: formatValue(b),
      after: formatValue(a),
    });
  }
  return out.slice(0, 6);
};

const reverseExplanation = (action: string, entityType?: string): string => {
  // Invoices carry a legal sequential number, so reverse-of-create voids the
  // document instead of removing it.
  if (action === "create" && entityType === "customer_import") {
    return t("This removes every customer this import created.");
  }
  if (action === "create" && entityType === "supplier_import") {
    return t("This removes every supplier this import created.");
  }
  if (action === "create" && entityType === "catalog_import") {
    return t("This removes every catalog item this import created.");
  }
  if (action === "create" && entityType === "opening_stock_import") {
    return t(
      "This removes the stock movements this import recorded and the items it created, and puts every stock level back to what it was before.",
    );
  }
  if (action === "create" && entityType === "invoice") {
    return t("This cancels the invoice. The numbered document is kept and marked as cancelled.");
  }
  switch (action) {
    case "create":
      return t("This removes the record that was created.");
    case "update":
      return t("This restores the values from before the change.");
    case "delete":
      return t("This restores the deleted record.");
    default:
      return "";
  }
};

const reasonMessage = (reason: string | null | undefined): string => {
  switch (reason) {
    case "not_found":
      return t("This entry no longer exists.");
    case "entity_not_reversible":
      return t("This kind of action can't be reversed here — undo it from its own page.");
    case "already_reversed":
      return t("This action has already been reversed.");
    case "is_reversal":
      return t("A reversal can't itself be reversed.");
    default:
      return t("This action couldn't be reversed.");
  }
};

/** History shows the change source where it used to show a person. */
const changeSourceLabel = (source: string | null) => {
  if (source === "desktop") return t("Desktop app");
  if (source === "browser") return t("Browser view");
  if (source?.startsWith("mcp:")) return `MCP: ${source.slice(4)}`;
  return t("Unknown");
};

const HistoryService = () => {
  const { data, isPending } = useRpcQuery<{ entries?: ActivityEntry[] }>(
    api.activity.list,
    { limit: 200 },
  );

  const isInitialLoading = isPending;
  const hasResolvedOnce = data !== undefined;

  const entries = useMemo<ActivityEntry[]>(() => data?.entries ?? [], [data]);

  const stats = useMemo(() => {
    const dayAgo = Date.now() - 86_400_000;
    let reversible = 0;
    let reversed = 0;
    let last24h = 0;
    for (const e of entries) {
      if (e.reversedAt != null) reversed++;
      else if (e.reversible && e.action !== "reverse") reversible++;
      if (e.createdAt >= dayAgo) last24h++;
    }
    return { total: entries.length, reversible, reversed, last24h };
  }, [entries]);

  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<FilterValues>({
    action: [],
    entityType: [],
  });

  // Filter options derived from the data so only relevant actions/types show.
  const filterSections = useMemo<FilterSection[]>(() => {
    const actionsSeen = new Set(entries.map((e) => e.action));
    const typesSeen = new Set(entries.map((e) => e.entityType));
    const sections: FilterSection[] = [];
    const actionOptions = (["create", "update", "delete", "reverse"] as const)
      .filter((a) => actionsSeen.has(a))
      .map((a) => ({ value: a, label: t(ACTION_META[a].label) }));
    if (actionOptions.length) {
      sections.push({ key: "action", title: t("Action"), options: actionOptions });
    }
    const typeOptions = [...typesSeen]
      .map((tp) => ({ value: tp, label: entityTypeLabel(tp) }))
      .sort((l, r) => l.label.localeCompare(r.label));
    if (typeOptions.length) {
      sections.push({ key: "entityType", title: t("Type"), options: typeOptions });
    }
    return sections;
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const actionFilter = filters.action ?? [];
    const typeFilter = filters.entityType ?? [];
    return entries.filter((e) => {
      if (actionFilter.length && !actionFilter.includes(e.action)) return false;
      if (typeFilter.length && !typeFilter.includes(e.entityType)) return false;
      if (q) {
        const hay =
          `${e.entityLabel ?? ""} ${e.entityPublicId ?? ""} ${changeSourceLabel(e.changeSource)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, searchQuery, filters]);

  const [target, setTarget] = useState<ActivityEntry | null>(null);
  const [analysis, setAnalysis] = useState<ReverseAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [reversing, setReversing] = useState(false);

  useEffect(() => {
    document.title = `LM Korvin - ${t("History")}`;
  }, []);

  const openReverse = async (entry: ActivityEntry) => {
    setTarget(entry);
    setAnalysis(null);
    setAnalyzing(true);
    try {
      const result = await rpcQuery<ReverseAnalysis>(api.activity.reverseAnalyze, {
        id: entry.id,
      });
      setAnalysis(result);
    } catch {
      toast({
        title: t("Couldn't check this action"),
        description: t("We couldn't load this action's details. Please try again."),
        variant: "destructive",
      });
      setTarget(null);
    } finally {
      setAnalyzing(false);
    }
  };

  const confirmReverse = async () => {
    if (!target) return;
    setReversing(true);
    try {
      const result = await reverseActivity(target.id);

      if (result?.reversed) {
        toast({
          title: t("Action reversed"),
          description: t("The change has been undone and the record restored."),
        });
        setTarget(null);
        // A reversal restores/removes real records across domains, so refresh
        // every cached query, not just the activity list.
        void queryClient.invalidateQueries({ queryKey: ["rpc"] });
      } else if (result?.blockers && result.blockers.length > 0) {
        setAnalysis((prev) =>
          prev ? { ...prev, canReverse: false, blockers: result.blockers! } : prev,
        );
      } else if (result?.alreadyReversed) {
        toast({
          title: t("Already reversed"),
          description: t("This action has already been reversed, so nothing changed."),
        });
        setTarget(null);
        void queryClient.invalidateQueries({ queryKey: ["rpc"] });
      } else {
        toast({
          title: t("Couldn't reverse this action"),
          description: reasonMessage(result?.reason),
          variant: "destructive",
        });
        setTarget(null);
      }
    } catch {
      toast({
        title: t("Couldn't reverse this action"),
        description: t("Something went wrong while reversing. Please try again."),
        variant: "destructive",
      });
    } finally {
      setReversing(false);
    }
  };

  const renderEntry = (entry: ActivityEntry) => {
    const meta = ACTION_META[entry.action] ?? ACTION_META.update;
    const { Icon } = meta;
    const diffs = entry.action === "update" ? diffFields(entry.before, entry.after) : [];
    const isReversed = entry.reversedAt != null;
    const canReverseHere =
      entry.reversible && entry.action !== "reverse" && !isReversed;

    return (
      <Card key={entry.id} className="border-border bg-card">
        <CardContent className="p-3.5">
          <div className="flex items-center gap-3">
            <span
              className={cn(
                "flex h-[var(--control-h)] w-[var(--control-h)] shrink-0 items-center justify-center rounded-md border",
                meta.pill,
              )}
              aria-hidden="true"
            >
              <Icon className="h-[18px] w-[18px]" weight="bold" />
            </span>

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="text-sm font-medium text-foreground">
                  {t(meta.label)} · {entityTypeLabel(entry.entityType)}
                </span>
                {entry.entityLabel ? (
                  <span className="truncate text-sm text-foreground/90">
                    {entry.entityLabel}
                  </span>
                ) : null}
                {isReversed ? (
                  <span className="rounded-full border border-slate-500/25 bg-slate-500/10 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    {t("Reversed")}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {entry.entityPublicId ? (
                  <span className="font-mono">{entry.entityPublicId}</span>
                ) : null}
                <span className="inline-flex items-center gap-1">
                  <Monitor className="h-3 w-3" />
                  {changeSourceLabel(entry.changeSource)}
                </span>
                <span>·</span>
                <time dateTime={new Date(entry.createdAt).toISOString()}>
                  {formatDate(entry.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                </time>
              </div>
            </div>

            {canReverseHere ? (
              // Tablet/desktop: inline in the row. On mobile it moves to a
              // full-width button at the bottom of the card (below).
              <Button
                variant="outline"
                size="settings-action"
                className="hidden shrink-0 md:inline-flex"
                onClick={() => void openReverse(entry)}
              >
                <RotateCcw className="mr-2 h-4 w-4" />
                {t("Reverse")}
              </Button>
            ) : null}
          </div>

          {diffs.length > 0 ? (
            <div className="mt-2.5 space-y-1 rounded-md bg-secondary/40 px-2.5 py-2 text-xs">
              {diffs.map((d) => (
                <div key={d.key} className="flex flex-wrap items-baseline gap-x-1.5">
                  <span className="font-medium text-foreground">{d.label}:</span>
                  <span className="text-muted-foreground line-through">{d.before}</span>
                  <span className="text-muted-foreground">→</span>
                  <span className="text-foreground">{d.after}</span>
                </div>
              ))}
            </div>
          ) : null}

          {canReverseHere ? (
            <Button
              variant="outline"
              size="settings-action"
              className="mt-2.5 w-full md:hidden"
              onClick={() => void openReverse(entry)}
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              {t("Reverse")}
            </Button>
          ) : null}
        </CardContent>
      </Card>
    );
  };

  const blocked = analysis != null && !analysis.canReverse && analysis.blockers.length > 0;

  return (
    <ServicePageShell
      kicker={
        entries.length > 0
          ? `${entries.length} ${entries.length === 1 ? t("action") : t("actions")}`
          : undefined
      }
      title={t("History")}
      description={t(
        "Every action taken in your organization. Owners and admins can reverse a change when nothing depends on it.",
      )}
      backgroundClassName={OPERATION_PAGE_ACCENTS.history}
      showInitialSkeleton={isInitialLoading && entries.length === 0}
      initialSkeleton={<ServicePageInitialSkeleton metricsCount={4} />}
      metrics={
        <div className="korvin-metric-grid">
          <MetricTile
            title={t("Total actions")}
            value={<span className="font-mono tabular-nums">{stats.total}</span>}
            icon={Clock}
          />
          <MetricTile
            title={t("Reversible")}
            value={<span className="font-mono tabular-nums">{stats.reversible}</span>}
            icon={RotateCcw}
          />
          <MetricTile
            title={t("Reversed")}
            value={<span className="font-mono tabular-nums">{stats.reversed}</span>}
            icon={CheckCircle2}
          />
          <MetricTile
            title={t("Last 24 hours")}
            value={<span className="font-mono tabular-nums">{stats.last24h}</span>}
            icon={CalendarGlyph}
          />
        </div>
      }
      showEmptyState={hasResolvedOnce && entries.length === 0}
      emptyState={
        <Card>
          <CardContent className="py-10">
            <EmptyState
              icon={<StaticModuleIcon module="history" className="h-10 w-10" />}
              title={t("No activity recorded yet.")}
              description={t(
                "Actions taken across your organization will appear here as they happen.",
              )}
            />
          </CardContent>
        </Card>
      }
    >
      <div className="space-y-4 section-change">
        <SectionHeader title={t("All actions")} />
        <FilterToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("Search by entity, ID or person…")}
          filters={filterSections}
          filterValues={filters}
          onFiltersChange={setFilters}
          summary={t("Showing {{shown}} of {{total}} actions")
            .replace("{{shown}}", String(filteredEntries.length))
            .replace("{{total}}", String(entries.length))}
        />
        {filteredEntries.length === 0 ? (
          <Card>
            <CardContent className="py-10">
              <EmptyState
                icon={<StaticModuleIcon module="history" className="h-10 w-10" />}
                title={t("No matching actions")}
                description={t("Try adjusting your search or filters.")}
              />
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-2.5">{filteredEntries.map(renderEntry)}</div>
        )}
      </div>

      <Dialog open={target != null} onOpenChange={(open) => !open && setTarget(null)}>
        <FormDialogShell
          title={t("Reverse action?")}
          description={
            target
              ? `${t(ACTION_META[target.action]?.label ?? "Updated")} · ${entityTypeLabel(target.entityType)}${target.entityLabel ? ` — ${target.entityLabel}` : ""}`
              : undefined
          }
          contentClassName="sm:max-w-md"
          allowDismiss
        >
          {analyzing ? (
            <p className="py-2 text-sm text-muted-foreground">
              {t("Checking dependencies…")}
            </p>
          ) : blocked ? (
            <div className="space-y-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
              <div className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4" />
                {t("Can't reverse — other records depend on it")}
              </div>
              <ul className="space-y-0.5 pl-6 text-sm text-foreground/90">
                {analysis?.blockers.map((b) => (
                  <li key={b.label} className="list-disc">
                    {b.count} × {t(b.label)}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                {t("Remove or reverse those first, then try again.")}
              </p>
            </div>
          ) : (
            <p className="py-1 text-sm text-muted-foreground">
              {target ? reverseExplanation(target.action, target.entityType) : ""}
            </p>
          )}

          <FormDialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)} disabled={reversing}>
              <X className="h-4 w-4" />
              {blocked ? t("Close") : t("Cancel")}
            </Button>
            {!blocked && !analyzing ? (
              <Button onClick={() => void confirmReverse()} disabled={reversing}>
                <RotateCcw className="mr-2 h-4 w-4" />
                {reversing ? t("Reversing…") : t("Reverse")}
              </Button>
            ) : null}
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </ServicePageShell>
  );
};

export default HistoryService;
