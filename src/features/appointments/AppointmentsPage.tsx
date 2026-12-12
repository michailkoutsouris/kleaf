import { useMemo } from "react";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { useModuleTab } from "@/lib/modules";
import { CalendarIcon, CheckCircleIcon } from "@/components/ui/phosphor-icons";

import AppointmentTopicsManager from "./AppointmentTopicsManager";
import AppointmentDialog from "./AppointmentDialog";
import ClosureDialog from "./ClosureDialog";
import { AppointmentSchedule } from "./AppointmentSchedule";
import { AppointmentDurationsSettings } from "./AppointmentDurationsSettings";
import { StaffClosuresSettings } from "./StaffClosuresSettings";
import { StaffAppointmentTopicsSection } from "./StaffAppointmentTopicsSection";
import { StaffWorkingHoursSection } from "./StaffWorkingHoursSection";
import { ScheduleSettingsCard } from "./ScheduleSettingsCard";
import { ServicePageShell } from "@/components/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { DayBars, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { thisWeekBars } from "@/lib/metric-series";
import { SettingsStack } from "@/components/ui/settings-panel";
import { StaleDataNotice } from "@/components/ui/state";
import { ModuleTabs, moduleTabPanel } from "@/components/ModuleTabs";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useBusiness, useSettings } from "@/context/BusinessContext";
import { formatNumber, weekStartsOn, useDisplayMemo } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import type { ServiceAppointmentRecord } from "./appointments-storage";
import type { StaffAvailabilityRecord } from "./staff-availability-storage";
import { readScheduleSettings } from "@/shared/schedule";
import { api } from "@/lib/rpc-api";
import { PageSkeleton } from "@/components/ui/skeleton";

const TabsContent = moduleTabPanel("appointments");


const AppointmentsPage = () => {

  const [activeTab, handleTabChange] = useModuleTab("appointments");


  const {
    data: appointmentsPageData,
    isPending: appointmentsInitialLoading,
    error: appointmentsError,
    refetch: reloadAppointments,
  } = useRpcQuery(
    api.pageData.getAppointmentsPageData,
    { weekStartsOn: weekStartsOn() },
  );

  const { data: catalogRows, isPending: productsInitialLoading } =
    useRpcQuery(api.catalog.listCatalogItems);
  const { data: personnelRows, isPending: personnelInitialLoading } =
    useRpcQuery(
      api.personnel.listPersonnel,
      {},
    );
  const { data: locationRows, isPending: locationsInitialLoading } =
    useRpcQuery(
      api.locations.listLocations,
      {},
    );
  const { data: availabilityRows } = useRpcQuery(api.staffAvailability.listStaffAvailability, {});
  const { data: settings } = useSettings();
  const schedule = useMemo(() => readScheduleSettings({ data: settings }), [settings]);
  const availability = useMemo(() => availabilityRows ?? [], [availabilityRows]);

  const appointments = useMemo(
    () => appointmentsPageData?.appointments ?? [],
    [appointmentsPageData],
  );
  // The counts are the server's: it decides which appointments are open and upcoming.
  const counts = appointmentsPageData?.metrics;
  const catalog = catalogRows ?? [];
  const personnel = useMemo(() => personnelRows ?? [], [personnelRows]);
  const locations = useMemo(() => locationRows ?? [], [locationRows]);
  const { timeZone } = useBusiness();
  const week = useMemo(() => thisWeekBars(appointments, timeZone), [appointments, timeZone]);
  const topicCount = catalog.filter(
    (item) => item.isAppointmentTopic !== false,
  ).length;

  // Each dialog: an entry to edit, or where a new one starts (a slot drawn on the schedule).
  const appointmentDialog = useDialogTarget<{
    appointment?: ServiceAppointmentRecord;
    initial?: { start?: Date; end?: Date; personnelId?: string; locationId?: string };
  }>();
  const closureDialog = useDialogTarget<{
    closure?: StaffAvailabilityRecord;
    initial?: { start?: Date; end?: Date; personnelId?: string };
  }>();

  const openAppointmentAt = (start: Date, end?: Date, personnelId?: string, locationId?: string) =>
    appointmentDialog.openEdit({ initial: { start, end, personnelId, locationId } });

  const { openNew: openAddAppointment } = appointmentDialog;
  const addAction = useDisplayMemo(() => {
    return activeTab === "appointments" ? (
      <Button onClick={openAddAppointment}>
        <AnimatedAddIcon />
        {t("Add Appointment")}
      </Button>
    ) : null;
  }, [activeTab, openAddAppointment]);

  useSetPageActions(addAction);

  return (
    <>
      <ServicePageShell
        module="appointments"
        state={(appointmentsInitialLoading ||
            productsInitialLoading ||
            personnelInitialLoading ||
            locationsInitialLoading) ? "loading" : Boolean(appointmentsError) && appointmentsPageData === undefined ? "error" : "ready"}
        skeleton={<PageSkeleton metrics={2} />}
        onRetry={() => void reloadAppointments()}
        metrics={
          // The counts of appointments and topics are on their tabs.
          <div className="kleaf-metric-grid">
            <MetricTile
              title={t("Upcoming This Week")}
              value={formatNumber(counts?.upcomingThisWeek ?? 0)}
              hint={t("This week")}
              chart={<DayBars values={week.values} current={week.current} />}
              icon={CalendarIcon}
              onSelect={() => handleTabChange("appointments")}
            />
            <MetricTile
              variant="progress"
              title={t("Open appointments")}
              value={formatNumber(counts?.openAppointments ?? 0)}
              unit={ofTotal(formatNumber(counts?.totalAppointments ?? 0))}
              chart={<Meter part={counts?.openAppointments ?? 0} total={counts?.totalAppointments ?? 0} />}
              icon={CheckCircleIcon}
              onSelect={() => handleTabChange("appointments")}
            />
          </div>
        }
      >
        {appointmentsError && appointmentsPageData !== undefined ? <StaleDataNotice /> : null}
        <div className="space-y-4">
          <ModuleTabs module="appointments" counts={{ appointments: appointments.length, topics: topicCount }}>

            <TabsContent value="appointments">
              <AppointmentSchedule
                appointments={appointments}
                personnel={personnel}
                services={catalog}
                locations={locations}
                availability={availability}
                schedule={schedule}
                onEdit={(appointment) => appointmentDialog.openEdit({ appointment })}
                onEditClosure={(closure) => closureDialog.openEdit({ closure })}
                onCreate={openAppointmentAt}
                onCreateClosure={(start, end, personnelId) => closureDialog.openEdit({ initial: { start, end, personnelId } })}
              />
            </TabsContent>

            <TabsContent value="topics">
              <SettingsStack className="pt-1">
                <AppointmentTopicsManager items={catalog} />
                <StaffAppointmentTopicsSection personnel={personnel} topics={catalog} />
              </SettingsStack>
            </TabsContent>

            <TabsContent value="schedule-settings">
              <SettingsStack className="pt-1">
                <ScheduleSettingsCard />
                <StaffWorkingHoursSection personnel={personnel} />
                <StaffClosuresSettings
                  personnel={personnel}
                  availability={availability}
                  onAdd={closureDialog.openNew}
                  onEdit={(closure) => closureDialog.openEdit({ closure })}
                />
                <AppointmentDurationsSettings services={catalog} />
              </SettingsStack>
            </TabsContent>
          </ModuleTabs>
        </div>
      </ServicePageShell>

      <AppointmentDialog
        open={appointmentDialog.open}
        onClose={appointmentDialog.close}
        appointment={appointmentDialog.record?.appointment}
        initial={appointmentDialog.record?.initial}
      />

      <ClosureDialog
        open={closureDialog.open}
        onClose={closureDialog.close}
        closure={closureDialog.record?.closure}
        initial={closureDialog.record?.initial}
      />

    </>
  );
};

export default AppointmentsPage;
