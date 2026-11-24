import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  MapPin,
  Star,
  Upload,
  Warehouse,
  type LucideIcon,
} from "@/components/ui/phosphor-icons";

import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import LocationsTable from "@/components/locations/LocationsTable";
import {
  LocationDialog,
  LOCATION_TYPE_LABELS,
} from "@/components/locations/LocationDialog";
import {
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MetricTile } from "@/components/ui/metric-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import { downloadCsv } from "@/lib/csv-export";
import { t } from "@/lib/i18n";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import type { LocationRecord, LocationType } from "@/lib/locations-storage";

const LOCATIONS_ACCENT = "korvin-page-accent korvin-page-accent-locations";

interface LocationMetricProjection {
  key: "total" | "warehouses" | "stores" | "default";
  title: string;
  value: string;
  icon: LucideIcon;
}

const LocationsService = () => {
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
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
  const { data, isPending: locationsInitialLoading } = useRpcQuery<
    LocationRecord[]
  >(api.locations.listLocations, {}, { enabled: hasOrganization });

  const locations = useMemo(() => data ?? [], [data]);
  const isLoading = locationsInitialLoading;
  const hasResolvedLocations = data !== undefined;

  const handleAddLocation = useCallback(() => {
    if (!canEdit) return;
    setLocationDialog({ open: true });
  }, [canEdit]);

  const handleEditLocation = useCallback(
    (location: LocationRecord) => {
      if (!canEdit) return;
      setLocationDialog({ open: true, location });
    },
    [canEdit],
  );

  const handleCloseDialog = useCallback(() => {
    setLocationDialog({ open: false });
  }, []);

  const handleExportCsv = useCallback(() => {
    downloadCsv(
      `lm-korvin-locations-${new Date().toISOString().slice(0, 10)}.csv`,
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
    hasOrganization && canEdit ? (
      <>
        <Button onClick={handleAddLocation}>
          <AnimatedAddIcon />
          {t("New location")}
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="!h-10 !w-10 shrink-0 grow-0 rounded-md"
          aria-label={t("Export CSV")}
          title={t("Export CSV")}
          onClick={handleExportCsv}
          disabled={locations.length === 0}
        >
          <Upload className="h-4 w-4" />
        </Button>
      </>
    ) : null,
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

  const locationMetrics: LocationMetricProjection[] = [
    {
      key: "total",
      title: t("Locations"),
      value: isLoading ? "-" : metrics.total.toLocaleString(),
      icon: MapPin,
    },
    {
      key: "warehouses",
      title: t("Warehouses"),
      value: isLoading ? "-" : metrics.warehouses.toLocaleString(),
      icon: Warehouse,
    },
    {
      key: "stores",
      title: t("Stores"),
      value: isLoading ? "-" : metrics.stores.toLocaleString(),
      icon: Building2,
    },
    {
      key: "default",
      title: t("Default location"),
      value: isLoading ? "-" : metrics.defaultName,
      icon: Star,
    },
  ];

  const hasLocationRows = locations.length > 0;
  const showInitialSkeleton = locationsInitialLoading;

  return (
    <>
      <ServicePageShell
        backgroundClassName={LOCATIONS_ACCENT}
        kicker={t("Warehouse & site management")}
        title={t("Locations")}
        description={t(
          "Warehouses, stores and business sites. Every product, service, person and order belongs to one.",
        )}
        showInitialSkeleton={showInitialSkeleton}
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
              "Create your organization first to unlock location management.",
            )}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            {locationMetrics.map((metric) => (
              <MetricTile
                key={metric.key}
                title={metric.title}
                value={metric.value}
                icon={metric.icon}
              />
            ))}
          </div>
        }
      >
        <div className="space-y-4 section-change">
          {/* "Directory", not "Locations" — the page title already says that. */}
          <SectionHeader title={t("Directory")} />

          {!hasLocationRows && hasResolvedLocations && !isLoading ? (
            <Card>
              <CardContent className="py-10">
                <EmptyState
                  icon={
                    <StaticModuleIcon module="locations" className="h-10 w-10" />
                  }
                  title={t("No locations yet")}
                  description={t(
                    "Create your first location — new products, personnel and orders require one.",
                  )}
                />
              </CardContent>
            </Card>
          ) : (
            <LocationsTable
              locations={locations}
              onEdit={handleEditLocation}
              canManage={canEdit}
            />
          )}
        </div>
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
