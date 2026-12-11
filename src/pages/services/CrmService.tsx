import { useEffect, useMemo, useState } from "react";
import { LeadActivityDialog, LeadTimelineDialog } from "@/components/crm/LeadActivityDialog";
import { LeadBoard } from "@/components/crm/LeadBoard";
import { LeadDialog } from "@/components/crm/LeadDialog";
import { formatFollowUp, isClosedStage, LEAD_SOURCE } from "@/components/crm/lead-ui";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { FilterToolbar, type FilterValues } from "@/components/ui/data-table/data-table-toolbar";
import { Breakdown, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal, shareOfTotal } from "@/components/ui/metric-tile";
import { ArrowRightIcon, CheckCircleIcon, ChatCircleIcon, HandshakeIcon, PlusIcon, XIcon } from "@/components/ui/phosphor-icons";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useBusiness } from "@/context/BusinessContext";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { convertLead, deleteLead, updateLeadStage, type LeadRecord, type LeadStage } from "@/lib/crm-storage";
import { toCrmMutationErrorDescription } from "@/lib/crm-error-messages";
import { businessToday, formatMoney, formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { useLinkedRecord } from "@/lib/modules";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";

const EMPTY_FILTERS: FilterValues = {
  source: [],
  followUp: [],
};

export default function CrmService() {
  const { timeZone } = useBusiness();
  const { currencyCode } = useOrganizationCurrency();

  const { data, isPending, error, refetch } = useRpcQuery<LeadRecord[]>(api.crm.listLeads, {});
  const serverLeads = useMemo(() => data ?? [], [data]);

  // The lead dialog: open with a lead to edit it, without one for a new lead.
  const [editing, setEditing] = useState<{ lead?: LeadRecord } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<LeadRecord | null>(null);
  const [timelineLead, setTimelineLead] = useState<LeadRecord | null>(null);
  const [activityLead, setActivityLead] = useState<LeadRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filters, setFilters] = useState<FilterValues>(EMPTY_FILTERS);
  const [isDeleting, setIsDeleting] = useState(false);
  const [movingLeadId, setMovingLeadId] = useState<string | null>(null);
  const [stageOverrides, setStageOverrides] = useState<Record<string, LeadStage>>({});

  const leadList = useMemo(
    () =>
      serverLeads.map((lead) => ({
        ...lead,
        stage: stageOverrides[lead.id] ?? lead.stage,
      })),
    [serverLeads, stageOverrides],
  );

  // A link to one lead (Needs attention's due follow-ups) opens it to edit.
  useLinkedRecord("crm", serverLeads, (lead) => lead.id, (lead) => setEditing({ lead }));

  useEffect(() => {
    setStageOverrides((current) => {
      const next = { ...current };
      let changed = false;
      for (const lead of serverLeads) {
        if (next[lead.id] === lead.stage) {
          delete next[lead.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [serverLeads]);

  const today = businessToday(timeZone);
  const metrics = useMemo(() => {
    const open = serverLeads.filter((lead) => !isClosedStage(lead.stage));
    return {
      total: serverLeads.length,
      lost: serverLeads.filter((lead) => lead.stage === "lost").length,
      open: open.length,
      openValue: open.reduce((sum, lead) => sum + (lead.valueEstimate ?? 0), 0),
      won: serverLeads.filter((lead) => lead.stage === "won").length,
      // The open leads whose follow-up is today or past, the longest waiting first.
      dueToday: open
        .filter((lead) => lead.nextFollowUpAt && lead.nextFollowUpAt <= today)
        .sort((left, right) => left.nextFollowUpAt!.localeCompare(right.nextFollowUpAt!)),
    };
  }, [serverLeads, today]);

  const sourceOptions = useMemo(
    () =>
      LEAD_SOURCE.options().map(({ value, label }) => ({
        value,
        label,
        meta: serverLeads.filter((lead) => lead.source === value).length,
      })),
    [serverLeads],
  );

  const filteredLeads = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    const selectedSources = filters.source ?? [];
    const selectedFollowUps = filters.followUp ?? [];

    return leadList.filter((lead) => {
      const searchable = [
        lead.title,
        lead.contactName,
        lead.companyName,
        lead.phone,
        lead.email,
        lead.notes,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase();
      if (query && !searchable.includes(query)) return false;
      if (selectedSources.length > 0 && !selectedSources.includes(lead.source ?? "other")) {
        return false;
      }
      if (selectedFollowUps.length > 0) {
        const followUpState = isClosedStage(lead.stage)
          ? "closed"
          : !lead.nextFollowUpAt
            ? "unscheduled"
            : lead.nextFollowUpAt <= today
              ? "due"
              : "upcoming";
        if (!selectedFollowUps.includes(followUpState)) return false;
      }
      return true;
    });
  }, [filters, leadList, searchQuery, today]);

  useSetPageActions(
    <Button onClick={() => setEditing({})}>
      <AnimatedAddIcon />
      {t("New lead")}
    </Button>,
  );

  const money = (value: number) =>
    formatMoney(value, currencyCode);

  const onStage = async (lead: LeadRecord, stage: LeadStage) => {
    setMovingLeadId(lead.id);
    try {
      if (stage === "won") {
        const result = await convertLead(lead.id, lead.version);
        toast({
          title: t("Lead won!"),
          description: `${t("Customer")}: ${result.customerId}`,
          actions: [toastLinks.customer(result.customerId)],
        });
      } else {
        await updateLeadStage(lead.id, lead.version, stage);
      }
      return true;
    } catch (err) {
      toast({
        title: t("Couldn't update the lead"),
        description: toCrmMutationErrorDescription(err, "update"),
        variant: "destructive",
      });
      return false;
    } finally {
      setMovingLeadId(null);
    }
  };

  const moveLead = async (lead: LeadRecord, stage: LeadStage) => {
    if (lead.stage === stage || movingLeadId === lead.id) return;
    setStageOverrides((current) => ({ ...current, [lead.id]: stage }));
    const succeeded = await onStage(lead, stage);
    if (!succeeded) {
      setStageOverrides((current) => {
        const next = { ...current };
        delete next[lead.id];
        return next;
      });
    }
  };

  const onDelete = async (lead: LeadRecord) => {
    setIsDeleting(true);
    try {
      await deleteLead(lead.id);
      toast({
        title: t("Lead deleted"),
        description: t("The opportunity was removed from the sales pipeline."),
        actions: [toastLinks.history()],
      });
      setPendingDelete(null);
      // It was deleted from its own dialog: that closes with it.
      setEditing((current) => (current?.lead?.id === lead.id ? null : current));
    } catch (err) {
      toast({
        title: t("Couldn't delete the lead"),
        description: toCrmMutationErrorDescription(err, "delete"),
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const filterSections = [
    {
      key: "source",
      title: t("Source"),
      options: sourceOptions,
    },
    {
      key: "followUp",
      title: t("Next follow-up"),
      options: [
        { value: "due", label: t("Due now") },
        { value: "upcoming", label: t("Upcoming") },
        { value: "unscheduled", label: t("Not scheduled") },
      ],
    },
  ];

  const hasActiveFilters =
    searchQuery.trim().length > 0 || Object.values(filters).some((value) => value.length > 0);

  return (
    <>
      <ServicePageShell
        title={t("CRM")}
        state={isPending ? "loading" : Boolean(error) && data === undefined ? "error" : "ready"}
        onRetry={() => void refetch()}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="progress"
              title={t("Open leads")}
              value={formatNumber(metrics.open)}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.open} total={metrics.total} />}
              icon={HandshakeIcon}
              onSelect={() => setFilters(EMPTY_FILTERS)}
            />
            <MetricTile
              title={t("Pipeline value")}
              value={money(metrics.openValue)}
              icon={ArrowRightIcon}
              onSelect={() => setFilters(EMPTY_FILTERS)}
            />
            <MetricTile
              variant="breakdown"
              title={t("Won")}
              value={formatNumber(metrics.won)}
              chart={
                <Breakdown
                  segments={[
                    { key: "won", label: t("Won"), value: metrics.won, display: formatNumber(metrics.won), tone: "success" },
                    { key: "lost", label: t("Lost"), value: metrics.lost, display: formatNumber(metrics.lost), tone: "danger" },
                  ]}
                />
              }
              icon={CheckCircleIcon}
            />
            <MetricTile
              variant="attention"
              title={t("Follow-ups due")}
              value={formatNumber(metrics.dueToday.length)}
              items={metrics.dueToday.map((lead) => ({
                key: lead.id,
                label: lead.title,
                detail: formatFollowUp(lead),
              }))}
              hint={shareOfTotal(metrics.dueToday.length, metrics.open)}
              icon={ChatCircleIcon}
              onSelect={() => setFilters({ ...EMPTY_FILTERS, followUp: ["due"] })}
            />
          </div>
        }
      >
        {error && data !== undefined ? <StaleDataNotice /> : null}
        {leadList.length === 0 ? (
          <ZeroState
            icon={<StaticModuleIcon module="crm" />}
            title={t("No leads yet")}
            description={t("Capture your first sales opportunity and move it through the pipeline.")}
            action={
              <Button onClick={() => setEditing({})}>
                <PlusIcon />
                {t("New lead")}
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
            <FilterToolbar
              searchValue={searchQuery}
              onSearchChange={setSearchQuery}
              searchPlaceholder={t("Search leads")}
              filters={filterSections}
              filterValues={filters}
              onFiltersChange={setFilters}
              summary={t("Showing {{shown}} of {{total}} leads", { shown: filteredLeads.length, total: leadList.length })}
            />

            {filteredLeads.length === 0 ? (
              <ZeroState
                icon={<StaticModuleIcon module="crm" />}
                title={t("No leads match your search")}
                description={t("Try changing your search or filters.")}
                action={
                  hasActiveFilters ? (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setSearchQuery("");
                        setFilters(EMPTY_FILTERS);
                      }}
                    >
                      <XIcon />
                      {t("Clear all")}
                    </Button>
                  ) : null
                }
              />
            ) : (
              <LeadBoard
                leads={filteredLeads}
                today={today}
                money={money}
                movingLeadId={movingLeadId}
                onMove={(lead, stage) => void moveLead(lead, stage)}
                onOpen={setTimelineLead}
                onActivity={setActivityLead}
                onEdit={(lead) => setEditing({ lead })}
                onDelete={setPendingDelete}
              />
            )}
          </div>
        )}
      </ServicePageShell>

      {editing ? (
        <LeadDialog lead={editing.lead} onClose={() => setEditing(null)} onDelete={setPendingDelete} />
      ) : null}

      <DeleteConfirmDialog
        open={pendingDelete !== null}
        title={t("Delete lead")}
        itemName={pendingDelete?.title}
        onConfirm={() => {
          if (pendingDelete) void onDelete(pendingDelete);
        }}
        onCancel={() => setPendingDelete(null)}
        isLoading={isDeleting}
      />

      {activityLead ? <LeadActivityDialog lead={activityLead} onClose={() => setActivityLead(null)} /> : null}

      {timelineLead ? <LeadTimelineDialog lead={timelineLead} onClose={() => setTimelineLead(null)} /> : null}
    </>
  );
}
