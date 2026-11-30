import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarGlyph, Car, Gauge, Pencil, ShieldCheck, Wrench } from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/services/ServicePageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DotGrid } from "@/components/ui/metric-charts";
import { MetricTile } from "@/components/ui/metric-tile";
import { Breadcrumbs, DetailFacts, FactList } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/section-header";
import { useSetPageActions } from "@/context/PageActionsContext";
import { businessDate, businessToday, formatNumber, formatTimeAgo } from "@/lib/formats";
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
import { VehicleColorSwatch } from "@/components/vehicles/VehicleColorSwatch";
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
    taxGroupId?: string | null;
  }>;
  inventoryItems: Array<{
    publicId: string;
    itemName: string;
    retailPrice?: number;
    costPrice?: number;
    currentStock?: number;
  }>;
};

// A repair order that is finished with: the rest are open.
const CLOSED_REPAIR_STATUSES: string[] = ["completed", "invoiced", "cancelled"];

const VehicleDetailPage = () => {
  const { vehicleId } = useParams<{ vehicleId: string }>();
  const navigate = useNavigate();

  useEffect(() => {
    document.title = `LM Korvin - ${t("Vehicle")}`;
  }, []);

  const { data: pageData, isPending, error, refetch } = useRpcQuery(api.pageData.getVehiclesPageData, {});
  const data = pageData as VehiclesPageData | undefined;

  const vehicle = useMemo(() => data?.vehicles.find((candidate) => candidate.publicId === vehicleId), [data, vehicleId]);
  const linkedRepairOrders = useMemo(
    () => (data?.repairOrders ?? []).filter((order) => order.vehiclePublicId === vehicleId),
    [data, vehicleId],
  );
  const openRepairOrders = useMemo(
    () => linkedRepairOrders.filter((order) => !CLOSED_REPAIR_STATUSES.includes(order.status)).length,
    [linkedRepairOrders],
  );
  const linkedAppointments = useMemo(
    () => (data?.appointments ?? []).filter((appointment) => appointment.vehiclePublicId === vehicleId),
    [data, vehicleId],
  );
  const upcomingAppointments = linkedAppointments.filter(
    (appointment) =>
      (appointment.status === "scheduled" || appointment.status === "confirmed") &&
      Date.parse(appointment.scheduledStart) >= Date.now(),
  ).length;
  const linkedListings = useMemo(
    () => (data?.listings ?? []).filter((listing) => listing.vehiclePublicId === vehicleId),
    [data, vehicleId],
  );
  const linkedRentals = useMemo(
    () => (data?.rentals ?? []).filter((rental) => rental.vehiclePublicId === vehicleId),
    [data, vehicleId],
  );
  const owner = useMemo(
    () => (vehicle?.customerPublicId ? data?.customers.find((customer) => customer.id === vehicle.customerPublicId) : undefined),
    [data, vehicle],
  );

  const [vehicleDialogOpen, setVehicleDialogOpen] = useState(false);
  const [repairDialogOpen, setRepairDialogOpen] = useState(false);
  const [editingRepairOrder, setEditingRepairOrder] = useState<RepairOrderRecord>();
  const [appointmentDialogOpen, setAppointmentDialogOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<ServiceAppointmentRecord>();
  const [listingDialogOpen, setListingDialogOpen] = useState(false);
  const [editingListing, setEditingListing] = useState<VehicleSalesListingRecord>();
  const [markSoldListing, setMarkSoldListing] = useState<VehicleSalesListingRecord | null>(null);
  const [rentalDialogOpen, setRentalDialogOpen] = useState(false);
  const [editingRental, setEditingRental] = useState<RentalAgreementRecord>();
  const [closingRental, setClosingRental] = useState<RentalAgreementRecord | null>(null);

  const headline = vehicle ? formatVehicleHeadline(vehicle) || vehicle.publicId : "";

  // Two levels (DESIGN.md, "Detail page"): the module, then the record.
  const breadcrumbs = (
    <Breadcrumbs
      items={[{ label: t("Vehicles"), to: "/operations/vehicles" }, ...(vehicle ? [{ label: headline }] : [])]}
    />
  );

  useSetPageActions(
    vehicle ? (
      <Button onClick={() => setVehicleDialogOpen(true)}>
        <Pencil className="h-4 w-4" />
        {t("Edit Vehicle")}
      </Button>
    ) : null,
  );

  const backToList = (
    <Button onClick={() => navigate("/operations/vehicles")}>
      <ArrowLeft className="h-4 w-4" />
      {t("Back to Vehicles")}
    </Button>
  );

  if (!vehicle) {
    const missing = data !== undefined;
    return (
      <ServicePageShell
        title={t("Vehicles")}
        breadcrumbs={breadcrumbs}
        showInitialSkeleton={isPending}
        showFatalError={missing || Boolean(error)}
        onRetry={missing ? undefined : () => void refetch()}
        fatalErrorTitle={missing ? t("Vehicle not found") : undefined}
        fatalErrorDescription={missing ? t("This vehicle may have been deleted.") : undefined}
        fatalErrorAction={missing ? backToList : undefined}
      />
    );
  }

  const notRecorded = <span className="font-normal text-muted-foreground">{t("Not recorded")}</span>;
  const date = (value?: string | null) => (value ? formatVehicleDate(value) : notRecorded);
  const sold = vehicle.ownership === "dealer_stock";
  const rented = vehicle.ownership === "rental_fleet";

  return (
    <>
      <ServicePageShell
        breadcrumbs={breadcrumbs}
        media={
          <div className="flex size-12 items-center justify-center rounded-lg border border-border bg-secondary text-muted-foreground">
            <Car className="h-6 w-6" />
          </div>
        }
        title={
          <span className="inline-flex flex-wrap items-center gap-2.5">
            <span>{headline}</span>
            <Badge variant="secondary" icon={null}>
              {translateLabel(VEHICLE_OWNERSHIP_LABELS, vehicle.ownership)}
            </Badge>
          </span>
        }
        description={
          <DetailFacts
            items={[
              { label: t("Code"), value: <span className="font-mono tabular-nums">{vehicle.publicId}</span> },
              ...(vehicle.licensePlate
                ? [{ label: t("License Plate"), value: <span className="font-mono">{vehicle.licensePlate}</span> }]
                : []),
              ...(vehicle.vin ? [{ label: t("VIN"), value: <span className="font-mono">{vehicle.vin}</span> }] : []),
              ...(owner
                ? [
                    {
                      label: t("Customer"),
                      value: (
                        <Link to={`/operations/customers/customer/${owner.id}`} className="text-primary hover:underline">
                          {owner.full_name}
                        </Link>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              variant="status"
              title={t("Mileage")}
              value={
                <span className="font-mono tabular-nums">
                  {typeof vehicle.mileage === "number" ? formatNumber(vehicle.mileage) : "—"}
                </span>
              }
              icon={Gauge}
            />
            <MetricTile
              title={t("Repair Orders")}
              value={<span className="font-mono tabular-nums">{linkedRepairOrders.length}</span>}
              hint={`${t("Open")} ${formatNumber(openRepairOrders)}`}
              chart={<DotGrid filled={openRepairOrders} total={linkedRepairOrders.length} />}
              icon={Wrench}
            />
            <MetricTile
              title={t("Appointments")}
              value={<span className="font-mono tabular-nums">{linkedAppointments.length}</span>}
              hint={`${t("Upcoming")} ${formatNumber(upcomingAppointments)}`}
              chart={<DotGrid filled={upcomingAppointments} total={linkedAppointments.length} />}
              icon={CalendarGlyph}
            />
            <MetricTile
              variant="status"
              title={t("Next Service Due")}
              value={
                <span className="font-mono tabular-nums">
                  {vehicle.nextServiceDueDate ? formatVehicleDate(vehicle.nextServiceDueDate) : "—"}
                </span>
              }
              hint={
                vehicle.nextServiceDueDate ? (
                  // Overdue is the one state here that needs a colour.
                  <span className={businessDate(vehicle.nextServiceDueDate) < businessToday() ? "text-destructive" : undefined}>
                    {formatTimeAgo(vehicle.nextServiceDueDate)}
                  </span>
                ) : undefined
              }
              icon={ShieldCheck}
            />
          </div>
        }
      >
        <div className="flex flex-col gap-[var(--section-gap)]">
          <PageSection title={t("Repair Orders")}>
            <RepairOrdersTable
              related
              emptyLabel={t("No repair orders for this vehicle yet.")}
              repairOrders={linkedRepairOrders}
              vehicles={[vehicle]}
              onEdit={(order) => {
                setEditingRepairOrder(order);
                setRepairDialogOpen(true);
              }}
            />
          </PageSection>

          <PageSection title={t("Appointments")}>
            <AppointmentsTable
              related
              emptyLabel={t("No appointments for this vehicle yet.")}
              appointments={linkedAppointments}
              vehicles={[vehicle]}
              onEdit={(appointment) => {
                setEditingAppointment(appointment);
                setAppointmentDialogOpen(true);
              }}
            />
          </PageSection>

          {sold ? (
            <PageSection title={t("Sales Listings")}>
              <VehicleSalesListingsTable
                related
                emptyLabel={t("This vehicle has not been listed for sale.")}
                listings={linkedListings}
                vehicles={[vehicle]}
                onEdit={(listing) => {
                  setEditingListing(listing);
                  setListingDialogOpen(true);
                }}
                onMarkSold={(listing) => setMarkSoldListing(listing)}
              />
            </PageSection>
          ) : null}

          {rented ? (
            <PageSection title={t("Rental Agreements")}>
              <RentalAgreementsTable
                related
                emptyLabel={t("This vehicle has not been rented out yet.")}
                rentals={linkedRentals}
                vehicles={[vehicle]}
                customers={data?.customers ?? []}
                onEdit={(rental) => {
                  setEditingRental(rental);
                  setRentalDialogOpen(true);
                }}
                onClose={(rental) => setClosingRental(rental)}
              />
            </PageSection>
          ) : null}

          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>{t("Vehicle details")}</CardTitle>
              </CardHeader>
              <CardContent>
                <FactList
                  items={[
                    { label: t("Make"), value: vehicle.make || notRecorded },
                    { label: t("Model"), value: vehicle.model || notRecorded },
                    { label: t("Year"), value: vehicle.year ?? notRecorded },
                    {
                      label: t("Color"),
                      value: vehicle.color ? (
                        <span className="inline-flex items-center gap-2">
                          <VehicleColorSwatch color={vehicle.color} />
                          {t(vehicle.color)}
                        </span>
                      ) : (
                        notRecorded
                      ),
                    },
                  ]}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t("Engine")}</CardTitle>
              </CardHeader>
              <CardContent>
                <FactList
                  items={[
                    {
                      label: t("Fuel Type"),
                      value: vehicle.fuelType ? translateLabel(VEHICLE_FUEL_LABELS, vehicle.fuelType) : notRecorded,
                    },
                    {
                      label: t("Transmission"),
                      value: vehicle.transmission
                        ? translateLabel(VEHICLE_TRANSMISSION_LABELS, vehicle.transmission)
                        : notRecorded,
                    },
                    { label: t("Engine Size (cc)"), value: vehicle.engineSizeCc ?? notRecorded },
                    { label: t("Engine Power (kW)"), value: vehicle.enginePowerKw ?? notRecorded },
                  ]}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t("Registration")}</CardTitle>
              </CardHeader>
              <CardContent>
                <FactList
                  items={[
                    { label: t("First Registration"), value: date(vehicle.firstRegistrationDate) },
                    { label: t("MOT / KTEO Due"), value: date(vehicle.motDueDate) },
                    { label: t("Insurance Expiry"), value: date(vehicle.insuranceExpiryDate) },
                  ]}
                />
              </CardContent>
            </Card>
          </section>

          {vehicle.notes ? (
            <PageSection title={t("Notes")}>
              <Card>
                <CardContent className="whitespace-pre-wrap pt-4 text-sm">{vehicle.notes}</CardContent>
              </Card>
            </PageSection>
          ) : null}
        </div>
      </ServicePageShell>

      <VehicleDialog
        open={vehicleDialogOpen}
        onClose={() => setVehicleDialogOpen(false)}
        vehicle={vehicle}
        customers={data?.customers ?? []}
      />
      {data ? (
        <>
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
          <CloseRentalDialog open={Boolean(closingRental)} onClose={() => setClosingRental(null)} rental={closingRental} />
        </>
      ) : null}
    </>
  );
};

export default VehicleDetailPage;
