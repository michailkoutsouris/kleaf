import { useEffect, useMemo, useState } from "react";
import type { ColumnFiltersState } from "@tanstack/react-table";
import { useSearchParams } from "react-router-dom";
import { CalendarGlyph, Car, Plus, Tag, Wrench } from "@/components/ui/phosphor-icons";

import InvoiceDraftDialog from "@/components/invoicing/InvoiceDraftDialog";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { Breakdown, DayBars, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { addDays, dailySeries } from "@/lib/metric-series";
import { SectionHeader } from "@/components/ui/section-header";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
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
import type { Customer } from "@/lib/storage";
import type {
  RentalAgreementRecord,
  RepairOrderRecord,
  ServiceAppointmentRecord,
  VehicleRecord,
  VehicleSalesListingRecord,
} from "@/lib/vehicles-storage";
import VehicleDialog from "@/components/vehicles/VehicleDialog";
import VehiclesTable from "@/components/vehicles/VehiclesTable";
import { CheckInLogTab } from "@/components/vehicles/CheckInLogTab";
import RepairOrderDialog from "@/components/vehicles/RepairOrderDialog";
import RepairOrdersTable from "@/components/vehicles/RepairOrdersTable";
import AppointmentDialog from "@/components/vehicles/AppointmentDialog";
import AppointmentsTable from "@/components/vehicles/AppointmentsTable";
import VehicleSalesListingDialog from "@/components/vehicles/VehicleSalesListingDialog";
import VehicleSalesListingsTable from "@/components/vehicles/VehicleSalesListingsTable";
import MarkSoldDialog from "@/components/vehicles/MarkSoldDialog";
import RentalAgreementDialog from "@/components/vehicles/RentalAgreementDialog";
import RentalAgreementsTable from "@/components/vehicles/RentalAgreementsTable";
import CloseRentalDialog from "@/components/vehicles/CloseRentalDialog";
import { formatVehicleDate } from "@/components/vehicles/vehicle-ui";
import { createRepairOrderInvoice } from "@/lib/invoices-storage";
import { api } from "@/lib/rpc-api";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

type VehiclesPageData = {
  vehicles: VehicleRecord[];
  repairOrders: RepairOrderRecord[];
  appointments: ServiceAppointmentRecord[];
  listings: VehicleSalesListingRecord[];
  rentals: RentalAgreementRecord[];
  customers: Customer[];
  productsServices: Array<{
    publicId: string;
    customName: string;
    defaultPrice?: number;
    taxGroupId?: string | null;
  }>;
  inventoryItems: Array<{
    publicId?: string;
    id?: string;
    itemName?: string;
    name?: string;
    retailPrice?: number;
    sellingPrice?: number;
    costPrice?: number;
    currentStock?: number;
  }>;
  metrics: {
    totalVehicles: number;
    customerVehicles: number;
    dealerStock: number;
    rentalFleet: number;
    openRepairOrders: number;
    upcomingThisWeek: number;
    listingsAvailable: number;
    activeRentals: number;
  };
};

// The address keeps the tab, so a reload or a link lands on it. "invoicing"
// (listings and rentals together), "sales" and "rentals" are older addresses.
type TabValue = "vehicles" | "repair-orders" | "appointments" | "rentals" | "listings" | "check-in-log";
const VALID_TABS: TabValue[] = ["vehicles", "repair-orders", "appointments", "rentals", "listings", "check-in-log"];
const LEGACY_TABS: Record<string, TabValue> = { invoicing: "rentals", sales: "listings" };

// The repair-order statuses the server counts as active.
const OPEN_REPAIR_STATUSES = ["draft", "estimate", "approved", "in_progress", "awaiting_parts"];

const VehiclesService = () => {
  const { formatAmount } = useOrganizationCurrency();

  useEffect(() => {
    document.title = `LM Korvin - ${t("Vehicles")}`;
  }, []);

  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab") ?? "";
  const resolvedTab = LEGACY_TABS[requestedTab] ?? requestedTab;
  const initialTab: TabValue = VALID_TABS.includes(resolvedTab as TabValue) ? (resolvedTab as TabValue) : "vehicles";
  const [activeTab, setActiveTab] = useState<TabValue>(initialTab);

  const handleTabChange = (next: string) => {
    setActiveTab(next as TabValue);
    const nextParams = new URLSearchParams(searchParams);
    if (next === "vehicles") {
      nextParams.delete("tab");
    } else {
      nextParams.set("tab", next);
    }
    setSearchParams(nextParams, { replace: true });
  };

  // ── Server data (stale-while-revalidate) ──────────────────────────
  const {
    data: pageData,
    isPending: isInitialLoading,
    error: pageError,
    refetch,
  } = useRpcQuery(api.pageData.getVehiclesPageData, {});

  const data = pageData as VehiclesPageData | undefined;
  const hasResolved = pageData !== undefined;
  const [checkInOpen, setCheckInOpen] = useState(false);
  const vehicles = data?.vehicles ?? [];
  const repairOrders = data?.repairOrders ?? [];
  const appointments = data?.appointments ?? [];
  const listings = data?.listings ?? [];
  const rentals = data?.rentals ?? [];
  const customers = data?.customers ?? [];
  const productsServices = data?.productsServices ?? [];
  const inventoryItems = data?.inventoryItems ?? [];
  const metrics = data?.metrics;
  const otherVehicles = Math.max(0, (metrics?.totalVehicles ?? 0) - (metrics?.rentalFleet ?? 0) - (metrics?.dealerStock ?? 0));
  const businessTimeZone = useBusinessTimeZone(); // memo key: this week is this zone's
  // This week, Sunday to Saturday as the server counts it: a bar per day, today's the accent.
  const week = useMemo(() => {
    const today = businessToday();
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const due = appointments.filter(
      (appointment) =>
        appointment.source !== "closure" && appointment.status !== "cancelled" && appointment.status !== "completed",
    );
    return {
      perDay: dailySeries(due, (appointment) => appointment.scheduledStart, undefined, 7, addDays(today, 6 - weekday)),
      today: weekday,
    };
  }, [appointments, businessTimeZone]);

  // A tile opens its tab with the filters it stands for (each request is a new array).
  const [filterRequest, setFilterRequest] = useState<{ tab: string; filters: ColumnFiltersState }>();
  const showTab = (tab: string, filters: ColumnFiltersState) => {
    handleTabChange(tab);
    setFilterRequest({ tab, filters });
  };
  const requested = (tab: string) => (filterRequest?.tab === tab ? filterRequest.filters : undefined);

  // ── Dialog state ──────────────────────────────────────────────────
  const [vehicleDialogOpen, setVehicleDialogOpen] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<VehicleRecord>();

  const [repairDialogOpen, setRepairDialogOpen] = useState(false);
  const [editingRepairOrder, setEditingRepairOrder] =
    useState<RepairOrderRecord>();
  const [invoicingRepairOrder, setInvoicingRepairOrder] =
    useState<RepairOrderRecord | null>(null);

  const [appointmentDialogOpen, setAppointmentDialogOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] =
    useState<ServiceAppointmentRecord>();

  const [listingDialogOpen, setListingDialogOpen] = useState(false);
  const [editingListing, setEditingListing] =
    useState<VehicleSalesListingRecord>();
  const [markSoldListing, setMarkSoldListing] =
    useState<VehicleSalesListingRecord | null>(null);

  const [rentalDialogOpen, setRentalDialogOpen] = useState(false);
  const [editingRental, setEditingRental] = useState<RentalAgreementRecord>();
  const [closingRental, setClosingRental] =
    useState<RentalAgreementRecord | null>(null);

  // ── Handlers ──────────────────────────────────────────────────────
  const openAddVehicle = () => {
    setEditingVehicle(undefined);
    setVehicleDialogOpen(true);
  };
  const openEditVehicle = (vehicle: VehicleRecord) => {
    setEditingVehicle(vehicle);
    setVehicleDialogOpen(true);
  };
  const closeVehicleDialog = () => {
    setVehicleDialogOpen(false);
    setEditingVehicle(undefined);
  };

  const openAddRepairOrder = () => {
    setEditingRepairOrder(undefined);
    setRepairDialogOpen(true);
  };
  const openEditRepairOrder = (order: RepairOrderRecord) => {
    setEditingRepairOrder(order);
    setRepairDialogOpen(true);
  };
  const closeRepairDialog = () => {
    setRepairDialogOpen(false);
    setEditingRepairOrder(undefined);
  };

  const openAddAppointment = () => {
    setEditingAppointment(undefined);
    setAppointmentDialogOpen(true);
  };
  const openEditAppointment = (appointment: ServiceAppointmentRecord) => {
    setEditingAppointment(appointment);
    setAppointmentDialogOpen(true);
  };
  const closeAppointmentDialog = () => {
    setAppointmentDialogOpen(false);
    setEditingAppointment(undefined);
  };

  const openAddListing = () => {
    setEditingListing(undefined);
    setListingDialogOpen(true);
  };
  const openEditListing = (listing: VehicleSalesListingRecord) => {
    setEditingListing(listing);
    setListingDialogOpen(true);
  };
  const closeListingDialog = () => {
    setListingDialogOpen(false);
    setEditingListing(undefined);
  };

  const openAddRental = () => {
    setEditingRental(undefined);
    setRentalDialogOpen(true);
  };
  const openEditRental = (rental: RentalAgreementRecord) => {
    setEditingRental(rental);
    setRentalDialogOpen(true);
  };
  const closeRentalDialog = () => {
    setRentalDialogOpen(false);
    setEditingRental(undefined);
  };

  // ── The tab's one primary action, in the page head ─────────────────
  const ADD_ACTIONS: Record<TabValue, { label: string; onClick: () => void }> = {
    vehicles: { label: t("Add Vehicle"), onClick: openAddVehicle },
    "repair-orders": { label: t("Add Repair Order"), onClick: openAddRepairOrder },
    appointments: { label: t("Add Appointment"), onClick: openAddAppointment },
    rentals: { label: t("Add Rental"), onClick: openAddRental },
    listings: { label: t("Add Listing"), onClick: openAddListing },
    "check-in-log": { label: t("Check in a vehicle"), onClick: () => setCheckInOpen(true) },
  };
  const addAction = ADD_ACTIONS[activeTab];

  useSetPageActions(
    <Button onClick={addAction.onClick}>
      <AnimatedAddIcon />
      {addAction.label}
    </Button>,
  );

  // One home per state (DESIGN.md, "List page"): the shell draws the first
  // load and a failed one; an empty list invites its first record.
  const zeroState = (title: string, description: string, tab: TabValue) => (
    <DataTableZeroState
      icon={<StaticModuleIcon module="vehicles" />}
      title={title}
      description={description}
      action={
        <Button onClick={ADD_ACTIONS[tab].onClick}>
          <Plus className="h-4 w-4" />
          {ADD_ACTIONS[tab].label}
        </Button>
      }
    />
  );

  return (
    <>
      <ServicePageShell
        title={t("Vehicles")}
        showInitialSkeleton={isInitialLoading}
        showFatalError={Boolean(pageError) && !hasResolved}
        onRetry={() => void refetch()}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              variant="breakdown"
              title={t("All Vehicles")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics?.totalVehicles ?? 0)}</span>}
              chart={
                <Breakdown
                  segments={[
                    { key: "rental", label: t("Rental Fleet"), value: metrics?.rentalFleet ?? 0, display: formatNumber(metrics?.rentalFleet ?? 0), tone: "accent" },
                    { key: "dealer", label: t("Dealer Stock"), value: metrics?.dealerStock ?? 0, display: formatNumber(metrics?.dealerStock ?? 0), tone: "soft" },
                    // The rest of the fleet (customers' vehicles in for service), so the bar is the whole.
                    ...(otherVehicles > 0
                      ? [{ key: "other", label: t("Other"), value: otherVehicles, display: formatNumber(otherVehicles), tone: "muted" as const }]
                      : []),
                  ]}
                />
              }
              icon={Car}
              onSelect={() => showTab("vehicles", [])}
            />
            <MetricTile
              variant="progress"
              title={t("Active Repair Orders")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics?.openRepairOrders ?? 0)}</span>}
              unit={ofTotal(formatNumber(repairOrders.length))}
              chart={<Meter part={metrics?.openRepairOrders ?? 0} total={repairOrders.length} />}
              icon={Wrench}
              onSelect={() => showTab("repair-orders", [{ id: "status", value: OPEN_REPAIR_STATUSES }])}
            />
            <MetricTile
              title={t("Upcoming This Week")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics?.upcomingThisWeek ?? 0)}</span>}
              hint={t("This week")}
              chart={<DayBars values={week.perDay} current={week.today} />}
              icon={CalendarGlyph}
              onSelect={() => showTab("appointments", [])}
            />
            <MetricTile
              variant="progress"
              title={t("Listings Available")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics?.listingsAvailable ?? 0)}</span>}
              unit={ofTotal(formatNumber(listings.length))}
              chart={<Meter part={metrics?.listingsAvailable ?? 0} total={listings.length} tone="success" />}
              icon={Tag}
              onSelect={() => showTab("listings", [{ id: "listingStatus", value: ["available"] }])}
            />
          </div>
        }
      >
        <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full space-y-4">
          <TabsList macroKeys>
            <TabsTrigger value="vehicles">{t("Vehicles")}</TabsTrigger>
            <TabsTrigger value="repair-orders">{t("Repair Orders")}</TabsTrigger>
            <TabsTrigger value="appointments">{t("Appointments")}</TabsTrigger>
            <TabsTrigger value="rentals">{t("Rentals")}</TabsTrigger>
            <TabsTrigger value="listings">{t("Sales Listings")}</TabsTrigger>
            <TabsTrigger value="check-in-log">{t("Check-in log")}</TabsTrigger>
          </TabsList>

          {pageError && hasResolved ? <StaleDataNotice /> : null}

          <TabsContent value="vehicles" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Fleet")} />
            {hasResolved && vehicles.length === 0 ? (
              zeroState(t("No vehicles yet"), t("Add your first vehicle to start tracking service history."), "vehicles")
            ) : (
              <VehiclesTable vehicles={vehicles} customers={customers} onEdit={openEditVehicle} filterRequest={requested("vehicles")} />
            )}
          </TabsContent>
          <TabsContent value="repair-orders" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Workshop jobs")} />
            {hasResolved && repairOrders.length === 0 ? (
              zeroState(
                t("No repair orders yet"),
                t("Add your first repair order to track parts, labor and totals."),
                "repair-orders",
              )
            ) : (
              <RepairOrdersTable
                repairOrders={repairOrders}
                vehicles={vehicles}
                onEdit={openEditRepairOrder}
                onSendForInvoicing={(order) => setInvoicingRepairOrder(order)}
                filterRequest={requested("repair-orders")}
              />
            )}
          </TabsContent>
          <TabsContent value="appointments" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Service bookings")} />
            {hasResolved && appointments.length === 0 ? (
              zeroState(
                t("No appointments yet"),
                t("Add your first appointment to schedule a service slot."),
                "appointments",
              )
            ) : (
              <AppointmentsTable appointments={appointments} vehicles={vehicles} onEdit={openEditAppointment} />
            )}
          </TabsContent>
          <TabsContent value="rentals" className="space-y-4">
            <SectionHeader className="pt-1" title={t("Agreements")} />
            {hasResolved && rentals.length === 0 ? (
              zeroState(
                t("No rental agreements yet"),
                t("Rent out a car from your rental fleet: its pickup, return and price."),
                "rentals",
              )
            ) : (
              <RentalAgreementsTable
                rentals={rentals}
                vehicles={vehicles}
                customers={customers}
                onEdit={openEditRental}
                onClose={(rental) => setClosingRental(rental)}
              />
            )}
          </TabsContent>
          <TabsContent value="listings" className="space-y-4">
            <SectionHeader className="pt-1" title={t("For sale")} />
            {hasResolved && listings.length === 0 ? (
              zeroState(
                t("No sales listings yet"),
                t("List a car from your dealer stock with its asking price."),
                "listings",
              )
            ) : (
              <VehicleSalesListingsTable
                listings={listings}
                vehicles={vehicles}
                onEdit={openEditListing}
                onMarkSold={(listing) => setMarkSoldListing(listing)}
                filterRequest={requested("listings")}
              />
            )}
          </TabsContent>
          <TabsContent value="check-in-log" className="space-y-4">
            <CheckInLogTab checkInOpen={checkInOpen} onCheckInOpenChange={setCheckInOpen} />
          </TabsContent>
        </Tabs>
      </ServicePageShell>

      <>
        <VehicleDialog
          open={vehicleDialogOpen}
          onClose={closeVehicleDialog}
          vehicle={editingVehicle}
          customers={customers}
        />
        <RepairOrderDialog
          open={repairDialogOpen}
          onClose={closeRepairDialog}
          repairOrder={editingRepairOrder}
          vehicles={vehicles}
          customers={customers}
          productsServices={productsServices}
          inventoryItems={inventoryItems}
        />
        <AppointmentDialog
          open={appointmentDialogOpen}
          onClose={closeAppointmentDialog}
          appointment={editingAppointment}
          vehicles={vehicles}
          customers={customers}
        />
        <VehicleSalesListingDialog
          open={listingDialogOpen}
          onClose={closeListingDialog}
          listing={editingListing}
          vehicles={vehicles}
          customers={customers}
        />
        <MarkSoldDialog
          open={Boolean(markSoldListing)}
          onClose={() => setMarkSoldListing(null)}
          listing={markSoldListing}
          customers={customers}
        />
        <RentalAgreementDialog
          open={rentalDialogOpen}
          onClose={closeRentalDialog}
          rental={editingRental}
          vehicles={vehicles}
          customers={customers}
        />
        <CloseRentalDialog
          open={Boolean(closingRental)}
          onClose={() => setClosingRental(null)}
          rental={closingRental}
        />
        <InvoiceDraftDialog
          open={Boolean(invoicingRepairOrder)}
          onClose={() => setInvoicingRepairOrder(null)}
          title={t("Send for invoicing")}
          requirePaymentMethod
          defaultPaymentMethod="cash"
          sourceDetails={
            invoicingRepairOrder
              ? [
                  {
                    label: t("Repair Order"),
                    value: invoicingRepairOrder.publicId,
                  },
                  ...(invoicingRepairOrder.complaint
                    ? [{ label: t("Complaint"), value: invoicingRepairOrder.complaint }]
                    : []),
                  {
                    label: t("Opened"),
                    value: invoicingRepairOrder.openedAt ? formatVehicleDate(invoicingRepairOrder.openedAt) : "—",
                  },
                  {
                    label: t("Items"),
                    value: String(invoicingRepairOrder.items?.length ?? 0),
                  },
                  {
                    label: t("Total Amount"),
                    value: formatAmount(invoicingRepairOrder.totalAmount ?? 0),
                  },
                ]
              : []
          }
          onConfirm={(values) => {
            if (!invoicingRepairOrder) {
              throw new Error(t("Repair order not found"));
            }
            return createRepairOrderInvoice(invoicingRepairOrder.publicId, {
              ...values,
              paymentMethod: values.paymentMethod,
            });
          }}
        />
      </>
    </>
  );
};

export default VehiclesService;
