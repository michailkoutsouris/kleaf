import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { ServicePageShell } from "@/components/services/ServicePageShell";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { ACTION_TONES } from "@/components/ui/actions-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CollapsibleRegion } from "@/components/ui/collapsible";
import {
  FilterToolbar,
  type FilterToolbarSection as FilterSection,
  type FilterValues,
} from "@/components/ui/data-table/data-table-toolbar";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { ArrowCounterClockwiseIcon, PencilIcon, PlusCircleIcon, TrashIcon, MonitorIcon, WarningIcon, CaretDownIcon, XIcon } from "@/components/ui/phosphor-icons";
import { PageSkeleton, Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState, StaleDataNotice } from "@/components/ui/state";
import { toast } from "@/hooks/use-toast";
import { rpcQuery } from "@/lib/rpc-client";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { reverseActivity } from "@/lib/storage";
import { businessDate, formatDate, hiddenAmount, isDiscreet, useBusinessTimeZone } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { ACTION_LABELS, activityEntityLabel } from "@/lib/activity-labels";
import { api } from "@/lib/rpc-api";
import { cn } from "@/lib/utils";
import { toastLinks } from "@/lib/toast-actions";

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

const entityTypeLabel = (type: string) => activityEntityLabel(type, t);

// Where a row with nothing to unfold leads: the record's own page, else its list.
const RECORD_PATHS: Record<string, (id: string) => string> = {
  customer: (id) => toastLinks.customer(id).to,
  inventory_supplier: (id) => toastLinks.supplier(id).to,
  vehicle: (id) => toastLinks.vehicle(id).to,
  invoice: (id) => toastLinks.invoice(id).to,
  lead: (id) => toastLinks.lead(id).to,
  inventory_item: () => toastLinks.inventory().to,
  inventory_category: () => toastLinks.inventory().to,
  inventory_serial: () => toastLinks.inventory().to,
  product_service: () => toastLinks.catalog().to,
  product_component: () => toastLinks.catalog().to,
  bundle_component: () => toastLinks.catalog().to,
  product_supplier: () => toastLinks.catalog().to,
  customer_sale: () => toastLinks.sales().to,
  purchase_order: () => toastLinks.orders().to,
  recurring_expense: () => toastLinks.expenses().to,
  service_appointment: () => toastLinks.appointments().to,
  booking: () => toastLinks.bookings().to,
  register_closure: () => toastLinks.registerClosures().to,
  personnel: () => toastLinks.personnel().to,
  work_shift: () => toastLinks.personnel().to,
  location: () => toastLinks.locations().to,
  quote: () => toastLinks.quotes().to,
  calendar_event: () => toastLinks.calendar().to,
  calendar_source: () => toastLinks.calendar().to,
  repair_order: () => toastLinks.vehicleTab("repair-orders").to,
  rental_agreement: () => toastLinks.vehicleTab("rentals").to,
  vehicle_sales_listing: () => toastLinks.vehicleTab("listings").to,
  vehicle_check_in: () => toastLinks.vehicleTab("check-in-log").to,
};

// The glyph tells the actions apart; only a deletion takes a colour, so a log
// of mostly "created" rows stays quiet.
const ACTION_META: Record<
  ActivityAction,
  { label: string; Icon: typeof PlusCircleIcon; tone: keyof typeof ACTION_TONES }
> = {
  create: { label: ACTION_LABELS.create, Icon: PlusCircleIcon, tone: "neutral" },
  update: { label: ACTION_LABELS.update, Icon: PencilIcon, tone: "neutral" },
  delete: { label: ACTION_LABELS.delete, Icon: TrashIcon, tone: "danger" },
  reverse: { label: ACTION_LABELS.reverse, Icon: ArrowCounterClockwiseIcon, tone: "neutral" },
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
  // Discreet mode: a snapshot does not say which of its figures are amounts, so none of them shows.
  if (isDiscreet() && (typeof v === "object" || /^-?\d+([.,]\d+)?$/.test(String(v)))) return hiddenAmount();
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

/** "Today", "Yesterday" or the day in full, for a business-day key (YYYY-MM-DD). */
const dayLabel = (day: string) => {
  if (day === businessDate()) return t("Today");
  if (day === businessDate(Date.now() - 86_400_000)) return t("Yesterday");
  return formatDate(`${day}T12:00:00`, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
};

const HistoryService = () => {
  const { data, isPending, error, refetch } = useRpcQuery<{ entries?: ActivityEntry[] }>(
    api.activity.list,
    { limit: 200 },
  );

  const hasResolvedOnce = data !== undefined;
  const entries = useMemo<ActivityEntry[]>(() => data?.entries ?? [], [data]);

  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<FilterValues>({
    action: [],
    entityType: [],
  });
  // Entries whose changed fields are open under their row.
  const [openEntryIds, setOpenEntryIds] = useState<ReadonlySet<string>>(new Set());
  const navigate = useNavigate();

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

  // The log reads newest first, one group per business day.
  const businessTimeZone = useBusinessTimeZone();
  const days = useMemo(() => {
    const groups: Array<{ day: string; entries: ActivityEntry[] }> = [];
    for (const entry of filteredEntries) {
      const day = businessDate(entry.createdAt);
      const last = groups[groups.length - 1];
      if (last?.day === day) last.entries.push(entry);
      else groups.push({ day, entries: [entry] });
    }
    return groups;
  }, [filteredEntries, businessTimeZone]);

  const [target, setTarget] = useState<ActivityEntry | null>(null);
  const [analysis, setAnalysis] = useState<ReverseAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [reversing, setReversing] = useState(false);

  useEffect(() => {
    document.title = `kleaf - ${t("History")}`;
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

  // One line per entry: what happened to what, where it came from and when,
  // then the way back. An edit's changed fields open under its row.
  const renderEntry = (entry: ActivityEntry) => {
    const meta = ACTION_META[entry.action] ?? ACTION_META.update;
    const { Icon } = meta;
    const diffs = entry.action === "update" ? diffFields(entry.before, entry.after) : [];
    const isReversed = entry.reversedAt != null;
    const canReverseHere =
      entry.reversible && entry.action !== "reverse" && !isReversed;
    const open = openEntryIds.has(entry.id);
    const what = `${t(meta.label)} · ${entityTypeLabel(entry.entityType)}`;
    const toggle = () =>
      setOpenEntryIds((current) => {
        const next = new Set(current);
        if (!next.delete(entry.id)) next.add(entry.id);
        return next;
      });
    const recordPath = entry.entityPublicId ? RECORD_PATHS[entry.entityType]?.(entry.entityPublicId) : undefined;
    // A click on the row: an edit unfolds its changes, a deletion offers its reversal, the rest open the record.
    const rowAction =
      diffs.length > 0
        ? toggle
        : entry.action === "delete"
          ? canReverseHere
            ? () => void openReverse(entry)
            : undefined
          : recordPath
            ? () => navigate(recordPath)
            : undefined;

    return (
      <li key={entry.id}>
        <div
          className={cn(
            "flex min-h-11 items-center gap-3 px-3 py-1.5 text-control",
            rowAction && "cursor-pointer transition-colors duration-fast hover:bg-fill-hover",
          )}
          onClick={
            rowAction
              ? (event) => {
                  // The row's own buttons do their own thing.
                  if (!(event.target as HTMLElement).closest("button, a")) rowAction();
                }
              : undefined
          }
        >
          <span
            className={cn("flex size-7 shrink-0 items-center justify-center rounded-sm border", ACTION_TONES[meta.tone])}
            aria-hidden="true"
          >
            <Icon className="size-3.5" />
          </span>

          <div className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="shrink-0 font-medium text-foreground">{what}</span>
            {entry.entityLabel ? <span className="min-w-0 truncate text-foreground">{entry.entityLabel}</span> : null}
            {entry.entityPublicId ? (
              <span className="hidden shrink-0 font-mono text-xs text-muted-foreground xl:inline">{entry.entityPublicId}</span>
            ) : null}
          </div>

          <span className="hidden shrink-0 items-center gap-1.5 text-xs text-muted-foreground md:inline-flex">
            <MonitorIcon className="size-3.5" aria-hidden="true" />
            {changeSourceLabel(entry.changeSource)}
          </span>
          <time
            dateTime={new Date(entry.createdAt).toISOString()}
            className="shrink-0 text-right text-xs tabular-nums text-muted-foreground"
          >
            {/* The day is the heading above; the row gives the time. */}
            {formatDate(entry.createdAt, { timeStyle: "short" })}
          </time>

          {/* A fixed column, so every row's date ends on the same edge whatever follows it. */}
          <div className="flex w-32 shrink-0 items-center justify-end gap-1">
            {diffs.length > 0 ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-expanded={open}
                aria-label={open ? t("Hide details") : t("Show details")}
                onClick={toggle}
              >
                <CaretDownIcon className={cn("transition-transform duration-fast ease-kleaf", open && "rotate-180")} />
              </Button>
            ) : null}
            {canReverseHere ? (
              <Button variant="ghost" size="sm" onClick={() => void openReverse(entry)}>
                <ArrowCounterClockwiseIcon />
                {t("Reverse")}
              </Button>
            ) : isReversed ? (
              <Badge variant="secondary" icon={ArrowCounterClockwiseIcon}>
                {t("Reversed")}
              </Badge>
            ) : null}
          </div>
        </div>

        {diffs.length > 0 ? (
          <CollapsibleRegion open={open}>
            <dl className="space-y-1 border-t border-border bg-fill-sunken py-2 pl-[3.25rem] pr-3 text-xs">
              {diffs.map((d) => (
                <div key={d.key} className="flex flex-wrap items-baseline gap-x-1.5">
                  <dt className="font-medium text-foreground">{d.label}:</dt>
                  <dd className="flex flex-wrap items-baseline gap-x-1.5">
                    <span className="text-muted-foreground line-through">{d.before}</span>
                    <span className="text-muted-foreground" aria-hidden="true">→</span>
                    <span className="text-foreground">{d.after}</span>
                  </dd>
                </div>
              ))}
            </dl>
          </CollapsibleRegion>
        ) : null}
      </li>
    );
  };

  const blocked = analysis != null && !analysis.canReverse && analysis.blockers.length > 0;

  return (
    <ServicePageShell
      title={t("History")}
      showInitialSkeleton={isPending}
      initialSkeleton={<PageSkeleton metrics={0} />}
      showFatalError={Boolean(error) && !hasResolvedOnce}
      onRetry={() => void refetch()}
      showEmptyState={hasResolvedOnce && entries.length === 0}
      emptyState={
        <DataTableZeroState
          icon={<StaticModuleIcon module="history" />}
          title={t("No activity recorded yet.")}
          description={t("Actions taken across your organization will appear here as they happen.")}
        />
      }
    >
      {error && entries.length > 0 ? <StaleDataNotice /> : null}
      <div className="space-y-4">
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
            <CardContent className="p-0">
              <EmptyState
                density="compact"
                icon={<StaticModuleIcon module="history" />}
                title={t("No matching actions")}
                description={t("Try adjusting your search or filters.")}
              />
            </CardContent>
          </Card>
        ) : (
          days.map(({ day, entries: dayEntries }) => (
            <section key={day} aria-labelledby={`history-day-${day}`} className="space-y-1.5">
              <h2 id={`history-day-${day}`} className="kleaf-eyebrow px-[var(--radius-lg)]">
                {dayLabel(day)}
              </h2>
              <ul className="divide-y divide-border overflow-hidden rounded-lg border-hairline border-border bg-card shadow-xs">
                {dayEntries.map(renderEntry)}
              </ul>
            </section>
          ))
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
            // The dependency check is running: the consequence's place, not a "checking" line.
            <SkeletonRegion className="space-y-2 py-1">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-2/3" />
            </SkeletonRegion>
          ) : blocked ? (
            <Alert variant="warning" role="note">
              <WarningIcon />
              <AlertTitle>{t("Can't reverse — other records depend on it")}</AlertTitle>
              <ul className="space-y-0.5 text-foreground">
                {analysis?.blockers.map((b) => (
                  <li key={b.label} className="list-disc">
                    {b.count} × {t(b.label)}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-muted-foreground">
                {t("Remove or reverse those first, then try again.")}
              </p>
            </Alert>
          ) : (
            <p className="py-1 text-sm text-foreground">
              {target ? reverseExplanation(target.action, target.entityType) : ""}
            </p>
          )}

          <FormDialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)} disabled={reversing}>
              <XIcon />
              {blocked ? t("Close") : t("Cancel")}
            </Button>
            {!blocked ? (
              <Button onClick={() => void confirmReverse()} disabled={analyzing} loading={reversing}>
                <ArrowCounterClockwiseIcon />
                {t("Reverse")}
              </Button>
            ) : null}
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </ServicePageShell>
  );
};

export default HistoryService;
