import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarClock,
  Plus,
  UserCheck,
  UsersRound,
} from "@/components/ui/phosphor-icons";

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import OfficialJobTitleLibrary from "@/components/personnel/OfficialJobTitleLibrary";
import { PersonnelAppointmentTopicsSection } from "@/components/personnel/PersonnelAppointmentTopicsSection";
import PersonnelDialog from "@/components/personnel/PersonnelDialog";
import PersonnelTable from "@/components/personnel/PersonnelTable";
import { ShiftsSection } from "@/components/personnel/ShiftsSection";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { useAuth } from "@/context/AuthContext";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useOrgRole } from "@/hooks/useOrgRole";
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

const calculatePersonnelMetrics = (personnel: Personnel[]): PersonnelMetrics => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const inThirtyDays = new Date(today);
  inThirtyDays.setDate(inThirtyDays.getDate() + 30);

  return {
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
    contractsEndingSoon: personnel.filter((person) => {
      if (!person.endDate) return false;
      const endDate = new Date(person.endDate);
      return (
        !Number.isNaN(endDate.getTime()) &&
        endDate >= today &&
        endDate <= inThirtyDays
      );
    }).length,
  };
};

const PersonnelService = () => {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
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
  } = useRpcQuery<ConvexPersonnelRow[]>(
    api.personnel.listPersonnel,
    personnelListArgs,
    { enabled: hasOrganization },
  );
  const { data: productsPageData } = useRpcQuery<{
    catalog?: StoreCatalogItem[];
  }>(api.pageData.getProductsServicesPageData, {}, { enabled: hasOrganization });
  const personnel = useMemo(
    () => (personnelRows ?? []).map(mapConvexPersonnel).sort(personnelNameSort),
    [personnelRows, personnelNameSort],
  );

  const metrics = useMemo(
    () => calculatePersonnelMetrics(personnel),
    [personnel],
  );
  const hasResolvedPersonnelPage = personnelRows !== undefined;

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
    canEdit ? (
      <Button onClick={() => handleAddPersonnel()}>
        <AnimatedAddIcon />
        {t("Add Personnel")}
      </Button>
    ) : null,
  );

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.personnel}
        kicker={t("Manage active personnel and workforce compliance")}
        title={t("Working Personnel")}
        description={t("Personnel directory, official ESCO titles, employment details, and compliance-ready records.")}
        showInitialSkeleton={isInitialLoading}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t("Create your organization first to start managing personnel records.")}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Total Personnel")}
              value={<span className="font-mono tabular-nums">{metrics.totalPersonnel.toLocaleString()}</span>}
              icon={UsersRound}
            />
            <MetricTile
              title={t("Active Personnel")}
              value={<span className="font-mono tabular-nums">{metrics.activePersonnel.toLocaleString()}</span>}
              icon={UserCheck}
            />
            <MetricTile
              title={t("On Leave")}
              value={<span className="font-mono tabular-nums">{metrics.onLeavePersonnel.toLocaleString()}</span>}
              icon={CalendarClock}
            />
            <MetricTile
              title={t("Ending Soon")}
              value={<span className="font-mono tabular-nums">{metrics.contractsEndingSoon.toLocaleString()}</span>}
              icon={AlertCircle}
            />
          </div>
        }
      >
        {hasOrganization ? (
          <OfficialJobTitleLibrary
            canEdit={canEdit}
            onAddWithTitle={handleAddPersonnel}
          />
        ) : null}

        <section className="space-y-4 section-change">
          <SectionHeader title={t("Team roster")} />
          {personnelServerError && personnel.length > 0 ? (
            <p className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-sm text-muted-foreground">
              {t("Showing local personnel data while sync retries.")}
            </p>
          ) : null}
          {hasResolvedPersonnelPage && personnel.length === 0 ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="personnel" className="h-10 w-10" />}
                  title={t("No personnel yet")}
                  description={t("Add your first personnel record with an official ESCO title.")}
                  action={
                    canEdit ? (
                      <Button onClick={() => handleAddPersonnel()}>
                        <Plus className="h-4 w-4" />
                        {t("Add Personnel")}
                      </Button>
                    ) : null
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <PersonnelTable
              personnel={personnel}
              onEdit={handleEditPersonnel}
              canManage={canEdit}
            />
          )}
        </section>

        {hasOrganization && personnel.length > 0 ? (
          <PersonnelAppointmentTopicsSection
            personnel={personnel}
            topics={productsPageData?.catalog ?? []}
            canEdit={canEdit}
          />
        ) : null}

        {hasOrganization ? (
          <ShiftsSection personnel={personnel} canEdit={canEdit} />
        ) : null}
      </ServicePageShell>

      {hasOrganization && canEdit ? (
        <PersonnelDialog
          open={dialogOpen}
          onClose={handleCloseDialog}
          personnel={editingPersonnel}
          initialTitle={initialTitle}
        />
      ) : null}
    </>
  );
};

export default PersonnelService;
