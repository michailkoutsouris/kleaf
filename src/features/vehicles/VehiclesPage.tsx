import { useTileFilters } from "@/components/ui/data-table/tile-filters";
import { useMemo, useState } from "react";
import { VEHICLE_OWNERSHIP } from "./vehicle-ui";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { useModuleTab, type ModuleTabId } from "@/lib/modules";
import { CalendarIcon, CarIcon, TagIcon, WrenchIcon } from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/ServicePageShell";
import { AddRecordButton } from "@/components/ui/add-record-button";
import type { AddKind } from "@/lib/record-wording";
import { Breakdown, DayBars, Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { thisWeekBars } from "@/lib/metric-series";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { ZeroState } from "@/components/ui/state";
import { ModuleTabs, moduleTabPanel } from "@/components/ModuleTabs";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useBusiness } from "@/context/BusinessContext";
import { formatNumber, weekStartsOn } from "@/lib/formats";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { t } from "@/lib/i18n";
import type {
  JobHoursRecord,
  RentalAgreementRecord,
  RepairOrderRecord,
  VehicleRecord,
  VehicleSalesListingRecord,
} from "./vehicles-storage";
import type { ServiceAppointmentRecord } from "@/features/appointments/appointments-storage";
import VehicleDialog from "./VehicleDialog";
import VehiclesTable from "./VehiclesTable";
import { CheckInLogTab } from "./CheckInLogTab";
import { JobHoursDialog } from "./JobHoursDialog";
import { JobHoursTab } from "./JobHoursTab";
import RepairOrderDialog from "./RepairOrderDialog";
import RepairOrdersTable, { REPAIR_ORDER_FILTERS } from "./RepairOrdersTable";
import AppointmentDialog from "@/features/appointments/AppointmentDialog";
import AppointmentsTable from "@/features/appointments/AppointmentsTable";
import VehicleSalesListingDialog from "./VehicleSalesListingDialog";
import VehicleSalesListingsTable, { LISTING_FILTERS } from "./VehicleSalesListingsTable";
import MarkSoldDialog from "./MarkSoldDialog";
import RentalAgreementDialog from "./RentalAgreementDialog";
import RentalAgreementsTable from "./RentalAgreementsTable";
import CloseRentalDialog from "./CloseRentalDialog";
import { api } from "@/lib/rpc-api";

const TabsContent = moduleTabPanel("vehicles");

/** A visit added here is a workshop visit; one kept stable so the form fills once. */
const NEW_WORKSHOP_VISIT = { workshop: true };

const VehiclesPage = () => {

  // The address keeps the tab, so a reload or a link lands on it.
  const [activeTab, handleTabChange] = useModuleTab("vehicles");

  const pageRead = useRpcQuery(api.pageData.getVehiclesPageData, { weekStartsOn: weekStartsOn() });
  const { data: pageData } = pageRead;

  const data = pageData;
  const hasResolved = pageData !== undefined;
  const [checkInOpen, setCheckInOpen] = useState(false);
  const vehicles = data?.vehicles ?? [];
  const repairOrders = data?.repairOrders ?? [];
  const appointments = useMemo(() => data?.appointments ?? [], [data]);
  const listings = data?.listings ?? [];
  const rentals = data?.rentals ?? [];
  const customers = data?.customers ?? [];
  const metrics = data?.metrics;
  const { timeZone } = useBusiness();
  const week = useMemo(() => thisWeekBars(appointments, timeZone), [appointments, timeZone]);

  // A tile opens its tab with the filters it stands for.
  const tiles = useTileFilters(handleTabChange);

  const vehicleDialog = useDialogTarget<VehicleRecord>();

  const repairDialog = useDialogTarget<RepairOrderRecord>();

  const hoursDialog = useDialogTarget<JobHoursRecord>();

  const appointmentDialog = useDialogTarget<ServiceAppointmentRecord>();

  const listingDialog = useDialogTarget<VehicleSalesListingRecord>();
  const [markSoldListing, setMarkSoldListing] =
    useState<VehicleSalesListingRecord | null>(null);

  const rentalDialog = useDialogTarget<RentalAgreementRecord>();
  const [closingRental, setClosingRental] =
    useState<RentalAgreementRecord | null>(null);

  const ADD_ACTIONS: Record<ModuleTabId<"vehicles">, { kind: AddKind; onClick: () => void }> = {
    vehicles: { kind: "vehicle", onClick: vehicleDialog.openNew },
    "repair-orders": { kind: "repair_order", onClick: repairDialog.openNew },
    "job-hours": { kind: "job_hours", onClick: hoursDialog.openNew },
    appointments: { kind: "service_appointment", onClick: appointmentDialog.openNew },
    rentals: { kind: "rental_agreement", onClick: rentalDialog.openNew },
    listings: { kind: "vehicle_sales_listing", onClick: listingDialog.openNew },
    "check-in-log": { kind: "vehicle_check_in", onClick: () => setCheckInOpen(true) },
  };
  const addAction = ADD_ACTIONS[activeTab];

  useSetPageActions(<AddRecordButton kind={addAction.kind} onClick={addAction.onClick} />);

  // One home per state (DESIGN.md, "List page"): the shell draws the first
  // load and a failed one; an empty list invites its first record.
  const zeroState = (title: string, description: string, tab: ModuleTabId<"vehicles">) => (
    <ZeroState
      icon={<StaticModuleIcon module="vehicles" />}
      title={title}
      description={description}
      action={
        <AddRecordButton kind={ADD_ACTIONS[tab].kind} onClick={ADD_ACTIONS[tab].onClick} />
      }
    />
  );

  return (
    <>
      <ServicePageShell
        module="vehicles"
        reads={[pageRead]}
        metrics={
          <div className="kleaf-metric-grid">
            <MetricTile
              variant="breakdown"
              title={t("All vehicles")}
              value={formatNumber(metrics?.totalVehicles ?? 0)}
              chart={
                <Breakdown
                  vocabulary={VEHICLE_OWNERSHIP}
                  counts={{ rental_fleet: metrics?.rentalFleet, dealer_stock: metrics?.dealerStock, customer: metrics?.customerVehicles }}
                  format={formatNumber}
                  // Customers' vehicles in for service join only when there are some (the server counts each).
                  values={metrics?.customerVehicles ? ["rental_fleet", "dealer_stock", "customer"] : ["rental_fleet", "dealer_stock"]}
                />
              }
              icon={CarIcon}
              onSelect={() => tiles.show([], "vehicles")}
            />
            <MetricTile
              variant="progress"
              title={t("Active repair orders")}
              value={formatNumber(metrics?.openRepairOrders ?? 0)}
              unit={ofTotal(formatNumber(repairOrders.length))}
              chart={<Meter part={metrics?.openRepairOrders ?? 0} total={repairOrders.length} />}
              icon={WrenchIcon}
              onSelect={() => tiles.show(REPAIR_ORDER_FILTERS.open, "repair-orders")}
            />
            <MetricTile
              title={t("Upcoming this week")}
              value={formatNumber(metrics?.upcomingThisWeek ?? 0)}
              hint={t("This week")}
              chart={<DayBars values={week.values} current={week.current} />}
              icon={CalendarIcon}
              onSelect={() => tiles.show([], "appointments")}
            />
            <MetricTile
              variant="progress"
              title={t("Listings available")}
              value={formatNumber(metrics?.listingsAvailable ?? 0)}
              unit={ofTotal(formatNumber(listings.length))}
              chart={<Meter part={metrics?.listingsAvailable ?? 0} total={listings.length} tone="success" />}
              icon={TagIcon}
              onSelect={() => tiles.show(LISTING_FILTERS.available, "listings")}
            />
          </div>
        }
      >
        <ModuleTabs module="vehicles">

          <TabsContent value="vehicles">
            {hasResolved && vehicles.length === 0 ? (
              zeroState(t("No vehicles yet"), t("Add your first vehicle to start tracking service history."), "vehicles")
            ) : (
              <VehiclesTable vehicles={vehicles} customers={customers} onEdit={vehicleDialog.openEdit} filterRequest={tiles.requested("vehicles")} />
            )}
          </TabsContent>
          <TabsContent value="repair-orders">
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
                onEdit={repairDialog.openEdit}
                filterRequest={tiles.requested("repair-orders")}
              />
            )}
          </TabsContent>
          <TabsContent value="job-hours">
            <JobHoursTab vehicles={vehicles} onAdd={hoursDialog.openNew} onEdit={hoursDialog.openEdit} />
          </TabsContent>
          <TabsContent value="appointments">
            {hasResolved && appointments.length === 0 ? (
              zeroState(
                t("No appointments yet"),
                t("Add your first appointment to schedule a service slot."),
                "appointments",
              )
            ) : (
              <AppointmentsTable view="workshop" appointments={appointments} vehicles={vehicles} onEdit={appointmentDialog.openEdit} />
            )}
          </TabsContent>
          <TabsContent value="rentals">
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
                onEdit={rentalDialog.openEdit}
                onClose={(rental) => setClosingRental(rental)}
              />
            )}
          </TabsContent>
          <TabsContent value="listings">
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
                onEdit={listingDialog.openEdit}
                onMarkSold={(listing) => setMarkSoldListing(listing)}
                filterRequest={tiles.requested("listings")}
              />
            )}
          </TabsContent>
          <TabsContent value="check-in-log">
            <CheckInLogTab checkInOpen={checkInOpen} onCheckInOpenChange={setCheckInOpen} />
          </TabsContent>
        </ModuleTabs>
      </ServicePageShell>

      <>
        <VehicleDialog
          open={vehicleDialog.open}
          onClose={vehicleDialog.close}
          vehicle={vehicleDialog.record}
        />
        <RepairOrderDialog
          open={repairDialog.open}
          onClose={repairDialog.close}
          repairOrder={repairDialog.record}
        />
        <JobHoursDialog open={hoursDialog.open} onClose={hoursDialog.close} entry={hoursDialog.record} orders={repairOrders} vehicles={vehicles} />
        <AppointmentDialog
          open={appointmentDialog.open}
          onClose={appointmentDialog.close}
          appointment={appointmentDialog.record}
          initial={NEW_WORKSHOP_VISIT}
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
        <CloseRentalDialog
          open={Boolean(closingRental)}
          onClose={() => setClosingRental(null)}
          rental={closingRental}
        />
      </>
    </>
  );
};

export default VehiclesPage;
