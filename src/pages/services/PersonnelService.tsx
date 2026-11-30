import { useEffect, useMemo, useState } from "react";
import type { ColumnFiltersState } from "@tanstack/react-table";
import {
  AlertCircle,
  CalendarClock,
  Plus,
  UserCheck,
  UsersRound,
} from "@/components/ui/phosphor-icons";

import OfficialJobTitleLibrary from "@/components/personnel/OfficialJobTitleLibrary";
import { PersonnelAppointmentTopicsSection } from "@/components/personnel/PersonnelAppointmentTopicsSection";
import PersonnelDialog from "@/components/personnel/PersonnelDialog";
import PersonnelTable from "@/components/personnel/PersonnelTable";
import { ShiftsSection } from "@/components/personnel/ShiftsSection";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { addDays } from "@/lib/metric-series";
import { SectionHeader } from "@/components/ui/section-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSetPageActions } from "@/context/PageActionsContext";
import { businessDate, businessToday, formatDate, formatNumber, useBusinessTimeZone } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import type { OfficialJobTitle } from "@/lib/official-job-titles";
import {
  mapConvexPersonnel,
  type ConvexPersonnelRow,
  type Personnel,
  type PersonnelMetrics,
  type StoreCatalogItem,
} from "@/lib/storage";
import { api } from "@/lib/rpc-api";

const calculatePersonnelMetrics = (personnel: Personnel[]): PersonnelMetrics & { endingSoon: Personnel[] } => {
  // Business dates: a contract ending today counts, whatever the computer's zone.
  const today = businessToday();
  const inThirtyDays = addDays(today, 30);
  // The contracts ending in the next 30 days, the soonest first.
  const endingSoon = personnel
    .filter((person) => {
      const endDate = person.endDate ? businessDate(person.endDate) : "";
      return endDate !== "" && endDate >= today && endDate <= inThirtyDays;
    })
    .sort((left, right) => businessDate(left.endDate!).localeCompare(businessDate(right.endDate!)));

  return {
    endingSoon,
    totalPersonnel: personnel.length,
    activePersonnel: personnel.filter(
      (person) => person.employmentStatus === "active",
    ).length,
    onLeavePersonnel: personnel.filter(
      (person) => person.employmentStatus === "on_leave",
    ).length,
    contractorPersonnel: personnel.filter(
      (person) => person.employmentType === "contractor",
    ).length,
    departments: new Set(
      personnel
        .map((person) => person.department?.trim())
        .filter((department): department is string => Boolean(department)),
    ).size,
    contractsEndingSoon: endingSoon.length,
  };
};

const PersonnelService = () => {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPersonnel, setEditingPersonnel] = useState<Personnel | undefined>();
  const [initialTitle, setInitialTitle] = useState<OfficialJobTitle | null>(null);
  const personnelNameSort = useMemo(
    () => (left: Personnel, right: Personnel) =>
      left.fullName.localeCompare(right.fullName),
    [],
  );
  const personnelListArgs = useMemo(() => ({}), []);

  useEffect(() => {
    document.title = `LM Korvin - ${t("Working Personnel")}`;
  }, []);

  const {
    data: personnelRows,
    isPending: isInitialLoading,
    error: personnelServerError,
    refetch: reloadPersonnel,
  } = useRpcQuery<ConvexPersonnelRow[]>(
    api.personnel.listPersonnel,
    personnelListArgs,
  );
  const { data: productsPageData } = useRpcQuery<{
    catalog?: StoreCatalogItem[];
  }>(api.pageData.getProductsServicesPageData, {});
  const personnel = useMemo(
    () => (personnelRows ?? []).map(mapConvexPersonnel).sort(personnelNameSort),
    [personnelRows, personnelNameSort],
  );

  const businessTimeZone = useBusinessTimeZone(); // memo key: today is this zone's
  const metrics = useMemo(
    () => calculatePersonnelMetrics(personnel),
    [personnel, businessTimeZone],
  );
  const hasResolvedPersonnelPage = personnelRows !== undefined;
  const [tab, setTab] = useState("team");
  // A tile opens the team tab with the filters it stands for (each request is a new array).
  const [filterRequest, setFilterRequest] = useState<ColumnFiltersState>();
  const showTeam = (filters: ColumnFiltersState) => {
    setTab("team");
    setFilterRequest(filters);
  };

  const handleAddPersonnel = (title?: OfficialJobTitle) => {
    setEditingPersonnel(undefined);
    setInitialTitle(title ?? null);
    setDialogOpen(true);
  };

  const handleEditPersonnel = (person: Personnel) => {
    setEditingPersonnel(person);
    setInitialTitle(null);
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setEditingPersonnel(undefined);
    setInitialTitle(null);
  };

  useSetPageActions(
    <Button onClick={() => handleAddPersonnel()}>
      <AnimatedAddIcon />
      {t("Add Personnel")}
    </Button>,
  );

  // The list recipe (DESIGN.md) on a tabbed page: the team is the page's list;
  // what each person can be booked for, the hours they worked and the job
  // title library are one tab away.
  return (
    <>
      <ServicePageShell
        title={t("Working Personnel")}
        showInitialSkeleton={isInitialLoading}
        showFatalError={Boolean(personnelServerError) && !hasResolvedPersonnelPage}
        onRetry={() => void reloadPersonnel()}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Total Personnel")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.totalPersonnel)}</span>}
              icon={UsersRound}
              onSelect={() => showTeam([])}
            />
            <MetricTile
              variant="progress"
              title={t("Active Personnel")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.activePersonnel)}</span>}
              unit={ofTotal(formatNumber(metrics.totalPersonnel))}
              chart={<Meter part={metrics.activePersonnel} total={metrics.totalPersonnel} tone="success" />}
              icon={UserCheck}
              onSelect={() => showTeam([{ id: "employment", value: ["active"] }])}
            />
            <MetricTile
              variant="progress"
              title={t("On Leave")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.onLeavePersonnel)}</span>}
              unit={ofTotal(formatNumber(metrics.totalPersonnel))}
              chart={<Meter part={metrics.onLeavePersonnel} total={metrics.totalPersonnel} tone="muted" />}
              icon={CalendarClock}
              onSelect={() => showTeam([{ id: "employment", value: ["on_leave"] }])}
            />
            <MetricTile
              variant="attention"
              title={t("Ending Soon")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.contractsEndingSoon)}</span>}
              hint={t("Next 30 days")}
              items={metrics.endingSoon.map((person) => ({
                key: person.id,
                label: person.fullName,
                detail: formatDate(person.endDate, { day: "numeric", month: "short" }),
              }))}
              icon={AlertCircle}
            />
          </div>
        }
      >
        {personnelServerError && personnel.length > 0 ? <StaleDataNotice /> : null}
        <Tabs value={tab} onValueChange={setTab} className="space-y-4">
          <TabsList macroKeys>
            <TabsTrigger value="team">
              {t("Team")} ({personnel.length})
            </TabsTrigger>
            <TabsTrigger value="topics">{t("Appointment topics")}</TabsTrigger>
            <TabsTrigger value="shifts">{t("Shifts")}</TabsTrigger>
            <TabsTrigger value="job-titles">{t("Job titles")}</TabsTrigger>
          </TabsList>

          <TabsContent value="team" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Team roster")} />
            {hasResolvedPersonnelPage && personnel.length === 0 ? (
              <DataTableZeroState
                icon={<StaticModuleIcon module="personnel" />}
                title={t("No personnel yet")}
                description={t("Add your first personnel record with an official ESCO title.")}
                action={
                  <Button onClick={() => handleAddPersonnel()}>
                    <Plus />
                    {t("Add Personnel")}
                  </Button>
                }
              />
            ) : (
              <PersonnelTable personnel={personnel} onEdit={handleEditPersonnel} filterRequest={filterRequest} />
            )}
          </TabsContent>

          <TabsContent value="topics">
            {/* The section renders this tab's own header. */}
            <PersonnelAppointmentTopicsSection
              personnel={personnel}
              topics={productsPageData?.catalog ?? []}
            />
          </TabsContent>

          <TabsContent value="shifts">
            <ShiftsSection personnel={personnel} />
          </TabsContent>

          <TabsContent value="job-titles">
            <OfficialJobTitleLibrary onAddWithTitle={handleAddPersonnel} />
          </TabsContent>
        </Tabs>
      </ServicePageShell>

      <PersonnelDialog
        open={dialogOpen}
        onClose={handleCloseDialog}
        personnel={editingPersonnel}
        initialTitle={initialTitle}
      />
    </>
  );
};

export default PersonnelService;
