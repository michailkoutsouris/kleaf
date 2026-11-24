/**
 * Representative latitude/longitude coordinates for countries by ISO 3166-1 alpha-2 code.
 *
 * These are approximate country centroids or capital-city coordinates used to
 * place a single point on a world map.  They are intentionally compact — only
 * the most commonly-encountered countries in the LM Korvin dataset are listed
 * inline; for any unlisted country `null` is returned so the caller can
 * fall back gracefully.
 */

interface CountryCoordinate {
  lat: number;
  lng: number;
}

const COUNTRY_COORDINATES: Record<string, CountryCoordinate> = {
  // Europe
  AL: { lat: 41.3275, lng: 19.8187 },
  AT: { lat: 48.2082, lng: 16.3738 },
  BA: { lat: 43.8563, lng: 18.4131 },
  BE: { lat: 50.8503, lng: 4.3517 },
  BG: { lat: 42.6977, lng: 23.3219 },
  BY: { lat: 53.9006, lng: 27.559 },
  CH: { lat: 46.9481, lng: 7.4474 },
  CY: { lat: 35.1856, lng: 33.3823 },
  CZ: { lat: 50.0755, lng: 14.4378 },
  DE: { lat: 52.52, lng: 13.405 },
  DK: { lat: 55.6761, lng: 12.5683 },
  EE: { lat: 59.437, lng: 24.7536 },
  ES: { lat: 40.4168, lng: -3.7038 },
  FI: { lat: 60.1699, lng: 24.9384 },
  FR: { lat: 48.8566, lng: 2.3522 },
  GB: { lat: 51.5074, lng: -0.1278 },
  GR: { lat: 37.9838, lng: 23.7275 },
  HR: { lat: 45.815, lng: 15.9819 },
  HU: { lat: 47.4979, lng: 19.0402 },
  IE: { lat: 53.3498, lng: -6.2603 },
  IS: { lat: 64.1466, lng: -21.9426 },
  IT: { lat: 41.9028, lng: 12.4964 },
  LT: { lat: 54.6872, lng: 25.2797 },
  LU: { lat: 49.6117, lng: 6.1319 },
  LV: { lat: 56.9496, lng: 24.1052 },
  MD: { lat: 47.0105, lng: 28.8638 },
  ME: { lat: 42.4304, lng: 19.2594 },
  MK: { lat: 41.9973, lng: 21.428 },
  MT: { lat: 35.8989, lng: 14.5146 },
  NL: { lat: 52.3676, lng: 4.9041 },
  NO: { lat: 59.9139, lng: 10.7522 },
  PL: { lat: 52.2297, lng: 21.0122 },
  PT: { lat: 38.7223, lng: -9.1393 },
  RO: { lat: 44.4268, lng: 26.1025 },
  RS: { lat: 44.7866, lng: 20.4489 },
  SE: { lat: 59.3293, lng: 18.0686 },
  SI: { lat: 46.0569, lng: 14.5058 },
  SK: { lat: 48.1486, lng: 17.1077 },
  UA: { lat: 50.4501, lng: 30.5234 },
  XK: { lat: 42.6629, lng: 21.1655 },

  // Middle East & North Africa
  AE: { lat: 25.2048, lng: 55.2708 },
  BH: { lat: 26.2285, lng: 50.586 },
  DZ: { lat: 36.7538, lng: 3.0588 },
  EG: { lat: 30.0444, lng: 31.2357 },
  IL: { lat: 31.7683, lng: 35.2137 },
  IQ: { lat: 33.3152, lng: 44.3661 },
  IR: { lat: 35.6892, lng: 51.389 },
  JO: { lat: 31.9454, lng: 35.9284 },
  KW: { lat: 29.3759, lng: 47.9774 },
  LB: { lat: 33.8938, lng: 35.5018 },
  LY: { lat: 32.8872, lng: 13.1913 },
  MA: { lat: 33.9716, lng: -6.8498 },
  OM: { lat: 23.588, lng: 58.3829 },
  PS: { lat: 31.9522, lng: 35.2332 },
  QA: { lat: 25.2854, lng: 51.531 },
  SA: { lat: 24.7136, lng: 46.6753 },
  TN: { lat: 36.8065, lng: 10.1815 },
  TR: { lat: 39.9334, lng: 32.8597 },
  YE: { lat: 15.3694, lng: 44.191 },

  // Asia & Oceania
  AF: { lat: 34.5553, lng: 69.2075 },
  AM: { lat: 40.1872, lng: 44.5152 },
  AU: { lat: -33.8688, lng: 151.2093 },
  AZ: { lat: 40.4093, lng: 49.8671 },
  BD: { lat: 23.8103, lng: 90.4125 },
  CN: { lat: 39.9042, lng: 116.4074 },
  GE: { lat: 41.7151, lng: 44.8271 },
  HK: { lat: 22.3193, lng: 114.1694 },
  ID: { lat: -6.2088, lng: 106.8456 },
  IN: { lat: 28.6139, lng: 77.209 },
  JP: { lat: 35.6762, lng: 139.6503 },
  KG: { lat: 42.8746, lng: 74.5698 },
  KH: { lat: 11.5564, lng: 104.9282 },
  KR: { lat: 37.5665, lng: 126.978 },
  KZ: { lat: 51.1694, lng: 71.4491 },
  LA: { lat: 17.9757, lng: 102.6331 },
  LK: { lat: 6.9271, lng: 79.8612 },
  MM: { lat: 19.7633, lng: 96.0785 },
  MN: { lat: 47.8864, lng: 106.9057 },
  MY: { lat: 3.139, lng: 101.6869 },
  NP: { lat: 27.7172, lng: 85.324 },
  NZ: { lat: -36.8485, lng: 174.7633 },
  PH: { lat: 14.5995, lng: 120.9842 },
  PK: { lat: 33.6844, lng: 73.0479 },
  RU: { lat: 55.7558, lng: 37.6173 },
  SG: { lat: 1.3521, lng: 103.8198 },
  TH: { lat: 13.7563, lng: 100.5018 },
  TJ: { lat: 38.5598, lng: 68.774 },
  TM: { lat: 37.9601, lng: 58.3261 },
  TW: { lat: 25.033, lng: 121.5654 },
  UZ: { lat: 41.2995, lng: 69.2401 },
  VN: { lat: 21.0278, lng: 105.8342 },

  // Africa
  AO: { lat: -8.8368, lng: 13.2343 },
  CI: { lat: 5.3599, lng: -4.0083 },
  CM: { lat: 3.848, lng: 11.5021 },
  CD: { lat: -4.4419, lng: 15.2663 },
  ET: { lat: 9.0249, lng: 38.7468 },
  GH: { lat: 5.6037, lng: -0.187 },
  KE: { lat: -1.2921, lng: 36.8219 },
  MZ: { lat: -25.9692, lng: 32.5732 },
  NG: { lat: 9.0579, lng: 7.4951 },
  SN: { lat: 14.7167, lng: -17.4677 },
  TZ: { lat: -6.7924, lng: 39.2083 },
  UG: { lat: 0.3476, lng: 32.5825 },
  ZA: { lat: -33.9249, lng: 18.4241 },
  ZW: { lat: -17.8252, lng: 31.0335 },

  // Americas
  AR: { lat: -34.6037, lng: -58.3816 },
  BO: { lat: -16.4897, lng: -68.1193 },
  BR: { lat: -15.7975, lng: -47.8919 },
  CA: { lat: 45.4215, lng: -75.6972 },
  CL: { lat: -33.4489, lng: -70.6693 },
  CO: { lat: 4.711, lng: -74.0721 },
  CR: { lat: 9.9281, lng: -84.0907 },
  CU: { lat: 23.1136, lng: -82.3666 },
  DO: { lat: 18.4861, lng: -69.9312 },
  EC: { lat: -0.1807, lng: -78.4678 },
  GT: { lat: 14.6349, lng: -90.5069 },
  HN: { lat: 14.0723, lng: -87.1921 },
  JM: { lat: 18.1096, lng: -77.2975 },
  MX: { lat: 19.4326, lng: -99.1332 },
  NI: { lat: 12.1364, lng: -86.2514 },
  PA: { lat: 8.9824, lng: -79.5199 },
  PE: { lat: -12.0464, lng: -77.0428 },
  PR: { lat: 18.4655, lng: -66.1057 },
  PY: { lat: -25.2637, lng: -57.5759 },
  SV: { lat: 13.6929, lng: -89.2182 },
  US: { lat: 38.9072, lng: -77.0369 },
  UY: { lat: -34.9011, lng: -56.1645 },
  VE: { lat: 10.4806, lng: -66.9036 },
};

/**
 * Returns representative coordinates for a country given its ISO 3166-1
 * alpha-2 code.  Returns `null` for unknown codes.
 */
export function getCountryCoordinates(alpha2: string): CountryCoordinate | null {
  return COUNTRY_COORDINATES[alpha2.toUpperCase()] ?? null;
}
