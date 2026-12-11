import { useMemo, useState } from "react";
import { MODULES, recordPath } from "@/lib/modules";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeftIcon, CalendarIcon, CarIcon, GaugeIcon, PencilIcon, ShieldCheckIcon, WrenchIcon, FileMagnifyingGlassIcon } from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/services/ServicePageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DotGrid } from "@/components/ui/metric-charts";
import { MetricTile } from "@/components/ui/metric-tile";
import { Breadcrumbs, DetailFacts, FactList } from "@/components/ui/page-header";
import { PageSection } from "@/components/ui/section-header";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useBusiness } from "@/context/BusinessContext";
import { businessDate, businessToday, formatDate, formatNumber, formatTimeAgo, RECORD_DATE, weekStartsOn } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import type { Customer } from "@/lib/customers-storage";
import type {
  RentalAgreementRecord,
  RepairOrderRecord,
  VehicleRecord,
  VehicleSalesListingRecord,
} from "@/lib/vehicles-storage";
import type { ServiceAppointmentRecord } from "@/lib/appointments-storage";
import VehicleDialog from "@/components/vehicles/VehicleDialog";
import RepairOrdersTable from "@/components/vehicles/RepairOrdersTable";
import RepairOrderDialog from "@/components/vehicles/RepairOrderDialog";
import AppointmentsTable from "@/components/appointments/AppointmentsTable";
import AppointmentDialog from "@/components/appointments/AppointmentDialog";
import RentalAgreementsTable from "@/components/vehicles/RentalAgreementsTable";
import RentalAgreementDialog from "@/components/vehicles/RentalAgreementDialog";
import CloseRentalDialog from "@/components/vehicles/CloseRentalDialog";
import VehicleSalesListingsTable from "@/components/vehicles/VehicleSalesListingsTable";
import VehicleSalesListingDialog from "@/components/vehicles/VehicleSalesListingDialog";
import MarkSoldDialog from "@/components/vehicles/MarkSoldDialog";
import { ColorDot } from "@/components/ui/color-dot";
import { vehicleColorHex } from "@/components/vehicles/vehicle-data";
import {
  VEHICLE_FUEL,
  VEHICLE_OWNERSHIP,
  VEHICLE_TRANSMISSION,
  formatVehicleHeadline,
} from "@/components/vehicles/vehicle-ui";
import { api } from "@/lib/rpc-api";
import { ZeroState } from "@/components/ui/state";
import { NotRecorded, RECORD_LINK_CLASS } from "@/components/ui/record";
import { Figure } from "@/components/ui/figure";
import { customerDisplayName } from "@/shared/customer-name";
import { OPEN_REPAIR_ORDER_STATUSES, UPCOMING_APPOINTMENT_STATUSES } from "@/shared/vocabularies";

type VehiclesPageData = {
  vehicles: VehicleRecord[];
  repairOrders: RepairOrderRecord[];
  appointments: ServiceAppointmentRecord[];
  listings: VehicleSalesListingRecord[];
  rentals: RentalAgreementRecord[];
  customers: Customer[];
  productsServices: Array<{
    id: string;
    customName: string;
    defaultPrice?: number;
    taxGroupId?: string | null;
  }>;
  inventoryItems: Array<{
    id: string;
    itemName: string;
    retailPrice?: number;
    costPrice?: number;
    currentStock?: number;
  }>;
};

const VehicleDetailPage = () => {
  const { timeZone } = useBusiness();
  const { id: vehicleId } = useParams();
  const navigate = useNavigate();

  const { data: pageData, isPending, refetch } = useRpcQuery(api.pageData.getVehiclesPageData, { weekStartsOn: weekStartsOn() });
  // shortcut: the server's read is now typed and this page's hand-written shape differs from it; replace with the server type in the client-data fixes.
  const data = pageData as unknown as VehiclesPageData | undefined;

  const vehicle = useMemo(() => data?.vehicles.find((candidate) => candidate.publicId === vehicleId), [data, vehicleId]);
  const linkedRepairOrders = useMemo(
    () => (data?.repairOrders ?? []).filter((order) => order.vehicleId === vehicleId),
    [data, vehicleId],
  );
  const openRepairOrders = useMemo(
    () => linkedRepairOrders.filter((order) => OPEN_REPAIR_ORDER_STATUSES.includes(order.status)).length,
    [linkedRepairOrders],
  );
  const linkedAppointments = useMemo(
    () => (data?.appointments ?? []).filter((appointment) => appointment.vehicleId === vehicleId),
    [data, vehicleId],
  );
  const upcomingAppointments = linkedAppointments.filter(
    (appointment) =>
      UPCOMING_APPOINTMENT_STATUSES.includes(appointment.status ?? "scheduled") &&
      Date.parse(appointment.scheduledStart) >= Date.now(),
  ).length;
  const linkedListings = useMemo(
    () => (data?.listings ?? []).filter((listing) => listing.vehicleId === vehicleId),
    [data, vehicleId],
  );
  const linkedRentals = useMemo(
    () => (data?.rentals ?? []).filter((rental) => rental.vehicleId === vehicleId),
    [data, vehicleId],
  );
  const owner = useMemo(
    () => (vehicle?.customerId ? data?.customers.find((customer) => customer.id === vehicle.customerId) : undefined),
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
      items={[{ label: t(MODULES.vehicles.label), to: MODULES.vehicles.path }, ...(vehicle ? [{ label: headline }] : [])]}
    />
  );

  useSetPageActions(
    vehicle ? (
      <Button onClick={() => setVehicleDialogOpen(true)}>
        <PencilIcon />
        {t("Edit Vehicle")}
      </Button>
    ) : null,
  );

  const backToList = (
    <Button onClick={() => navigate(MODULES.vehicles.path)}>
      <ArrowLeftIcon />
      {t("Back to Vehicles")}
    </Button>
  );

  if (!vehicle) {
    const missing = data !== undefined;
    return (
      <ServicePageShell
        title={t("Vehicles")}
        breadcrumbs={breadcrumbs}
        state={isPending ? "loading" : missing ? "ready" : "error"}
        onRetry={() => void refetch()}
      >
        <ZeroState
          icon={<FileMagnifyingGlassIcon />}
          title={t("Vehicle not found")}
          description={t("This vehicle may have been deleted.")}
          action={backToList}
        />
      </ServicePageShell>
    );
  }

  const date = (value?: string | null) => (value ? formatDate(value, RECORD_DATE) : <NotRecorded />);
  const sold = vehicle.ownership === "dealer_stock";
  const rented = vehicle.ownership === "rental_fleet";

  return (
    <>
      <ServicePageShell
        breadcrumbs={breadcrumbs}
        media={
          <div className="kleaf-icon-tile size-12 rounded-lg">
            <CarIcon className="h-6 w-6" />
          </div>
        }
        title={headline}
        badge={
          <Badge tone="neutral" icon={null}>
              {VEHICLE_OWNERSHIP.label(vehicle.ownership)}
            </Badge>
        }
        description={
          <DetailFacts
            items={[
              { label: t("Code"), value: <Figure>{vehicle.publicId}</Figure> },
              ...(vehicle.licensePlate
                ? [{ label: t("License Plate"), value: <span className="font-mono">{vehicle.licensePlate}</span> }]
                : []),
              ...(vehicle.vin ? [{ label: t("VIN"), value: <span className="font-mono">{vehicle.vin}</span> }] : []),
              ...(owner
                ? [
                    {
                      label: t("Customer"),
                      value: (
                        <Link to={recordPath("customers", owner.id)} className={RECORD_LINK_CLASS}>
                          {customerDisplayName(owner)}
                        </Link>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        }
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="status"
              title={t("Mileage")}
              value={typeof vehicle.mileage === "number" ? formatNumber(vehicle.mileage) : "—"}
              icon={GaugeIcon}
            />
            <MetricTile
              title={t("Repair orders")}
              value={linkedRepairOrders.length}
              hint={`${t("Open")} ${formatNumber(openRepairOrders)}`}
              chart={<DotGrid filled={openRepairOrders} total={linkedRepairOrders.length} />}
              icon={WrenchIcon}
            />
            <MetricTile
              title={t("Appointments")}
              value={linkedAppointments.length}
              hint={t("Upcoming: {{count}}", { count: formatNumber(upcomingAppointments) })}
              chart={<DotGrid filled={upcomingAppointments} total={linkedAppointments.length} />}
              icon={CalendarIcon}
            />
            <MetricTile
              variant="status"
              title={t("Next Service Due")}
              value={formatDate(vehicle.nextServiceDueDate, RECORD_DATE)}
              hint={
                vehicle.nextServiceDueDate ? (
                  // Overdue is the one state here that needs a colour.
                  <span className={businessDate(vehicle.nextServiceDueDate, timeZone) < businessToday(timeZone) ? "text-destructive" : undefined}>
                    {formatTimeAgo(vehicle.nextServiceDueDate)}
                  </span>
                ) : undefined
              }
              icon={ShieldCheckIcon}
            />
          </div>
        }
      >
        <div className="flex flex-col gap-[var(--section-gap)]">
          <PageSection title={t("Repair orders")}>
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
              workshop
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

          <section className="kleaf-detail-grid">
            <Card>
              <CardHeader>
                <CardTitle>{t("Vehicle details")}</CardTitle>
              </CardHeader>
              <CardContent>
                <FactList
                  items={[
                    { label: t("Make"), value: vehicle.make || <NotRecorded /> },
                    { label: t("Model"), value: vehicle.model || <NotRecorded /> },
                    { label: t("Year"), value: vehicle.year ?? <NotRecorded /> },
                    {
                      label: t("Color"),
                      value: vehicle.color ? (
                        <span className="inline-flex items-center gap-2">
                          {vehicleColorHex(vehicle.color) ? <ColorDot color={vehicleColorHex(vehicle.color)} /> : null}
                          {t(vehicle.color)}
                        </span>
                      ) : (
                        <NotRecorded />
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
                      value: vehicle.fuelType ? VEHICLE_FUEL.label(vehicle.fuelType) : <NotRecorded />,
                    },
                    {
                      label: t("Transmission"),
                      value: vehicle.transmission
                        ? VEHICLE_TRANSMISSION.label(vehicle.transmission)
                        : <NotRecorded />,
                    },
                    { label: t("Engine Size (cc)"), value: vehicle.engineSizeCc ?? <NotRecorded /> },
                    { label: t("Engine Power (kW)"), value: vehicle.enginePowerKw ?? <NotRecorded /> },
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
            workshop
          />
          <VehicleSalesListingDialog
            open={listingDialogOpen}
            onClose={() => {
              setListingDialogOpen(false);
              setEditingListing(undefined);
            }}
            listing={editingListing}
            vehicles={data.vehicles}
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
