import { useState, useEffect, useMemo } from "react";
import { formatNumber } from "@/lib/formats";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { Plus, Loader2, AlertTriangle, FileText, CheckCircle2 } from "@/components/ui/phosphor-icons";
import { type Booking, mapConvexBooking } from "@/lib/storage";
import BookingsTable from "@/components/bookings/BookingsTable";
import BookingDialog from "@/components/bookings/BookingDialog";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { MetricTile } from "@/components/ui/metric-tile";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { SectionHeader } from "@/components/ui/section-header";
import {
  OPERATION_PAGE_ACCENTS,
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
    <>
      <Button onClick={handleAddBooking}>
        <AnimatedAddIcon />
        {t("Add Booking")}
      </Button>
    </>
  );

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.accommodation}
        kicker={t("View and manage your accommodation bookings")}
        title={t("Accommodation")}
        description={t("Manage accommodation bookings")}
        onRetry={() => void refetch()}
        showInitialSkeleton={isLoading}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={2}
            metricsGridClassName="korvin-metric-grid"
            contentHeightClassName="h-[300px]"
          />
        }
        showFatalError={isError && data === undefined}
        fatalErrorTitle={t("Failed to load bookings. Please try again.")}
        fatalErrorIcon={<AlertTriangle className="h-5 w-5" />}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Total Bookings")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(metrics.totalBookings)}
                </span>
              }
              icon={FileText}
            />
            <MetricTile
              title={t("Confirmed")}
              value={
                <span className="font-mono tabular-nums">
                  {formatNumber(metrics.confirmedBookings)}
                </span>
              }
              icon={CheckCircle2}
            />
          </div>
        }
      >
        <div className="space-y-4 section-change">
          <SectionHeader title={t("Reservation book")} />
          {isLoading ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  density="compact"
                  className="border-0 bg-transparent py-8"
                  icon={<Loader2 className="h-5 w-5 animate-spin" />}
                  title={t("Loading bookings")}
                  description={t("Booking records are being prepared.")}
                />
              </CardContent>
            </Card>
          ) : bookings.length === 0 ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={<StaticModuleIcon module="accommodation" className="h-10 w-10" />}
                  title={t("No bookings available")}
                  description={t("Add your first booking to start tracking guest stays and revenue.")}
                  action={
                    <Button onClick={handleAddBooking}>
                      <Plus className="h-4 w-4" />
                      {t("Add Booking")}
                    </Button>
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <BookingsTable bookings={bookings} onEdit={handleEditBooking} onUpdate={() => {}} />
          )}
        </div>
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
