import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CalendarGlyph,
  CheckCircle2,
  Tag,
} from "@/components/ui/phosphor-icons";

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import PotentialSalesManager from "@/components/appointments/PotentialSalesManager";
import AppointmentDialog from "@/components/appointments/AppointmentDialog";
import ClosureDialog from "@/components/appointments/ClosureDialog";
import { AppointmentSchedule } from "@/components/appointments/AppointmentSchedule";
import { BookableServicesSettings } from "@/components/appointments/BookableServicesSettings";
import { StaffClosuresSettings } from "@/components/appointments/StaffClosuresSettings";
import { PersonnelAvailabilitySection } from "@/components/personnel/PersonnelAvailabilitySection";
import { BookingSettingsCard } from "@/components/settings/BookingSettingsCard";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useOrgRole } from "@/hooks/useOrgRole";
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
import type { AppointmentBookingPolicy } from "@/lib/appointment-scheduling";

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
  booking?: Pick<
    AppointmentBookingPolicy,
    "slotMinutes" | "backToBack" | "bufferMinutes" | "anchorMode"
  >;
};

type TabValue =
  | "appointments"
  | "potential-sales"
  | "staff-schedules"
  | "public-booking";

const VALID_TABS: TabValue[] = [
  "appointments",
  "potential-sales",
  "staff-schedules",
  "public-booking",
];

function countOpenAppointments(appointments: ServiceAppointmentRecord[]) {
  return appointments.filter(
    (appointment) =>
      appointment.status !== "completed" &&
      appointment.status !== "cancelled" &&
      appointment.status !== "no_show",
  ).length;
}

const AppointmentsService = () => {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();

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
  } = useRpcQuery(
    api.pageData.getAppointmentsPageData,
    {},
    { enabled: hasOrganization },
  );

  const { data: productsPageData, isPending: productsInitialLoading } =
    useRpcQuery(
      api.pageData.getProductsServicesPageData,
      {},
      { enabled: hasOrganization },
    );
  const { data: personnelRows, isPending: personnelInitialLoading } =
    useRpcQuery<ConvexPersonnelRow[]>(
      api.personnel.listPersonnel,
      {},
      { enabled: hasOrganization },
    );
  const { data: locationRows, isPending: locationsInitialLoading } =
    useRpcQuery<LocationRecord[]>(
      api.locations.listLocations,
      {},
      { enabled: hasOrganization },
    );
  const { data: appointmentSettingsData } =
    useRpcQuery<AppointmentSettingsData>(
      api.settings.getSettings,
      {},
      { enabled: hasOrganization },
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
  const potentialSalesCount = catalog.filter(
    (item) => item.isPotentialSale !== false,
  ).length;
  const availablePotentialSalesCount = catalog.filter(
    (item) => item.isActive !== false && item.isPotentialSale !== false,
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
    if (!hasOrganization || !canEdit) {
      return null;
    }
    return activeTab === "appointments" ? (
      <Button onClick={openAddAppointment}>
        <AnimatedAddIcon />
        {t("Add Appointment")}
      </Button>
    ) : null;
  }, [activeTab, canEdit, hasOrganization]);

  useSetPageActions(addAction);

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.appointments}
        kicker={t("Staff scheduling and online booking")}
        title={t("Appointments")}
        description={t(
          "Manage staff availability, services, appointments and public booking",
        )}
        showInitialSkeleton={
          hasOrganization &&
          (appointmentsInitialLoading ||
            productsInitialLoading ||
            personnelInitialLoading ||
            locationsInitialLoading)
        }
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
          />
        }
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t(
              "Create your organization first to schedule staff and accept bookings.",
            )}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Appointments")}
              value={
                <span className="font-mono tabular-nums">
                  {regularAppointments.length.toLocaleString()}
                </span>
              }
              icon={CalendarGlyph}
            />
            <MetricTile
              title={t("Upcoming This Week")}
              value={
                <span className="font-mono tabular-nums">
                  {(
                    appointmentsData?.metrics?.upcomingThisWeek ?? 0
                  ).toLocaleString()}
                </span>
              }
              icon={CalendarGlyph}
            />
            <MetricTile
              title={t("Open Appointments")}
              value={
                <span className="font-mono tabular-nums">
                  {countOpenAppointments(regularAppointments).toLocaleString()}
                </span>
              }
              icon={CheckCircle2}
            />
            <MetricTile
              title={t("Available Appointment Topics")}
              value={
                <span className="font-mono tabular-nums">
                  {availablePotentialSalesCount.toLocaleString()}
                </span>
              }
              icon={Tag}
            />
          </div>
        }
      >
        <div className="space-y-4 section-change">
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
              <TabsTrigger value="staff-schedules">
                {t("Staff schedules")}
              </TabsTrigger>
              <TabsTrigger value="public-booking">
                {t("Public booking")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="appointments" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Schedule")} />
              <AppointmentSchedule
                appointments={appointments}
                personnel={personnel}
                services={catalog}
                locations={locations}
                canManage={canEdit}
                bookingPolicy={appointmentSettingsData?.booking}
                onEdit={openEditAppointment}
                onEditClosure={openEditClosure}
                onCreate={openAppointmentAt}
                onCreateClosure={openClosureAt}
              />
            </TabsContent>

            <TabsContent value="potential-sales" className="space-y-4">
              {/* PotentialSalesManager renders this tab's own header. */}
              <PotentialSalesManager items={catalog} canManage={canEdit} />
            </TabsContent>

            <TabsContent value="staff-schedules" className="space-y-6">
              {/* PersonnelAvailabilitySection renders this tab's own header. */}
              <PersonnelAvailabilitySection
                personnel={personnel}
                canEdit={canEdit}
              />
              <StaffClosuresSettings
                personnel={personnel}
                canEdit={canEdit}
              />
            </TabsContent>

            <TabsContent value="public-booking" className="space-y-4">
              {/* BookableServicesSettings renders this tab's own header. */}
              <BookableServicesSettings services={catalog} canEdit={canEdit} />
              <BookingSettingsCard />
            </TabsContent>
          </Tabs>
        </div>
      </ServicePageShell>

      {hasOrganization && canEdit ? (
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
      ) : null}

      {hasOrganization && canEdit ? (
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
      ) : null}

    </>
  );
};

export default AppointmentsService;
