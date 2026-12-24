import { useState } from "react";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { recordPath } from "@/lib/modules";
import { Link, useParams } from "react-router-dom";
import { CalendarIcon, CarIcon, GaugeIcon, ShieldCheckIcon, WrenchIcon } from "@/components/ui/phosphor-icons";

import { FilesSection } from "@/components/files/RecordFiles";
import { RecordDetailShell } from "@/components/RecordDetailShell";
import { VocabularyBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DotGrid } from "@/components/ui/metric-charts";
import { MetricTile } from "@/components/ui/metric-tile";
import { DetailFacts, FactList } from "@/components/ui/page-header";
import { PageSection, NotesPageSection } from "@/components/ui/section-header";
import { TONE_TEXT } from "@/components/ui/tone";
import { useBusiness } from "@/context/BusinessContext";
import { formatDate, formatNumber, formatTimeAgo, RECORD_DATE } from "@/lib/formats";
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
  isVehicleDateOverdue,
  VEHICLE_FUEL,
  VEHICLE_OWNERSHIP,
  VEHICLE_TRANSMISSION,
} from "./vehicle-ui";
import { vehicleHeadline } from "@/shared/vehicle-label";
import { api } from "@/lib/rpc-api";
import { NotRecorded, RECORD_LINK_CLASS } from "@/components/ui/record";
import { Figure, Code } from "@/components/ui/figure";
import { customerDisplayName } from "@/shared/customer-name";
import { OPEN_REPAIR_ORDER_STATUSES, UPCOMING_APPOINTMENT_STATUSES } from "@/shared/vocabularies";
import { FIELD_LABELS } from "@/shared/field-labels";

const VehicleDetailPage = () => {
  const { timeZone } = useBusiness();
  const { id: vehicleId } = useParams();
  const parsedVehicleId = vehicleId?.trim() ?? "";
  const hasValidVehicleId = parsedVehicleId.length > 0;

  const pageRead = useRpcQuery(api.pageData.getVehicleDetailPageData, { id: parsedVehicleId }, { enabled: hasValidVehicleId });
  const data = pageRead.data;

  const vehicle = data?.vehicle ?? undefined;
  const linkedRepairOrders = data?.repairOrders ?? [];
  const openRepairOrders = linkedRepairOrders.filter((order) => OPEN_REPAIR_ORDER_STATUSES.includes(order.status)).length;
  const linkedAppointments = data?.appointments ?? [];
  const upcomingAppointments = linkedAppointments.filter(
    (appointment) =>
      UPCOMING_APPOINTMENT_STATUSES.includes(appointment.status) &&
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

  const headline = vehicle ? vehicleHeadline(vehicle) || vehicle.publicId : undefined;
  const date = (value?: string | null) => (value ? formatDate(value, RECORD_DATE) : <NotRecorded />);
  const sold = vehicle?.ownership === "dealer_stock";
  const rented = vehicle?.ownership === "rental_fleet";

  return (
    <>
      <RecordDetailShell
        module="vehicles"
        kind="vehicle"
        hasId={hasValidVehicleId}
        found={Boolean(vehicle)}
        resolved={data !== undefined}
        recordTitle={headline}
        onEdit={() => setVehicleDialogOpen(true)}
        reads={[pageRead]}
        media={headline ? { name: headline, icon: CarIcon } : undefined}
        badge={vehicle ? <VocabularyBadge vocabulary={VEHICLE_OWNERSHIP} value={vehicle.ownership} /> : undefined}
        description={
          vehicle ? (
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
          ) : undefined
        }
        metrics={
          vehicle ? (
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
                title={t("Next service due")}
                value={formatDate(vehicle.nextServiceDueDate, RECORD_DATE)}
                hint={
                  vehicle.nextServiceDueDate ? (
                    // Overdue is the one state here that needs a colour.
                    <span className={isVehicleDateOverdue(vehicle.nextServiceDueDate, timeZone) ? TONE_TEXT.danger : undefined}>
                      {formatTimeAgo(vehicle.nextServiceDueDate)}
                    </span>
                  ) : undefined
                }
                icon={ShieldCheckIcon}
              />
            </div>
          ) : undefined
        }
      >
        {vehicle ? (
          <>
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
            <PageSection title={t("Sales listings")}>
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
            <PageSection title={t("Rental agreements")}>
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
                      label: t("Fuel type"),
                      value: vehicle.fuelType ? VEHICLE_FUEL.label(vehicle.fuelType) : <NotRecorded />,
                    },
                    {
                      label: t("Transmission"),
                      value: vehicle.transmission
                        ? VEHICLE_TRANSMISSION.label(vehicle.transmission)
                        : <NotRecorded />,
                    },
                    { label: t("Engine size (cc)"), value: vehicle.engineSizeCc != null ? formatNumber(vehicle.engineSizeCc) : <NotRecorded /> },
                    { label: t("Engine power (kW)"), value: vehicle.enginePowerKw != null ? formatNumber(vehicle.enginePowerKw) : <NotRecorded /> },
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
                    { label: t("First registration"), value: date(vehicle.firstRegistrationDate) },
                    { label: t("Inspection due"), value: date(vehicle.inspectionDueDate) },
                    { label: t("Insurance expiry"), value: date(vehicle.insuranceExpiryDate) },
                  ]}
                />
              </CardContent>
            </Card>
          </section>

            <FilesSection recordId={vehicle.publicId} />

            <NotesPageSection notes={vehicle.notes} />
          </>
        ) : null}
      </RecordDetailShell>

      {vehicle ? (
        <VehicleDialog
          open={vehicleDialogOpen}
          onClose={() => setVehicleDialogOpen(false)}
          vehicle={vehicle}
        />
      ) : null}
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
