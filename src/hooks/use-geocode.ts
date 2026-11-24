import { useEffect, useState } from "react";
import { getCountryCoordinates } from "@/lib/geo/country-coords";
import { resolveCountryInput } from "@/lib/geo/country";
import { APP_VERSION } from "@/lib/version";

type GeocodeTier = "address" | "postalCode" | "city" | "country" | "none";

interface GeocodeResult {
  coordinates: [number, number] | null; // [lat, lng]
  zoom: number;
  tier: GeocodeTier;
  isLoading: boolean;
}

interface GeocodeInput {
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
  country?: string | null;
}

const geocodeCache = new Map<string, [number, number]>();

async function nominatimSearch(query: string): Promise<[number, number] | null> {
  const cached = geocodeCache.get(query);
  if (cached) return cached;

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=1`;
    const response = await fetch(url, {
      headers: { "User-Agent": `LMKorvin/${APP_VERSION}` },
    });

    if (!response.ok) return null;

    const results = await response.json();
    if (results.length === 0) return null;

    const coords: [number, number] = [
      parseFloat(results[0].lat),
      parseFloat(results[0].lon),
    ];
    geocodeCache.set(query, coords);
    return coords;
  } catch {
    return null;
  }
}

const ZOOM_BY_TIER: Record<GeocodeTier, number> = {
  address: 16,
  postalCode: 13,
  city: 11,
  country: 5,
  none: 2,
};

export function useGeocode({ address, city, postalCode, country }: GeocodeInput): GeocodeResult {
  const [result, setResult] = useState<GeocodeResult>({
    coordinates: null,
    zoom: 2,
    tier: "none",
    isLoading: true,
  });

  useEffect(() => {
    let cancelled = false;

    async function resolve() {
      const countryResolution = resolveCountryInput(country);
      const countryName =
        countryResolution.status === "resolved" ? countryResolution.name : country;

      // Tier 1: Full address
      if (address && countryName) {
        const parts = [address, city, postalCode, countryName].filter(Boolean);
        const coords = await nominatimSearch(parts.join(", "));
        if (coords && !cancelled) {
          setResult({ coordinates: coords, zoom: ZOOM_BY_TIER.address, tier: "address", isLoading: false });
          return;
        }
      }

      // Tier 2: Postal code + country
      if (postalCode && countryName) {
        const coords = await nominatimSearch(`${postalCode}, ${countryName}`);
        if (coords && !cancelled) {
          setResult({ coordinates: coords, zoom: ZOOM_BY_TIER.postalCode, tier: "postalCode", isLoading: false });
          return;
        }
      }

      // Tier 3: City + country
      if (city && countryName) {
        const coords = await nominatimSearch(`${city}, ${countryName}`);
        if (coords && !cancelled) {
          setResult({ coordinates: coords, zoom: ZOOM_BY_TIER.city, tier: "city", isLoading: false });
          return;
        }
      }

      // Tier 4: Country (static lookup)
      if (countryResolution.status === "resolved") {
        const staticCoords = getCountryCoordinates(countryResolution.alpha2);
        if (staticCoords && !cancelled) {
          setResult({
            coordinates: [staticCoords.lat, staticCoords.lng],
            zoom: ZOOM_BY_TIER.country,
            tier: "country",
            isLoading: false,
          });
          return;
        }
      }

      if (!cancelled) {
        setResult({ coordinates: null, zoom: 2, tier: "none", isLoading: false });
      }
    }

    setResult((prev) => ({ ...prev, isLoading: true }));
    resolve();

    return () => {
      cancelled = true;
    };
  }, [address, city, postalCode, country]);

  return result;
}
