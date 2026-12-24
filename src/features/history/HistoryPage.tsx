import { useMemo, useRef, useState, type ReactNode } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";

import { ServicePageShell } from "@/components/ServicePageShell";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CollapsibleRegion, DisclosureChevron } from "@/components/ui/collapsible";
import {
  FilterToolbar,
  type FilterToolbarSection as FilterSection,
  type FilterValues,
} from "@/components/ui/data-table/data-table-toolbar";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ArrowCounterClockwiseIcon, PencilIcon, PlusCircleIcon, TrashIcon, MonitorIcon } from "@/components/ui/phosphor-icons";
import { PageSkeleton, LinesSkeleton } from "@/components/ui/skeleton";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { TONE_TINT, type Tone } from "@/components/ui/tone";
import { EmptyState, ErrorState, ZeroState } from "@/components/ui/state";
import { toast } from "@/lib/toast";
import { errorToast } from "@/lib/errors";
import { rpcQuery } from "@/lib/rpc-client";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { reverseActivity } from "./history-storage";
import { useBusiness } from "@/context/BusinessContext";
import { TIME, businessDate, formatDate, formatNumber, hiddenAmount, isDiscreet, useDisplayMemo } from "@/lib/formats";
import { businessDayTitle } from "@/lib/date-periods";
import { labelValue, t } from "@/lib/i18n";
import { ACTION_LABELS, activityEntityLabel } from "@/shared/activity-labels";
import { api, type RpcResult } from "@/lib/rpc-api";
import { cn } from "@/lib/utils";
import { resolveLink } from "@/lib/toast-actions";
import { entityLink, isEntityType, SNAPSHOT_HIDDEN_FIELDS } from "@/shared/entity-types";
import { matchesFields } from "@/shared/search";
import { InsetList } from "@/components/ui/list";
import { changeSourceAgent } from "@/shared/agent-access";
import { DependentsList } from "@/components/DependentsList";
import type { ActivityAction } from "@/shared/vocabularies";
import { Figure } from "@/components/ui/figure";

type ActivityEntry = RpcResult<"activity.list">["entries"][number];

type ReverseAnalysis = RpcResult<"activity.reverseAnalyze">;
type ReverseEffect = NonNullable<ReverseAnalysis["effect"]>;
type ReverseReason = NonNullable<ReverseAnalysis["reason"]>;

const entityTypeLabel = (type: string) => activityEntityLabel(type, t);

// The glyph tells the actions apart; only a deletion takes a colour, so a log
// of mostly "created" rows stays quiet.
const ACTION_META: Record<
  ActivityAction,
  { label: string; Icon: typeof PlusCircleIcon; tone: Tone }
> = {
  create: { label: ACTION_LABELS.create, Icon: PlusCircleIcon, tone: "neutral" },
  update: { label: ACTION_LABELS.update, Icon: PencilIcon, tone: "neutral" },
  delete: { label: ACTION_LABELS.delete, Icon: TrashIcon, tone: "danger" },
  reverse: { label: ACTION_LABELS.reverse, Icon: ArrowCounterClockwiseIcon, tone: "neutral" },
};

/** How many records a bulk change's entry stands for; undefined for any other entry. */
const bulkCount = ({ after }: ActivityEntry) => (typeof after?.changed === "number" ? after.changed : undefined);

/** Which record a row is about, by its name; for a bulk change, how many it changed. */
const recordLabel = (entry: ActivityEntry) => {
  const count = bulkCount(entry);
  return entry.entityLabel || (count === undefined ? "" : t("{{count}} items", { count }));
};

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

const diffFields = (
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): FieldDiff[] => {
  if (!before || !after) return [];
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: FieldDiff[] = [];
  for (const key of keys) {
    if (SNAPSHOT_HIDDEN_FIELDS.has(key)) continue;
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

/** What reversing an entry does, by the analysis' effect. */
const EFFECT_TEXT: Record<ReverseEffect, string> = {
  remove_created: "This removes the record that was created.",
  restore_values: "This restores the values from before the change.",
  restore_deleted: "This restores the deleted record.",
  cancel_invoice: "This cancels the invoice. The numbered document is kept and marked as cancelled.",
  undo_customer_import: "This removes every customer this import created.",
  undo_supplier_import: "This removes every supplier this import created.",
  undo_catalog_import: "This removes every catalog item this import created.",
  undo_opening_stock_import:
    "This removes the stock movements this import recorded and the items it created, and puts every stock level back to what it was before.",
};

/** Why an entry was not reversed; "blocked" lists its blockers instead. */
const REASON_TEXT: Record<ReverseReason, string> = {
  not_found: "This entry no longer exists.",
  entity_not_reversible: "This kind of action can't be reversed here — undo it from its own page.",
  already_reversed: "This action has already been reversed.",
  is_reversal: "A reversal can't itself be reversed.",
  no_entity: "This action couldn't be reversed.",
  blocked: "This action couldn't be reversed.",
};

const changeSourceLabel = (source: string | null) => {
  if (source === "desktop") return t("Desktop app");
  const agent = changeSourceAgent(source);
  return agent ? `MCP: ${agent}` : t("Unknown");
};

const HistoryPage = () => {
  // The most recent entries (RECENT_LIST_DEFAULT.activity, the service's default).
  const activityRead = useRpcQuery(api.activity.list, {});
  const { data } = activityRead;

  const hasResolvedOnce = data !== undefined;
  const entries = useMemo(() => data?.entries ?? [], [data]);

  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<FilterValues>({
    action: [],
    entityType: [],
  });
  // Entries whose changed fields are open under their row.
  const [openEntryIds, setOpenEntryIds] = useState<ReadonlySet<string>>(new Set());
  const navigate = useNavigate();

  // Filter options derived from the data so only relevant actions/types show.
  const filterSections = useDisplayMemo<FilterSection[]>(() => {
    const actionsSeen = new Set(entries.map((e) => e.action));
    const typesSeen = new Set(entries.map((e) => e.entityType));
    const sections: FilterSection[] = [];
    const actionOptions = (Object.keys(ACTION_META) as ActivityAction[])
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

  // A bulk change's entry names none of its records, so the service finds it by them.
  const q = searchQuery.trim();
  const { data: bulkFound } = useRpcQuery(api.activity.findBulkChanges, { q }, { enabled: q !== "", placeholderData: keepPreviousData });

  const filteredEntries = useMemo(() => {
    const actionFilter = filters.action ?? [];
    const typeFilter = filters.entityType ?? [];
    return entries.filter((e) => {
      if (actionFilter.length && !actionFilter.includes(e.action)) return false;
      if (typeFilter.length && !typeFilter.includes(e.entityType)) return false;
      // Its undo is found as it is.
      return matchesFields([e.entityLabel, e.entityId, changeSourceLabel(e.changeSource)], q) || Boolean(bulkFound?.includes(e.reversalOfId ?? e.id));
    });
  }, [entries, q, bulkFound, filters]);

  // The log reads newest first, one group per business day.
  const { timeZone } = useBusiness();
  const days = useMemo(() => {
    const groups: Array<{ day: string; entries: ActivityEntry[] }> = [];
    for (const entry of filteredEntries) {
      const day = businessDate(entry.createdAt, timeZone);
      const last = groups[groups.length - 1];
      if (last?.day === day) last.entries.push(entry);
      else groups.push({ day, entries: [entry] });
    }
    return groups;
  }, [filteredEntries, timeZone]);

  const [target, setTarget] = useState<ActivityEntry | null>(null);
  const [analysis, setAnalysis] = useState<ReverseAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [reversing, setReversing] = useState(false);
  const analyzeSeq = useRef(0);

  const closeReverse = () => {
    analyzeSeq.current += 1;
    setTarget(null);
    setAnalyzing(false);
  };

  const openReverse = async (entry: ActivityEntry) => {
    const seq = ++analyzeSeq.current;
    setTarget(entry);
    setAnalysis(null);
    setAnalyzing(true);
    try {
      const result = await rpcQuery(api.activity.reverseAnalyze, {
        id: entry.id,
      });
      if (seq !== analyzeSeq.current) return;
      setAnalysis(result);
    } catch (error) {
      if (seq !== analyzeSeq.current) return;
      errorToast(t("Couldn't check this action"), error);
      setTarget(null);
    } finally {
      if (seq === analyzeSeq.current) setAnalyzing(false);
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
          description: t(REASON_TEXT[result?.reason ?? "blocked"]),
          variant: "destructive",
        });
        setTarget(null);
      }
    } catch (error) {
      errorToast(t("Couldn't reverse this action"), error);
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
    const what = `${t(meta.label)} · ${activityEntityLabel(entry.entityType, t, (entry.after ?? entry.before)?.kind)}`;
    const toggle = () =>
      setOpenEntryIds((current) => {
        const next = new Set(current);
        if (!next.delete(entry.id)) next.add(entry.id);
        return next;
      });
    // Where a row with nothing to unfold leads: the record's own page, else its list.
    const link = isEntityType(entry.entityType) ? entityLink(entry.entityType, entry.entityId) : undefined;
    const recordPath = link ? resolveLink(link).to : undefined;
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
            rowAction && "transition-colors duration-fast hover:bg-fill-hover",
          )}
        >
          {/* The row's own buttons sit beside this one, never inside it. */}
          <RowMain onClick={rowAction}>
            <span className={cn("kleaf-icon-tile size-7 rounded-sm border-transparent", TONE_TINT[meta.tone])} aria-hidden="true">
              <Icon className="size-3.5" />
            </span>

            <span className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="shrink-0 font-medium text-foreground">{what}</span>
              {recordLabel(entry) ? <span className="min-w-0 truncate text-foreground">{recordLabel(entry)}</span> : null}
              {entry.entityId ? (
                <Figure className="hidden shrink-0 text-xs text-muted-foreground xl:inline">{entry.entityId}</Figure>
              ) : null}
            </span>

            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <MonitorIcon className="size-3.5" aria-hidden="true" />
              {changeSourceLabel(entry.changeSource)}
            </span>
            <time
              dateTime={new Date(entry.createdAt).toISOString()}
              className="shrink-0 text-right text-xs tabular-nums text-muted-foreground"
            >
              {/* The day is the heading above; the row gives the time. */}
              {formatDate(entry.createdAt, TIME)}
            </time>
          </RowMain>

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
                <DisclosureChevron open={open} />
              </Button>
            ) : null}
            {canReverseHere ? (
              <Button variant="ghost" size="sm" onClick={() => void openReverse(entry)}>
                <ArrowCounterClockwiseIcon />
                {t("Reverse")}
              </Button>
            ) : isReversed ? (
              <Badge tone="neutral" icon={ArrowCounterClockwiseIcon}>
                {t("Reversed")}
              </Badge>
            ) : null}
          </div>
        </div>

        {diffs.length > 0 ? (
          <CollapsibleRegion open={open}>
            <div className="space-y-3 border-t border-border bg-fill-sunken py-2 pl-[3.25rem] pr-3 text-xs">
              <FieldDiffs diffs={diffs} />
              {bulkCount(entry) !== undefined ? <BulkItems id={entry.id} count={bulkCount(entry)!} q={q} open={open} /> : null}
            </div>
          </CollapsibleRegion>
        ) : null}
      </li>
    );
  };

  const blocked = analysis != null && !analysis.canReverse && analysis.blockers.length > 0;

  return (
    <ServicePageShell
      module="history"
      reads={[activityRead]}
      skeleton={<PageSkeleton metrics={0} />}
    >
      {hasResolvedOnce && entries.length === 0 ? (
        <ZeroState
          icon={<StaticModuleIcon module="history" />}
          title={t("No activity recorded yet.")}
          description={t("Actions taken in this business file will appear here as they happen.")}
        />
      ) : (
        <>
      <div className="space-y-4">
        <FilterToolbar
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={t("Search by entity, ID or person…")}
          filters={filterSections}
          filterValues={filters}
          onFiltersChange={setFilters}
          summary={t("Showing {{shown}} of {{total}} actions", { shown: formatNumber(filteredEntries.length), total: formatNumber(entries.length) })}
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
                {businessDayTitle(day, timeZone)}
              </h2>
              <Card className="overflow-hidden">
                <InsetList bare>{dayEntries.map(renderEntry)}</InsetList>
              </Card>
            </section>
          ))
        )}
      </div>

      <ConfirmDialog
        open={target != null}
        onClose={closeReverse}
        title={t("Reverse action?")}
        description={
          target
            ? `${t(ACTION_META[target.action]?.label ?? "Updated")} · ${entityTypeLabel(target.entityType)}${recordLabel(target) ? ` — ${recordLabel(target)}` : ""}`
            : undefined
        }
        size="md"
        confirmLabel={t("Hold to reverse")}
        confirmIcon={<ArrowCounterClockwiseIcon />}
        onConfirm={blocked ? undefined : () => void confirmReverse()}
        loading={analyzing || reversing}
        loadingLabel={analyzing ? t("Loading…") : undefined}
        cancelDisabled={reversing}
        cancelLabel={blocked ? t("Close") : t("Cancel")}
      >
        {analyzing ? (
          // The dependency check is running: the consequence's place, not a "checking" line.
          <LinesSkeleton count={2} />
        ) : blocked ? (
          <Alert tone="warning" role="note">
            <AlertTitle>{t("Can't reverse — other records depend on it")}</AlertTitle>
            <DependentsList rows={analysis?.blockers ?? []} />
            <p className="mt-2 text-xs text-muted-foreground">
              {t("Remove or reverse those first, then try again.")}
            </p>
          </Alert>
        ) : (
          <p className="py-1 text-sm text-foreground">
            {analysis?.effect ? t(EFFECT_TEXT[analysis.effect]) : ""}
          </p>
        )}
      </ConfirmDialog>
        </>
      )}
    </ServicePageShell>
  );
};

/** Each changed field with its old and its new value. */
function FieldDiffs({ diffs }: { diffs: FieldDiff[] }) {
  return (
    <dl className="space-y-1">
      {diffs.map((d) => (
        <div key={d.key} className="flex flex-wrap items-baseline gap-x-1.5">
          {/* The value sits in its own <dd>, so only the worded label half goes here. */}
          <dt className="font-medium text-foreground">{labelValue(d.label, "").trimEnd()}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="text-muted-foreground line-through">{d.before}</span>
            <span className="text-muted-foreground" aria-hidden="true">→</span>
            <span className="text-foreground">{d.after}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The records a bulk change changed, read once its line is unfolded: the first ones, those the search finds ahead of the rest, and how many more. */
function BulkItems({ id, count, q, open }: { id: string; count: number; q: string; open: boolean }) {
  const { data: items, error, refetch } = useRpcQuery(api.activity.listBulkItems, { id, q }, { enabled: open, placeholderData: keepPreviousData });
  if (!items) return error ? <ErrorState onRetry={() => void refetch()} /> : <LinesSkeleton count={2} />;
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.id}>
          <span className="text-foreground">{item.name}</span> <Figure className="text-muted-foreground">{item.id}</Figure>
          <FieldDiffs diffs={diffFields(item.before, item.after)} />
        </li>
      ))}
      {count > items.length ? <li className="text-muted-foreground">{t("and {{count}} more", { count: count - items.length })}</li> : null}
    </ul>
  );
}

/** A History row's text: a button when the row does something (unfold, reverse, open), so the keyboard reaches it. */
function RowMain({ onClick, children }: { onClick?: () => void; children: ReactNode }) {
  const className = "flex min-w-0 flex-1 items-center gap-3 text-left";
  return onClick ? (
    <button type="button" className={cn(className, "cursor-pointer")} onClick={onClick}>
      {children}
    </button>
  ) : (
    <div className={className}>{children}</div>
  );
}

export default HistoryPage;
