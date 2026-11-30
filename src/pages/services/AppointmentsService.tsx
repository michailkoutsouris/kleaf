import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CalendarGlyph,
  CheckCircle2,
} from "@/components/ui/phosphor-icons";

import PotentialSalesManager from "@/components/appointments/PotentialSalesManager";
import AppointmentDialog from "@/components/appointments/AppointmentDialog";
import ClosureDialog from "@/components/appointments/ClosureDialog";
import { AppointmentSchedule } from "@/components/appointments/AppointmentSchedule";
import { AppointmentDurationsSettings } from "@/components/appointments/AppointmentDurationsSettings";
import { StaffClosuresSettings } from "@/components/appointments/StaffClosuresSettings";
import { PersonnelAvailabilitySection } from "@/components/personnel/PersonnelAvailabilitySection";
import { ScheduleSettingsCard } from "@/components/appointments/ScheduleSettingsCard";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { DayBars, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { addDays, dailySeries } from "@/lib/metric-series";
import { SectionHeader } from "@/components/ui/section-header";
import { SettingsStack } from "@/components/ui/settings-panel";
import { StaleDataNotice } from "@/components/ui/state";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { useSetPageActions } from "@/context/PageActionsContext";
import { businessToday, formatNumber, useBusinessTimeZone } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import type { LocationRecord } from "@/lib/locations-storage";
import {
  mapConvexPersonnel,
  type ConvexPersonnelRow,
  type Customer,
  type Personnel,
  type StoreCatalogItem,
} from "@/lib/storage";
import type {
  ServiceAppointmentRecord,
} from "@/lib/appointments-storage";
import { api } from "@/lib/rpc-api";
import type { ScheduleSettings } from "@/lib/appointment-scheduling";

type AppointmentsPageData = {
  appointments: ServiceAppointmentRecord[];
  customers: Customer[];
  metrics?: {
    upcomingThisWeek?: number;
  };
};

type ProductsServicesPageData = {
  catalog: StoreCatalogItem[];
};

type AppointmentSettingsData = {
  schedule?: ScheduleSettings;
};

type TabValue = "appointments" | "potential-sales" | "schedule-settings";

const VALID_TABS: TabValue[] = ["appointments", "potential-sales", "schedule-settings"];

// The statuses the server counts as upcoming (getAppointmentsPageData).
const UPCOMING_STATUSES = new Set(["scheduled", "confirmed", "in_progress"]);

function countOpenAppointments(appointments: ServiceAppointmentRecord[]) {
  return appointments.filter(
    (appointment) =>
      appointment.status !== "completed" &&
      appointment.status !== "cancelled" &&
      appointment.status !== "no_show",
  ).length;
}

const AppointmentsService = () => {

  useEffect(() => {
    document.title = `LM Korvin - ${t("Appointments")}`;
  }, []);

  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const initialTab: TabValue =
    requestedTab && VALID_TABS.includes(requestedTab as TabValue)
      ? (requestedTab as TabValue)
      : "appointments";
  const [activeTab, setActiveTab] = useState<TabValue>(initialTab);

  const handleTabChange = (next: string) => {
    setActiveTab(next as TabValue);
    const nextParams = new URLSearchParams(searchParams);
    if (next === "appointments") {
      nextParams.delete("tab");
    } else {
      nextParams.set("tab", next);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const {
    data: appointmentsPageData,
    isPending: appointmentsInitialLoading,
    error: appointmentsError,
    refetch: reloadAppointments,
  } = useRpcQuery(
    api.pageData.getAppointmentsPageData,
    {},
  );

  const { data: productsPageData, isPending: productsInitialLoading } =
    useRpcQuery(
      api.pageData.getProductsServicesPageData,
      {},
    );
  const { data: personnelRows, isPending: personnelInitialLoading } =
    useRpcQuery<ConvexPersonnelRow[]>(
      api.personnel.listPersonnel,
      {},
    );
  const { data: locationRows, isPending: locationsInitialLoading } =
    useRpcQuery<LocationRecord[]>(
      api.locations.listLocations,
      {},
    );
  const { data: appointmentSettingsData } =
    useRpcQuery<AppointmentSettingsData>(
      api.settings.getSettings,
      {},
    );

  const appointmentsData = appointmentsPageData as
    | AppointmentsPageData
    | undefined;
  const productsData = productsPageData as ProductsServicesPageData | undefined;
  const appointments = appointmentsData?.appointments ?? [];
  const regularAppointments = useMemo(
    () => appointments.filter((appointment) => appointment.source !== "closure"),
    [appointments],
  );
  const customers = appointmentsData?.customers ?? [];
  const catalog = productsData?.catalog ?? [];
  const personnel: Personnel[] = useMemo(
    () => (personnelRows ?? []).map(mapConvexPersonnel),
    [personnelRows],
  );
  const locations = useMemo(() => locationRows ?? [], [locationRows]);
  const openAppointments = countOpenAppointments(regularAppointments);
  const businessTimeZone = useBusinessTimeZone(); // memo key: today is this zone's
  // The week ahead, a bar per day, as the server counts it: open appointments from now on.
  const upcomingPerDay = useMemo(() => {
    const now = Date.now();
    const upcoming = regularAppointments.filter(
      (appointment) =>
        Date.parse(appointment.scheduledStart ?? "") >= now &&
        UPCOMING_STATUSES.has(appointment.status ?? "scheduled"),
    );
    return dailySeries(upcoming, (appointment) => appointment.scheduledStart, undefined, 7, addDays(businessToday(), 6));
  }, [regularAppointments, businessTimeZone]);
  const potentialSalesCount = catalog.filter(
    (item) => item.isPotentialSale !== false,
  ).length;

  const [appointmentDialogOpen, setAppointmentDialogOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] =
    useState<ServiceAppointmentRecord>();
  const [initialStart, setInitialStart] = useState<Date>();
  const [initialEnd, setInitialEnd] = useState<Date>();
  const [initialPersonnelId, setInitialPersonnelId] = useState<string>();
  const [initialLocationId, setInitialLocationId] = useState<string>();
  const [closureDialogOpen, setClosureDialogOpen] = useState(false);
  const [editingClosure, setEditingClosure] =
    useState<ServiceAppointmentRecord>();
  const [closureStart, setClosureStart] = useState<Date>();
  const [closureEnd, setClosureEnd] = useState<Date>();
  const [closurePersonnelId, setClosurePersonnelId] = useState<string>();
  const [closureLocationId, setClosureLocationId] = useState<string>();

  const openAddAppointment = () => {
    setEditingAppointment(undefined);
    setInitialStart(undefined);
    setInitialEnd(undefined);
    setInitialPersonnelId(undefined);
    setInitialLocationId(undefined);
    setAppointmentDialogOpen(true);
  };

  const openAppointmentAt = (
    start: Date,
    end?: Date,
    personnelId?: string,
    locationId?: string,
  ) => {
    setEditingAppointment(undefined);
    setInitialStart(start);
    setInitialEnd(end);
    setInitialPersonnelId(personnelId);
    setInitialLocationId(locationId);
    setAppointmentDialogOpen(true);
  };

  const openEditAppointment = (appointment: ServiceAppointmentRecord) => {
    setEditingAppointment(appointment);
    setAppointmentDialogOpen(true);
  };

  const closeAppointmentDialog = () => {
    setAppointmentDialogOpen(false);
    setEditingAppointment(undefined);
    setInitialStart(undefined);
    setInitialEnd(undefined);
    setInitialPersonnelId(undefined);
    setInitialLocationId(undefined);
  };

  const openClosureAt = (
    start: Date,
    end: Date,
    personnelId: string,
    locationId?: string,
  ) => {
    setEditingClosure(undefined);
    setClosureStart(start);
    setClosureEnd(end);
    setClosurePersonnelId(personnelId);
    setClosureLocationId(locationId);
    setClosureDialogOpen(true);
  };

  const openEditClosure = (closure: ServiceAppointmentRecord) => {
    setEditingClosure(closure);
    setClosureStart(undefined);
    setClosureEnd(undefined);
    setClosurePersonnelId(undefined);
    setClosureLocationId(undefined);
    setClosureDialogOpen(true);
  };

  const closeClosureDialog = () => {
    setClosureDialogOpen(false);
    setEditingClosure(undefined);
    setClosureStart(undefined);
    setClosureEnd(undefined);
    setClosurePersonnelId(undefined);
    setClosureLocationId(undefined);
  };

  const addAction = useMemo(() => {
    return activeTab === "appointments" ? (
      <Button onClick={openAddAppointment}>
        <AnimatedAddIcon />
        {t("Add Appointment")}
      </Button>
    ) : null;
  }, [activeTab]);

  useSetPageActions(addAction);

  return (
    <>
      <ServicePageShell
        title={t("Appointments")}
        showInitialSkeleton={
          (appointmentsInitialLoading ||
            productsInitialLoading ||
            personnelInitialLoading ||
            locationsInitialLoading)
        }
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={2} />}
        showFatalError={Boolean(appointmentsError) && appointmentsPageData === undefined}
        onRetry={() => void reloadAppointments()}
        metrics={
          // The counts of appointments and topics are on their tabs.
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Upcoming This Week")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(
                    appointmentsData?.metrics?.upcomingThisWeek ?? 0
                  )}
                </span>
              }
              hint={t("Next 7 days")}
              chart={<DayBars values={upcomingPerDay} current={0} />}
              icon={CalendarGlyph}
              onSelect={() => handleTabChange("appointments")}
            />
            <MetricTile
              variant="progress"
              title={t("Open Appointments")}
              value={<span className="font-mono tabular-nums">{formatNumber(openAppointments)}</span>}
              unit={ofTotal(formatNumber(regularAppointments.length))}
              chart={<Meter part={openAppointments} total={regularAppointments.length} />}
              icon={CheckCircle2}
              onSelect={() => handleTabChange("appointments")}
            />
          </div>
        }
      >
        {appointmentsError && appointmentsPageData !== undefined ? <StaleDataNotice /> : null}
        <div className="space-y-4">
          <Tabs
            value={activeTab}
            onValueChange={handleTabChange}
            className="space-y-4"
          >
            <TabsList macroKeys>
              <TabsTrigger value="appointments">
                {t("Appointments")} ({regularAppointments.length})
              </TabsTrigger>
              <TabsTrigger value="potential-sales">
                {t("Appointment topics")} ({potentialSalesCount})
              </TabsTrigger>
              <TabsTrigger value="schedule-settings">
                {t("Schedule settings")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="appointments" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Schedule")} />
              <AppointmentSchedule
                appointments={appointments}
                personnel={personnel}
                services={catalog}
                locations={locations}
                bookingPolicy={appointmentSettingsData?.schedule}
                onEdit={openEditAppointment}
                onEditClosure={openEditClosure}
                onCreate={openAppointmentAt}
                onCreateClosure={openClosureAt}
              />
            </TabsContent>

            <TabsContent value="potential-sales" className="space-y-4">
              {/* PotentialSalesManager renders this tab's own header. */}
              <PotentialSalesManager items={catalog} />
            </TabsContent>

            <TabsContent value="schedule-settings">
              {/* Each section below renders its own header. */}
              <SettingsStack className="pt-1">
                <ScheduleSettingsCard />
                <PersonnelAvailabilitySection personnel={personnel} />
                <StaffClosuresSettings personnel={personnel} />
                <AppointmentDurationsSettings services={catalog} />
              </SettingsStack>
            </TabsContent>
          </Tabs>
        </div>
      </ServicePageShell>

      <AppointmentDialog
        open={appointmentDialogOpen}
        onClose={closeAppointmentDialog}
        appointment={editingAppointment}
        customers={customers}
        personnel={personnel}
        services={catalog}
        initialStart={initialStart}
        initialEnd={initialEnd}
        initialPersonnelId={initialPersonnelId}
        initialLocationId={initialLocationId}
      />

      <ClosureDialog
        open={closureDialogOpen}
        onClose={closeClosureDialog}
        closure={editingClosure}
        personnel={personnel}
        initialStart={closureStart}
        initialEnd={closureEnd}
        initialPersonnelId={closurePersonnelId}
        initialLocationId={closureLocationId}
      />

    </>
  );
};

export default AppointmentsService;
