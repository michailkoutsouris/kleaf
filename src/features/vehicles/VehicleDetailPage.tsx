import { useState } from "react";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { MODULES, recordPath } from "@/lib/modules";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeftIcon, CalendarIcon, CarIcon, GaugeIcon, PencilIcon, ShieldCheckIcon, WrenchIcon, FileMagnifyingGlassIcon } from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/ServicePageShell";
import { VocabularyBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DotGrid } from "@/components/ui/metric-charts";
import { MetricTile } from "@/components/ui/metric-tile";
import { Breadcrumbs, DetailFacts, FactList } from "@/components/ui/page-header";
import { PageSection, NotesPageSection } from "@/components/ui/section-header";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useBusiness } from "@/context/BusinessContext";
import { businessDate, businessToday, formatDate, formatNumber, formatTimeAgo, RECORD_DATE } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { labelValue, t } from "@/lib/i18n";
import type {
  RentalAgreementRecord,
  RepairOrderRecord,
  VehicleSalesListingRecord,
} from "./vehicles-storage";
import type { ServiceAppointmentRecord } from "@/features/appointments/appointments-storage";
import VehicleDialog from "./VehicleDialog";
import RepairOrdersTable from "./RepairOrdersTable";
import RepairOrderDialog from "./RepairOrderDialog";
import AppointmentsTable from "@/features/appointments/AppointmentsTable";
import AppointmentDialog from "@/features/appointments/AppointmentDialog";
import RentalAgreementsTable from "./RentalAgreementsTable";
import RentalAgreementDialog from "./RentalAgreementDialog";
import CloseRentalDialog from "./CloseRentalDialog";
import VehicleSalesListingsTable from "./VehicleSalesListingsTable";
import VehicleSalesListingDialog from "./VehicleSalesListingDialog";
import MarkSoldDialog from "./MarkSoldDialog";
import { ColorDot } from "@/components/ui/color-dot";
import { vehicleColorHex, vehicleColorLabel, vehicleMakeLabel } from "./vehicle-data";
import {
  VEHICLE_FUEL,
  VEHICLE_OWNERSHIP,
  VEHICLE_TRANSMISSION,
} from "./vehicle-ui";
import { vehicleHeadline } from "@/shared/vehicle-label";
import { api } from "@/lib/rpc-api";
import { ZeroState } from "@/components/ui/state";
import { NotRecorded, RECORD_LINK_CLASS } from "@/components/ui/record";
import { Figure, Code } from "@/components/ui/figure";
import { customerDisplayName } from "@/shared/customer-name";
import { OPEN_REPAIR_ORDER_STATUSES, UPCOMING_APPOINTMENT_STATUSES } from "@/shared/vocabularies";
import { RECORD_WORDING } from "@/lib/record-wording";
import { FIELD_LABELS } from "@/shared/field-labels";

const VehicleDetailPage = () => {
  const { timeZone } = useBusiness();
  const { id: vehicleId } = useParams();
  const navigate = useNavigate();

  const pageRead = useRpcQuery(api.pageData.getVehicleDetailPageData, { id: vehicleId ?? "" }, { enabled: Boolean(vehicleId) });
  const data = pageRead.data;

  const vehicle = data?.vehicle ?? undefined;
  const linkedRepairOrders = data?.repairOrders ?? [];
  const openRepairOrders = linkedRepairOrders.filter((order) => OPEN_REPAIR_ORDER_STATUSES.includes(order.status)).length;
  const linkedAppointments = data?.appointments ?? [];
  const upcomingAppointments = linkedAppointments.filter(
    (appointment) =>
      UPCOMING_APPOINTMENT_STATUSES.includes(appointment.status ?? "scheduled") &&
      Date.parse(appointment.scheduledStart) >= Date.now(),
  ).length;
  const linkedListings = data?.listings ?? [];
  const linkedRentals = data?.rentals ?? [];
  const owner = vehicle?.customerId ? data?.customers.find((customer) => customer.id === vehicle.customerId) : undefined;

  const [vehicleDialogOpen, setVehicleDialogOpen] = useState(false);
  const repairDialog = useDialogTarget<RepairOrderRecord>();
  const appointmentDialog = useDialogTarget<ServiceAppointmentRecord>();
  const listingDialog = useDialogTarget<VehicleSalesListingRecord>();
  const [markSoldListing, setMarkSoldListing] = useState<VehicleSalesListingRecord | null>(null);
  const rentalDialog = useDialogTarget<RentalAgreementRecord>();
  const [closingRental, setClosingRental] = useState<RentalAgreementRecord | null>(null);

  const headline = vehicle ? vehicleHeadline(vehicle) || vehicle.publicId : "";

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
        {t(RECORD_WORDING.vehicle.edit)}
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
    return (
      <ServicePageShell
        module="vehicles"
        breadcrumbs={breadcrumbs}
        reads={[pageRead]}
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
          <VocabularyBadge vocabulary={VEHICLE_OWNERSHIP} value={vehicle.ownership} />
        }
        description={
          <DetailFacts
            items={[
              { label: t("Code"), value: <Figure>{vehicle.publicId}</Figure> },
              ...(vehicle.licensePlate
                ? [{ label: t(FIELD_LABELS.licensePlate), value: <Code>{vehicle.licensePlate}</Code> }]
                : []),
              ...(vehicle.vin ? [{ label: t("VIN"), value: <Code>{vehicle.vin}</Code> }] : []),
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
              hint={labelValue(t("Open"), formatNumber(openRepairOrders))}
              chart={<DotGrid filled={openRepairOrders} total={linkedRepairOrders.length} />}
              icon={WrenchIcon}
            />
            <MetricTile
              title={t("Appointments")}
              value={linkedAppointments.length}
              hint={t("Upcoming: {{count}}", { count: upcomingAppointments })}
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
              onEdit={repairDialog.openEdit}
            />
          </PageSection>

          <PageSection title={t("Appointments")}>
            <AppointmentsTable
              view="workshop"
              related
              emptyLabel={t("No appointments for this vehicle yet.")}
              appointments={linkedAppointments}
              vehicles={[vehicle]}
              onEdit={appointmentDialog.openEdit}
            />
          </PageSection>

          {sold ? (
            <PageSection title={t("Sales Listings")}>
              <VehicleSalesListingsTable
                related
                emptyLabel={t("This vehicle has not been listed for sale.")}
                listings={linkedListings}
                vehicles={[vehicle]}
                onEdit={listingDialog.openEdit}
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
                onEdit={rentalDialog.openEdit}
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
                    { label: t("Make"), value: vehicleMakeLabel(vehicle.make) || <NotRecorded /> },
                    { label: t("Model"), value: vehicle.model || <NotRecorded /> },
                    { label: t("Year"), value: vehicle.year ?? <NotRecorded /> },
                    {
                      label: t("Color"),
                      value: vehicle.color ? (
                        <span className="inline-flex items-center gap-2">
                          {vehicleColorHex(vehicle.color) ? <ColorDot color={vehicleColorHex(vehicle.color)} /> : null}
                          {vehicleColorLabel(vehicle.color)}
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
                    { label: t("Inspection due"), value: date(vehicle.inspectionDueDate) },
                    { label: t("Insurance Expiry"), value: date(vehicle.insuranceExpiryDate) },
                  ]}
                />
              </CardContent>
            </Card>
          </section>

          <NotesPageSection notes={vehicle.notes} />
        </div>
      </ServicePageShell>

      <VehicleDialog
        open={vehicleDialogOpen}
        onClose={() => setVehicleDialogOpen(false)}
        vehicle={vehicle}
      />
      {data ? (
        <>
          <RepairOrderDialog
            open={repairDialog.open}
            onClose={repairDialog.close}
            repairOrder={repairDialog.record}
          />
          <AppointmentDialog
            open={appointmentDialog.open}
            onClose={appointmentDialog.close}
            appointment={appointmentDialog.record}
          />
          <VehicleSalesListingDialog
            open={listingDialog.open}
            onClose={listingDialog.close}
            listing={listingDialog.record}
          />
          <MarkSoldDialog
            open={Boolean(markSoldListing)}
            onClose={() => setMarkSoldListing(null)}
            listing={markSoldListing}
          />
          <RentalAgreementDialog
            open={rentalDialog.open}
            onClose={rentalDialog.close}
            rental={rentalDialog.record}
          />
          <CloseRentalDialog open={Boolean(closingRental)} onClose={() => setClosingRental(null)} rental={closingRental} />
        </>
      ) : null}
    </>
  );
};

export default VehicleDetailPage;
