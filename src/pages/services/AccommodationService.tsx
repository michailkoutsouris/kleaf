import { useState, useEffect, useMemo } from "react";
import type { ColumnFiltersState } from "@tanstack/react-table";
import { formatNumber, useBusinessTimeZone } from "@/lib/formats";

import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { Plus, FileText, CheckCircle2 } from "@/components/ui/phosphor-icons";
import { type Booking, mapConvexBooking } from "@/lib/storage";
import BookingsTable from "@/components/bookings/BookingsTable";
import BookingDialog from "@/components/bookings/BookingDialog";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { DayBars, ProgressRing } from "@/components/ui/metric-charts";
import { MetricTile, seriesPeriods, shareOfTotal } from "@/components/ui/metric-tile";
import { dailySeries, monthlySeries } from "@/lib/metric-series";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";

type AccommodationPageData = {
  bookings?: Parameters<typeof mapConvexBooking>[0][];
  metrics?: { totalBookings: number; confirmedBookings: number };
};

const AccommodationService = () => {
  // A tile opens the list below it unfiltered (each request is a new array).
  const [filterRequest, setFilterRequest] = useState<ColumnFiltersState>();
  const [bookingDialogOpen, setBookingDialogOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | undefined>(
    undefined
  );

  // ── Server data (stale-while-revalidate) ────────────────────────────
  const { data, isPending: isLoading, isError, refetch } = useRpcQuery<AccommodationPageData>(
    api.pageData.getAccommodationPageData,
    {},
  );

  // The local service returns its own rows; the table and dialog work in the window's shape.
  const bookings = useMemo(() => (data?.bookings ?? []).map(mapConvexBooking), [data?.bookings]);
  const metrics = data?.metrics ?? { totalBookings: bookings.length, confirmedBookings: 0 };
  const businessTimeZone = useBusinessTimeZone(); // memo key: today is this zone's
  const bookingSeries = useMemo(
    () => ({
      byDay: dailySeries(bookings, (booking) => booking.booking_date),
      byMonth: monthlySeries(bookings, (booking) => booking.booking_date),
    }),
    [bookings, businessTimeZone],
  );

  // Set browser tab title
  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Accommodation");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  useEffect(() => {
    const handleAddBooking = () => {
      setEditingBooking(undefined);
      setBookingDialogOpen(true);
    };
    window.addEventListener("korvin:add-booking", handleAddBooking);
    return () => window.removeEventListener("korvin:add-booking", handleAddBooking);
  }, []);

  const handleAddBooking = () => {
    setEditingBooking(undefined);
    setBookingDialogOpen(true);
  };

  const handleEditBooking = (booking: Booking) => {
    setEditingBooking(booking);
    setBookingDialogOpen(true);
  };

  const handleCloseBookingDialog = () => {
    setBookingDialogOpen(false);
    setEditingBooking(undefined);
  };

  useSetPageActions(
    <Button onClick={handleAddBooking}>
      <AnimatedAddIcon />
      {t("Add Booking")}
    </Button>,
  );

  // The list recipe (DESIGN.md): title and action in the page head, tiles, then
  // the table with its own toolbar; each state has one home.
  return (
    <>
      <ServicePageShell
        title={t("Accommodation")}
        onRetry={() => void refetch()}
        showInitialSkeleton={isLoading}
        initialSkeleton={<ServicePageInitialSkeleton metricsCount={2} />}
        showFatalError={isError && data === undefined}
        fatalErrorTitle={t("Failed to load bookings. Please try again.")}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Total Bookings")}
              periods={{
                all: {
                  value: <span className="font-mono tabular-nums">{formatNumber(metrics.totalBookings)}</span>,
                  hint: t("By month"),
                  chart: <DayBars values={bookingSeries.byMonth.slice(-12)} />,
                },
                // Bookings made in the period, by booking date.
                ...seriesPeriods(bookingSeries.byDay, { format: (value) => formatNumber(value) }),
              }}
              icon={FileText}
              onSelect={() => setFilterRequest([])}
            />
            <MetricTile
              title={t("Confirmed")}
              value={<span className="font-mono tabular-nums">{formatNumber(metrics.confirmedBookings)}</span>}
              hint={shareOfTotal(metrics.confirmedBookings, metrics.totalBookings)}
              chart={<ProgressRing value={metrics.totalBookings ? metrics.confirmedBookings / metrics.totalBookings : 0} />}
              icon={CheckCircle2}
              onSelect={() => setFilterRequest([])}
            />
          </div>
        }
      >
        {isError && bookings.length > 0 ? <StaleDataNotice /> : null}
        {data !== undefined && bookings.length === 0 ? (
          <DataTableZeroState
            icon={<StaticModuleIcon module="accommodation" />}
            title={t("No bookings available")}
            description={t("Add your first booking to start tracking guest stays and revenue.")}
            action={
              <Button onClick={handleAddBooking}>
                <Plus />
                {t("Add Booking")}
              </Button>
            }
          />
        ) : (
          <BookingsTable bookings={bookings} onEdit={handleEditBooking} onUpdate={() => {}} filterRequest={filterRequest} />
        )}
      </ServicePageShell>

      <BookingDialog
        open={bookingDialogOpen}
        onClose={handleCloseBookingDialog}
        booking={editingBooking}
        onUpdate={() => {}}
      />
    </>
  );
};

export default AccommodationService;
