import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CalendarGlyph,
  Car,
  Plus,
  Tag,
  Wrench,
} from "@/components/ui/phosphor-icons";

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import InvoiceDraftDialog from "@/components/invoicing/InvoiceDraftDialog";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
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
import { ClientRegistryTab } from "@/components/vehicles/ClientRegistryTab";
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
import { createRepairOrderInvoice } from "@/lib/invoices-storage";
import { api } from "@/lib/rpc-api";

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
    vatRate?: number;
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

type TabValue = "vehicles" | "repair-orders" | "appointments" | "invoicing";
const VALID_TABS: TabValue[] = [
  "vehicles",
  "repair-orders",
  "appointments",
  "invoicing",
];

const VehiclesService = () => {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();

  useEffect(() => {
    document.title = `LM Korvin - ${t("Vehicles")}`;
  }, []);

  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const legacyRequestedTab =
    requestedTab === "sales" || requestedTab === "rentals"
      ? "invoicing"
      : requestedTab;
  const initialTab: TabValue =
    legacyRequestedTab && VALID_TABS.includes(legacyRequestedTab as TabValue)
      ? (legacyRequestedTab as TabValue)
      : "vehicles";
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
  const { data: pageData, isPending: isInitialLoading } = useRpcQuery(
    api.pageData.getVehiclesPageData,
    {},
    { enabled: hasOrganization },
  );

  const data = pageData as VehiclesPageData | undefined;
  const hasResolved = pageData !== undefined;
  const vehicles = data?.vehicles ?? [];
  const repairOrders = data?.repairOrders ?? [];
  const appointments = data?.appointments ?? [];
  const listings = data?.listings ?? [];
  const rentals = data?.rentals ?? [];
  const customers = data?.customers ?? [];
  const productsServices = data?.productsServices ?? [];
  const inventoryItems = data?.inventoryItems ?? [];
  const metrics = data?.metrics;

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

  // ── Tab-specific add button ───────────────────────────────────────
  const addAction = useMemo(() => {
    if (!canEdit) return null;
    switch (activeTab) {
      case "repair-orders":
        return (
          <Button onClick={openAddRepairOrder}>
            <AnimatedAddIcon />
            {t("Add Repair Order")}
          </Button>
        );
      case "appointments":
        return (
          <Button onClick={openAddAppointment}>
            <AnimatedAddIcon />
            {t("Add Appointment")}
          </Button>
        );
      case "invoicing":
        return (
          <div className="flex items-center gap-2">
            <Button onClick={openAddListing}>
              <AnimatedAddIcon />
              {t("Add Listing")}
            </Button>
            <Button variant="outline" onClick={openAddRental}>
              <AnimatedAddIcon />
              {t("Add Rental")}
            </Button>
          </div>
        );
      case "vehicles":
      default:
        return (
          <Button onClick={openAddVehicle}>
            <AnimatedAddIcon />
            {t("Add Vehicle")}
          </Button>
        );
    }
  }, [activeTab, canEdit]);

  useSetPageActions(addAction);

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.vehicles}
        kicker={t(
          "Service shop, garage, dealership and rentals — in one operation",
        )}
        title={t("Vehicles")}
        description={t(
          "Manage vehicles, repair orders, appointments, sales listings and rentals",
        )}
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
            description={t(
              "Create your organization first to start tracking vehicles and service work.",
            )}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("All Vehicles")}
              value={
                <span className="font-mono tabular-nums">
                  {(metrics?.totalVehicles ?? 0).toLocaleString()}
                </span>
              }
              icon={Car}
            />
            <MetricTile
              title={t("Active Repair Orders")}
              value={
                <span className="font-mono tabular-nums">
                  {(metrics?.openRepairOrders ?? 0).toLocaleString()}
                </span>
              }
              icon={Wrench}
            />
            <MetricTile
              title={t("Upcoming This Week")}
              value={
                <span className="font-mono tabular-nums">
                  {(metrics?.upcomingThisWeek ?? 0).toLocaleString()}
                </span>
              }
              icon={CalendarGlyph}
            />
            <MetricTile
              title={t("Listings Available")}
              value={
                <span className="font-mono tabular-nums">
                  {(metrics?.listingsAvailable ?? 0).toLocaleString()}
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
              <TabsTrigger value="vehicles">
                {t("Vehicles")} ({vehicles.length})
              </TabsTrigger>
              <TabsTrigger value="repair-orders">
                {t("Repair Orders")} ({repairOrders.length})
              </TabsTrigger>
              <TabsTrigger value="appointments">
                {t("Appointments")} ({appointments.length})
              </TabsTrigger>
              <TabsTrigger value="invoicing">
                {t("Invoicing")} ({listings.length + rentals.length})
              </TabsTrigger>
              <TabsTrigger value="client-registry">
                {t("Client registry")}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="vehicles" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Fleet")} />
              {hasResolved && vehicles.length === 0 ? (
                <Card>
                  <CardContent className="py-10">
                    <EmptyState
                      icon={<StaticModuleIcon module="vehicles" className="h-10 w-10" />}
                      title={t("No vehicles yet")}
                      description={t(
                        "Add your first vehicle to start tracking service history.",
                      )}
                      action={
                        canEdit ? (
                          <Button onClick={openAddVehicle}>
                            <Plus className="h-4 w-4" />
                            {t("Add Vehicle")}
                          </Button>
                        ) : null
                      }
                    />
                  </CardContent>
                </Card>
              ) : (
                <VehiclesTable
                  vehicles={vehicles}
                  customers={customers}
                  canManage={canEdit}
                  onEdit={openEditVehicle}
                />
              )}
            </TabsContent>
            <TabsContent value="repair-orders" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Workshop jobs")} />
              {hasResolved && repairOrders.length === 0 ? (
                <Card>
                  <CardContent className="py-10">
                    <EmptyState
                      icon={<StaticModuleIcon module="vehicles" className="h-10 w-10" />}
                      title={t("No repair orders yet")}
                      description={t(
                        "Add your first repair order to track parts, labor and totals.",
                      )}
                      action={
                        canEdit ? (
                          <Button onClick={openAddRepairOrder}>
                            <Plus className="h-4 w-4" />
                            {t("Add Repair Order")}
                          </Button>
                        ) : null
                      }
                    />
                  </CardContent>
                </Card>
              ) : (
                <RepairOrdersTable
                  repairOrders={repairOrders}
                  vehicles={vehicles}
                  canManage={canEdit}
                  onEdit={openEditRepairOrder}
                  onSendForInvoicing={(order) => setInvoicingRepairOrder(order)}
                />
              )}
            </TabsContent>
            <TabsContent value="appointments" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Service bookings")} />
              {hasResolved && appointments.length === 0 ? (
                <Card>
                  <CardContent className="py-10">
                    <EmptyState
                      icon={<StaticModuleIcon module="appointments" className="h-10 w-10" />}
                      title={t("No appointments yet")}
                      description={t(
                        "Add your first appointment to schedule a service slot.",
                      )}
                      action={
                        canEdit ? (
                          <Button onClick={openAddAppointment}>
                            <Plus className="h-4 w-4" />
                            {t("Add Appointment")}
                          </Button>
                        ) : null
                      }
                    />
                  </CardContent>
                </Card>
              ) : (
                <AppointmentsTable
                  appointments={appointments}
                  vehicles={vehicles}
                  canManage={canEdit}
                  onEdit={openEditAppointment}
                />
              )}
            </TabsContent>
            <TabsContent value="invoicing" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Issued documents")} />
              {hasResolved && listings.length === 0 && rentals.length === 0 ? (
                <Card>
                  <CardContent className="py-10">
                    <EmptyState
                      icon={<StaticModuleIcon module="vehicles" className="h-10 w-10" />}
                      title={t("No invoicing records yet")}
                      description={t(
                        "Add a sales listing or rental agreement to track vehicle revenue.",
                      )}
                      action={
                        canEdit ? (
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            <Button onClick={openAddListing}>
                              <Plus className="h-4 w-4" />
                              {t("Add Listing")}
                            </Button>
                            <Button variant="outline" onClick={openAddRental}>
                              <Plus className="h-4 w-4" />
                              {t("Add Rental")}
                            </Button>
                          </div>
                        ) : null
                      }
                    />
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-6">
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold">
                      {t("Sales Listings")} ({listings.length})
                    </h3>
                    <VehicleSalesListingsTable
                      listings={listings}
                      vehicles={vehicles}
                      canManage={canEdit}
                      onEdit={openEditListing}
                      onMarkSold={(listing) => setMarkSoldListing(listing)}
                    />
                  </div>
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold">
                      {t("Rental Agreements")} ({rentals.length})
                    </h3>
                    <RentalAgreementsTable
                      rentals={rentals}
                      vehicles={vehicles}
                      customers={customers}
                      canManage={canEdit}
                      onEdit={openEditRental}
                      onClose={(rental) => setClosingRental(rental)}
                    />
                  </div>
                </div>
              )}
            </TabsContent>
            <TabsContent value="client-registry" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Owner records")} />
              <ClientRegistryTab canManage={canEdit} />
            </TabsContent>
          </Tabs>
        </div>
      </ServicePageShell>

      {hasOrganization && canEdit ? (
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
            description={t(
              "Confirm the invoice details before generating the saved invoice snapshot.",
            )}
            requirePaymentMethod
            defaultPaymentMethod="cash"
            sourceSummary={
              invoicingRepairOrder ? (
                <div className="space-y-1">
                  <div className="font-medium">
                    {invoicingRepairOrder.publicId}
                  </div>
                  <div className="text-muted-foreground">
                    {invoicingRepairOrder.complaint || t("Repair order")}
                  </div>
                </div>
              ) : null
            }
            sourceDetails={
              invoicingRepairOrder
                ? [
                    {
                      label: t("Repair Order"),
                      value: invoicingRepairOrder.publicId,
                    },
                    {
                      label: t("Opened"),
                      value: invoicingRepairOrder.openedAt || "—",
                    },
                    {
                      label: t("Items"),
                      value: String(invoicingRepairOrder.items?.length ?? 0),
                    },
                    {
                      label: t("Total Amount"),
                      value: `€${Number(
                        invoicingRepairOrder.totalAmount ?? 0,
                      ).toFixed(2)}`,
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
      ) : null}
    </>
  );
};

export default VehiclesService;
