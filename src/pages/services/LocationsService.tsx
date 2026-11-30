import type { ColumnFiltersState } from "@tanstack/react-table";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  Download,
  MapPin,
  Plus,
  Star,
  Warehouse,
} from "@/components/ui/phosphor-icons";

import LocationsTable from "@/components/locations/LocationsTable";
import {
  LocationDialog,
  LOCATION_TYPE_LABELS,
} from "@/components/locations/LocationDialog";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { DataTableZeroState } from "@/components/ui/data-table-state";
import { Meter } from "@/components/ui/metric-charts";
import { MetricTile, ofTotal } from "@/components/ui/metric-tile";
import { StaleDataNotice } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { businessToday, formatNumber } from "@/lib/formats";
import { downloadCsv } from "@/lib/csv-export";
import { t } from "@/lib/i18n";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import type { LocationRecord, LocationType } from "@/lib/locations-storage";

const LocationsService = () => {
  const [locationDialog, setLocationDialog] = useState<{
    open: boolean;
    location?: LocationRecord;
  }>({ open: false });

  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Locations");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  // ── Server data (stale-while-revalidate) ────────────────────────────
  const {
    data,
    isPending: isLoading,
    error,
    refetch,
  } = useRpcQuery<LocationRecord[]>(api.locations.listLocations, {});

  const locations = useMemo(() => data ?? [], [data]);
  const hasResolvedLocations = data !== undefined;

  const handleAddLocation = useCallback(() => {
    setLocationDialog({ open: true });
  }, []);

  const handleEditLocation = useCallback(
    (location: LocationRecord) => {
      setLocationDialog({ open: true, location });
    },
    [],
  );

  const handleCloseDialog = useCallback(() => {
    setLocationDialog({ open: false });
  }, []);

  const handleExportCsv = useCallback(() => {
    downloadCsv(
      `lm-korvin-locations-${businessToday()}.csv`,
      [
        t("Name"),
        t("Code"),
        t("Type"),
        t("Address"),
        t("City"),
        t("Postal code"),
        t("Phone"),
        t("Default"),
      ],
      locations.map((location) => [
        location.name,
        location.code ?? "",
        t(LOCATION_TYPE_LABELS[location.type as LocationType] ?? location.type),
        location.address ?? "",
        location.city ?? "",
        location.postalCode ?? "",
        location.phone ?? "",
        location.isDefault ? t("Default") : "",
      ]),
    );
  }, [locations]);

  useSetPageActions(
    <>
      <Button variant="outline" onClick={handleExportCsv} disabled={locations.length === 0}>
        <Download />
        {t("Export CSV")}
      </Button>
      <Button onClick={handleAddLocation}>
        <AnimatedAddIcon />
        {t("New location")}
      </Button>
    </>,
  );

  const metrics = useMemo(
    () => ({
      total: locations.length,
      warehouses: locations.filter((l) => l.type === "warehouse").length,
      stores: locations.filter((l) => l.type === "store").length,
      defaultName: locations.find((l) => l.isDefault)?.name ?? "—",
    }),
    [locations],
  );

  // A tile's click filters the table below (each request is a new array).
  const [filterRequest, setFilterRequest] = useState<ColumnFiltersState>();

  const count = (value: number) => (
    <span className="font-mono tabular-nums">{formatNumber(value)}</span>
  );

  // The list recipe (DESIGN.md): each state has one home. The shell draws
  // loading and a failed first load, the zero state invites the first
  // location, and the table owns "no match".
  return (
    <>
      <ServicePageShell
        title={t("Locations")}
        showInitialSkeleton={isLoading}
        showFatalError={Boolean(error) && !hasResolvedLocations}
        onRetry={() => void refetch()}
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Locations")}
              value={count(metrics.total)}
              icon={MapPin}
              onSelect={() => setFilterRequest([])}
            />
            <MetricTile
              title={t("Warehouses")}
              variant="progress"
              value={count(metrics.warehouses)}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.warehouses} total={metrics.total} />}
              icon={Warehouse}
              onSelect={() => setFilterRequest([{ id: "type", value: ["warehouse"] }])}
            />
            <MetricTile
              title={t("Stores")}
              variant="progress"
              value={count(metrics.stores)}
              unit={ofTotal(formatNumber(metrics.total))}
              chart={<Meter part={metrics.stores} total={metrics.total} />}
              icon={Building2}
              onSelect={() => setFilterRequest([{ id: "type", value: ["store"] }])}
            />
            <MetricTile variant="status" title={t("Default location")} value={metrics.defaultName} hint={t("New records start here")} icon={Star} />
          </div>
        }
      >
        {error && locations.length > 0 ? <StaleDataNotice /> : null}
        {hasResolvedLocations && locations.length === 0 ? (
          <DataTableZeroState
            icon={<StaticModuleIcon module="locations" />}
            title={t("No locations yet")}
            description={t(
              "Create your first location — new products, personnel and orders require one.",
            )}
            action={
              <Button onClick={handleAddLocation}>
                <Plus />
                {t("New location")}
              </Button>
            }
          />
        ) : (
          <LocationsTable locations={locations} onEdit={handleEditLocation} filterRequest={filterRequest} />
        )}
      </ServicePageShell>

      <LocationDialog
        open={locationDialog.open}
        onClose={handleCloseDialog}
        location={locationDialog.location}
      />
    </>
  );
};

export default LocationsService;
