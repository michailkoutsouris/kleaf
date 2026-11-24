import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarGlyph,
  CalendarCheck,
  Car,
  ChevronRight,
  Edit,
  Fuel,
  Gauge,
  Hash,
  Key,
  Palette,
  ShieldCheck,
  Tag,
  UserRound,
  Wrench,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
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
import { cn } from "@/lib/utils";
import type { Customer } from "@/lib/storage";
import type {
  RentalAgreementRecord,
  RepairOrderRecord,
  ServiceAppointmentRecord,
  VehicleRecord,
  VehicleSalesListingRecord,
} from "@/lib/vehicles-storage";
import VehicleDialog from "@/components/vehicles/VehicleDialog";
import RepairOrdersTable from "@/components/vehicles/RepairOrdersTable";
import RepairOrderDialog from "@/components/vehicles/RepairOrderDialog";
import AppointmentsTable from "@/components/vehicles/AppointmentsTable";
import AppointmentDialog from "@/components/vehicles/AppointmentDialog";
import RentalAgreementsTable from "@/components/vehicles/RentalAgreementsTable";
import RentalAgreementDialog from "@/components/vehicles/RentalAgreementDialog";
import CloseRentalDialog from "@/components/vehicles/CloseRentalDialog";
import VehicleSalesListingsTable from "@/components/vehicles/VehicleSalesListingsTable";
import VehicleSalesListingDialog from "@/components/vehicles/VehicleSalesListingDialog";
import MarkSoldDialog from "@/components/vehicles/MarkSoldDialog";
import {
  VEHICLE_FUEL_LABELS,
  VEHICLE_OWNERSHIP_LABELS,
  VEHICLE_TRANSMISSION_LABELS,
  formatVehicleDate,
  formatVehicleHeadline,
  translateLabel,
} from "@/components/vehicles/vehicle-ui";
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
    publicId: string;
    itemName: string;
    retailPrice?: number;
    costPrice?: number;
    currentStock?: number;
  }>;
};

const COLOR_SWATCH_CLASSES: Record<string, string> = {
  black: "bg-zinc-950",
  white: "bg-white",
  silver: "bg-slate-300",
  gray: "bg-zinc-500",
  grey: "bg-zinc-500",
  blue: "bg-blue-600",
  red: "bg-red-600",
  green: "bg-emerald-600",
  yellow: "bg-yellow-400",
  orange: "bg-orange-500",
  brown: "bg-amber-900",
};

const getColorSwatchClass = (color?: string) => {
  if (!color) return "bg-muted";
  return COLOR_SWATCH_CLASSES[color.trim().toLowerCase()] ?? "bg-muted";
};

const BrandBadge = ({ make }: { make?: string }) => {
  const label = make?.trim() || "—";
  const initials = label === "—" ? "—" : label.slice(0, 2).toUpperCase();

  return (
    <div className="flex items-center gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-sm font-semibold tracking-wide text-foreground">
        {initials}
      </div>
      <div className="min-w-0">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">
          {t("Make")}
        </div>
        <div className="truncate text-sm font-semibold">{label}</div>
      </div>
    </div>
  );
};

const LicensePlate = ({ value }: { value?: string }) => (
  <span className="inline-flex min-h-8 items-center overflow-hidden rounded border border-foreground/70 bg-background text-sm font-semibold uppercase tracking-[0.12em] text-foreground shadow-sm">
    <span className="flex h-8 items-center bg-primary px-1.5 text-[0.56rem] font-bold tracking-normal text-primary-foreground">
      GR
    </span>
    <span className="px-3 font-mono">{value || "—"}</span>
  </span>
);

const VehicleInfoItem = ({
  icon: Icon,
  label,
  value,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value?: React.ReactNode;
  children?: React.ReactNode;
}) => (
  <div className="flex min-w-0 items-start gap-3 rounded-md border border-border bg-card/70 p-3">
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-muted-foreground">
      <Icon className="h-4 w-4" />
    </div>
    <div className="min-w-0 space-y-1">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="min-w-0 text-sm font-medium">{children ?? value ?? "—"}</div>
    </div>
  </div>
);

const VehicleDetailPage = () => {
  const { vehicleId } = useParams<{ vehicleId: string }>();
  const navigate = useNavigate();
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();

  useEffect(() => {
    document.title = `LM Korvin - ${t("Vehicle")}`;
  }, []);

  const { data: pageData, isPending: isInitialLoading } = useRpcQuery(
    api.pageData.getVehiclesPageData,
    {},
    { enabled: hasOrganization },
  );
  const data = pageData as VehiclesPageData | undefined;

  const vehicle = useMemo(
    () =>
      data?.vehicles.find((candidate) => candidate.publicId === vehicleId),
    [data, vehicleId],
  );

  const linkedRepairOrders = useMemo(
    () =>
      (data?.repairOrders ?? []).filter(
        (order) => order.vehiclePublicId === vehicleId,
      ),
    [data, vehicleId],
  );
  const linkedAppointments = useMemo(
    () =>
      (data?.appointments ?? []).filter(
        (appointment) => appointment.vehiclePublicId === vehicleId,
      ),
    [data, vehicleId],
  );
  const linkedListings = useMemo(
    () =>
      (data?.listings ?? []).filter(
        (listing) => listing.vehiclePublicId === vehicleId,
      ),
    [data, vehicleId],
  );
  const linkedRentals = useMemo(
    () =>
      (data?.rentals ?? []).filter(
        (rental) => rental.vehiclePublicId === vehicleId,
      ),
    [data, vehicleId],
  );
  const owner = useMemo(() => {
    if (!vehicle?.customerPublicId) return undefined;
    return data?.customers.find(
      (customer) => customer.id === vehicle.customerPublicId,
    );
  }, [data, vehicle]);

  // Dialog state
  const [vehicleDialogOpen, setVehicleDialogOpen] = useState(false);
  const [repairDialogOpen, setRepairDialogOpen] = useState(false);
  const [editingRepairOrder, setEditingRepairOrder] =
    useState<RepairOrderRecord>();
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

  const breadcrumb = (
    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <Link
        to="/operations"
        className="transition-colors hover:text-foreground"
      >
        {t("Operations")}
      </Link>
      <ChevronRight className="h-4 w-4" />
      <Link
        to="/operations/vehicles"
        className="transition-colors hover:text-foreground"
      >
        {t("Vehicles")}
      </Link>
      {vehicle ? (
        <>
          <ChevronRight className="h-4 w-4" />
          <span className="text-foreground">
            {formatVehicleHeadline(vehicle) || vehicle.publicId}
          </span>
        </>
      ) : null}
    </div>
  );

  useSetPageActions(
    canEdit && vehicle ? (
      <Button onClick={() => setVehicleDialogOpen(true)}>
        <Edit className="h-4 w-4" />
        {t("Edit Vehicle")}
      </Button>
    ) : null,
  );

  if (!hasOrganization) {
    return (
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.vehicles}
        title={t("Vehicle")}
        showEmptyState
        emptyState={<OrganizationRequiredState />}
      />
    );
  }

  if (isInitialLoading || !data) {
    return (
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.vehicles}
        title={t("Vehicle")}
        showInitialSkeleton
        initialSkeleton={
          <ServicePageInitialSkeleton metricsCount={3} />
        }
      />
    );
  }

  if (!vehicle) {
    return (
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.vehicles}
        title={t("Vehicle not found")}
        description={t("This vehicle may have been deleted.")}
      >
        <Button variant="outline" onClick={() => navigate("/operations/vehicles")}>
          <ArrowLeft className="h-4 w-4" />
          {t("Back to Vehicles")}
        </Button>
      </ServicePageShell>
    );
  }

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.vehicles}
        breadcrumbs={breadcrumb}
        kicker={translateLabel(VEHICLE_OWNERSHIP_LABELS, vehicle.ownership)}
        title={formatVehicleHeadline(vehicle) || vehicle.publicId}
        description={
          [vehicle.licensePlate, vehicle.vin]
            .filter(Boolean)
            .join(" · ") || undefined
        }
        metrics={
          <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <MetricTile
                title={t("Mileage")}
                value={
                  typeof vehicle.mileage === "number" ? (
                    <span className="font-mono tabular-nums">
                      {vehicle.mileage.toLocaleString()}
                    </span>
                  ) : (
                    "—"
                  )
                }
                icon={Gauge}
              />
              <MetricTile
                title={t("Repair Orders")}
                value={
                  <span className="font-mono tabular-nums">
                    {linkedRepairOrders.length}
                  </span>
                }
                icon={Wrench}
              />
              <MetricTile
                title={t("Appointments")}
                value={
                  <span className="font-mono tabular-nums">
                    {linkedAppointments.length}
                  </span>
                }
                icon={CalendarGlyph}
              />
              <MetricTile
                title={t("Next Service Due")}
                value={
                  vehicle.nextServiceDueDate ? (
                    formatVehicleDate(vehicle.nextServiceDueDate)
                  ) : (
                    "—"
                  )
                }
                icon={Key}
              />
            </div>

            <div className="rounded-md border border-border bg-card/60 p-4">
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                <div className="rounded-md border border-border bg-card/70 p-3">
                  <BrandBadge make={vehicle.make} />
                </div>
                <VehicleInfoItem icon={Car} label={t("Model")}>
                  <span>{vehicle.model || "—"}</span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={CalendarCheck} label={t("Year")}>
                  <span>{vehicle.year ?? "—"}</span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={Hash} label={t("License Plate")}>
                  <LicensePlate value={vehicle.licensePlate} />
                </VehicleInfoItem>
                <VehicleInfoItem icon={Palette} label={t("Color")}>
                  <span className="inline-flex items-center gap-2">
                    <span
                      className={cn(
                        "h-3.5 w-3.5 rounded-full border border-border",
                        getColorSwatchClass(vehicle.color),
                      )}
                    />
                    {vehicle.color || "—"}
                  </span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={Fuel} label={t("Fuel Type")}>
                  <span>
                    {vehicle.fuelType
                      ? translateLabel(VEHICLE_FUEL_LABELS, vehicle.fuelType)
                      : "—"}
                  </span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={Wrench} label={t("Transmission")}>
                  <span>
                    {vehicle.transmission
                      ? translateLabel(
                          VEHICLE_TRANSMISSION_LABELS,
                          vehicle.transmission,
                        )
                      : "—"}
                  </span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={Gauge} label={t("Engine Size (cc)")}>
                  <span>{vehicle.engineSizeCc ?? "—"}</span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={Gauge} label={t("Engine Power (kW)")}>
                  <span>{vehicle.enginePowerKw ?? "—"}</span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={CalendarCheck} label={t("First Registration")}>
                  <span>
                    {vehicle.firstRegistrationDate
                      ? formatVehicleDate(vehicle.firstRegistrationDate)
                      : "—"}
                  </span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={ShieldCheck} label={t("MOT / KTEO Due")}>
                  <span>
                    {vehicle.motDueDate
                      ? formatVehicleDate(vehicle.motDueDate)
                      : "—"}
                  </span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={ShieldCheck} label={t("Insurance Expiry")}>
                  <span>
                    {vehicle.insuranceExpiryDate
                      ? formatVehicleDate(vehicle.insuranceExpiryDate)
                      : "—"}
                  </span>
                </VehicleInfoItem>
                <VehicleInfoItem icon={UserRound} label={t("Customer")}>
                  {owner ? (
                    <Link
                      to={`/operations/customers/customer/${owner.id}`}
                      className="transition-colors hover:text-primary hover:underline"
                    >
                      {owner.full_name}
                    </Link>
                  ) : (
                    "—"
                  )}
                </VehicleInfoItem>
                {vehicle.vin ? (
                  <VehicleInfoItem icon={Hash} label={t("VIN")}>
                    <span className="font-mono text-xs">{vehicle.vin}</span>
                  </VehicleInfoItem>
                ) : null}
                {vehicle.notes ? (
                  <VehicleInfoItem icon={Tag} label={t("Notes")}>
                    <span>{vehicle.notes}</span>
                  </VehicleInfoItem>
                ) : null}
              </div>
            </div>
          </div>
        }
      >
        <div className="mt-6 space-y-4 section-change">
          <Tabs defaultValue="service-history" className="space-y-4">
            <TabsList macroKeys>
              <TabsTrigger value="service-history">
                {t("Repair Orders")} ({linkedRepairOrders.length})
              </TabsTrigger>
              <TabsTrigger value="appointments">
                {t("Appointments")} ({linkedAppointments.length})
              </TabsTrigger>
              {vehicle.ownership === "dealer_stock" ||
              vehicle.ownership === "rental_fleet" ? (
                <TabsTrigger value="invoicing">
                  {t("Invoicing")} ({linkedListings.length + linkedRentals.length})
                </TabsTrigger>
              ) : null}
            </TabsList>

            <TabsContent value="service-history" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Workshop jobs")} />
              <RepairOrdersTable
                repairOrders={linkedRepairOrders}
                vehicles={[vehicle]}
                canManage={canEdit}
                onEdit={(order) => {
                  setEditingRepairOrder(order);
                  setRepairDialogOpen(true);
                }}
              />
            </TabsContent>
            <TabsContent value="appointments" className="space-y-4">
              <SectionHeader className="pt-1" title={t("Service bookings")} />
              <AppointmentsTable
                appointments={linkedAppointments}
                vehicles={[vehicle]}
                canManage={canEdit}
                onEdit={(appointment) => {
                  setEditingAppointment(appointment);
                  setAppointmentDialogOpen(true);
                }}
              />
            </TabsContent>
            {vehicle.ownership === "dealer_stock" ||
            vehicle.ownership === "rental_fleet" ? (
              <TabsContent value="invoicing" className="space-y-4">
                <SectionHeader className="pt-1" title={t("Issued documents")} />
                {vehicle.ownership === "dealer_stock" ? (
                  <VehicleSalesListingsTable
                    listings={linkedListings}
                    vehicles={[vehicle]}
                    canManage={canEdit}
                    onEdit={(listing) => {
                      setEditingListing(listing);
                      setListingDialogOpen(true);
                    }}
                    onMarkSold={(listing) => setMarkSoldListing(listing)}
                  />
                ) : null}
                {vehicle.ownership === "rental_fleet" ? (
                  <RentalAgreementsTable
                    rentals={linkedRentals}
                    vehicles={[vehicle]}
                    customers={data.customers}
                    canManage={canEdit}
                    onEdit={(rental) => {
                      setEditingRental(rental);
                      setRentalDialogOpen(true);
                    }}
                    onClose={(rental) => setClosingRental(rental)}
                  />
                ) : null}
              </TabsContent>
            ) : null}
          </Tabs>
        </div>
      </ServicePageShell>

      {canEdit ? (
        <>
          <VehicleDialog
            open={vehicleDialogOpen}
            onClose={() => setVehicleDialogOpen(false)}
            vehicle={vehicle}
            customers={data.customers}
          />
          <RepairOrderDialog
            open={repairDialogOpen}
            onClose={() => {
              setRepairDialogOpen(false);
              setEditingRepairOrder(undefined);
            }}
            repairOrder={editingRepairOrder}
            vehicles={data.vehicles}
            customers={data.customers}
            productsServices={data.productsServices}
            inventoryItems={data.inventoryItems}
          />
          <AppointmentDialog
            open={appointmentDialogOpen}
            onClose={() => {
              setAppointmentDialogOpen(false);
              setEditingAppointment(undefined);
            }}
            appointment={editingAppointment}
            vehicles={data.vehicles}
            customers={data.customers}
          />
          <VehicleSalesListingDialog
            open={listingDialogOpen}
            onClose={() => {
              setListingDialogOpen(false);
              setEditingListing(undefined);
            }}
            listing={editingListing}
            vehicles={data.vehicles}
            customers={data.customers}
          />
          <MarkSoldDialog
            open={Boolean(markSoldListing)}
            onClose={() => setMarkSoldListing(null)}
            listing={markSoldListing}
            customers={data.customers}
          />
          <RentalAgreementDialog
            open={rentalDialogOpen}
            onClose={() => {
              setRentalDialogOpen(false);
              setEditingRental(undefined);
            }}
            rental={editingRental}
            vehicles={data.vehicles}
            customers={data.customers}
          />
          <CloseRentalDialog
            open={Boolean(closingRental)}
            onClose={() => setClosingRental(null)}
            rental={closingRental}
          />
        </>
      ) : null}
    </>
  );
};

export default VehicleDetailPage;
