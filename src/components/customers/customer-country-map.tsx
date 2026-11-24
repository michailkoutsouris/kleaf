import { Map, MapTileLayer, MapMarker } from "@/components/ui/map";
import { Spinner } from "@/components/ui/spinner";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { EmptyState } from "@/components/ui/state";
import { formatCountryDisplayName } from "@/shared/country";
import { resolveCountryInput } from "@/lib/geo/country";
import { useGeocode } from "@/hooks/use-geocode";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useMemo } from "react";

interface CustomerCountryFigureProps {
  address?: string | null;
  fullAddress?: string | null;
  city?: string | null;
  postalCode?: string | null;
  country?: string | null;
  className?: string;
}

export function CustomerCountryFigure({
  address,
  fullAddress,
  city,
  postalCode,
  country,
  className,
}: CustomerCountryFigureProps) {
  const countryResolution = useMemo(() => resolveCountryInput(country), [country]);
  const { coordinates, zoom, isLoading } = useGeocode({
    address,
    city,
    postalCode,
    country,
  });
  const countryLabel =
    formatCountryDisplayName(country, getLanguage() === "el" ? "el" : "en") ||
    t("Unknown market");

  // Strip country from fullAddress to avoid duplicating it with the heading
  const addressWithoutCountry = useMemo(() => {
    if (!fullAddress || !country) return fullAddress;
    const candidates = Array.from(new Set([country, countryLabel].filter(Boolean)));

    for (const candidate of candidates) {
      const trimmed = fullAddress.replace(
        new RegExp(`,?\\s*${candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i"),
        "",
      );
      if (trimmed) {
        return trimmed;
      }
    }

    return fullAddress;
  }, [country, countryLabel, fullAddress]);

  const hasMappableLocation = coordinates !== null;

  return (
    <div
      className={cn(
        "relative isolate flex flex-col overflow-hidden rounded-lg border border-border bg-card",
        className,
      )}
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,hsl(var(--border))_1px,transparent_1.2px)] [background-size:16px_16px] opacity-60" />

      <div className="flex-1 overflow-hidden rounded-md">
        {isLoading ? (
          <div className="flex h-full min-h-[12rem] items-center justify-center">
            <Spinner className="size-5" />
          </div>
        ) : hasMappableLocation ? (
          <div className="relative h-full">
            <Map
              center={coordinates}
              zoom={zoom}
              scrollWheelZoom={true}
              dragging={true}
              className="h-full min-h-[12rem]"
            >
              <MapTileLayer />
              <MapMarker position={coordinates} />
            </Map>

            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1000] border-t border-border/60 bg-background/80 p-3 backdrop-blur-[2px]">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-foreground">{countryLabel}</p>
                <p className="text-xs text-muted-foreground line-clamp-1">
                  {addressWithoutCountry || city || t("Location pending")}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <EmptyState
              density="compact"
              icon={<StaticModuleIcon module="customers" className="h-10 w-10" />}
              title={
                countryResolution.status === "missing"
                  ? t("Add a customer country to show the geographic view.")
                  : t("Country preview unavailable")
              }
              description={
                countryResolution.status === "missing"
                  ? t("Location pending")
                  : t("We couldn't match this country to a supported outline yet.")
              }
              className="border-0 bg-transparent py-12"
            />

            <div className="border-t border-border/60 bg-background/80 p-3 backdrop-blur-[2px]">
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-foreground">{countryLabel}</p>
                <p className="text-xs text-muted-foreground">
                  {addressWithoutCountry || city || t("Location pending")}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
