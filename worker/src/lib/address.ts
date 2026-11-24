// Google Places address extraction — port of src/shared/address.ts (the subset
// the Worker needs), using worker/lib/geo for country resolution/display names.
import { formatCountryDisplayName, normalizeCountryToAlpha3, type CountryLanguage } from "./geo";

export interface AddressAutocompleteValue {
  address1: string;
  address2: string;
  formattedAddress: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  countryAlpha3?: string;
  streetName: string;
  streetNumber: string;
  lat: number | null;
  lng: number | null;
}

interface GooglePlacesAddressComponent {
  longText?: string;
  shortText?: string;
  types?: string[];
}
export interface GooglePlaceDetailsPayload {
  adrFormatAddress?: string;
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  addressComponents?: GooglePlacesAddressComponent[];
}

const cleanText = (value: string | null | undefined) => String(value ?? "").trim();
const normalizeCoordinate = (value: number | null | undefined) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const composeStreetAddress = (streetName: string | null | undefined, streetNumber: string | null | undefined) =>
  [cleanText(streetName), cleanText(streetNumber)].filter(Boolean).join(" ");

function getCountryLabel(value: Pick<AddressAutocompleteValue, "country" | "countryAlpha3">, language: CountryLanguage) {
  return formatCountryDisplayName(value.countryAlpha3 || value.country, language) || cleanText(value.country);
}

function buildFormattedAddressFromParts(
  value: Pick<AddressAutocompleteValue, "address1" | "address2" | "city" | "region" | "postalCode" | "country" | "countryAlpha3">,
  language: CountryLanguage,
) {
  const firstLine = [cleanText(value.address1), cleanText(value.address2)].filter(Boolean).join(", ");
  const locality = [cleanText(value.postalCode), cleanText(value.city)].filter(Boolean).join(" ");
  return [firstLine, locality, cleanText(value.region), getCountryLabel(value, language)].filter(Boolean).join(", ");
}

function hasAddressSelection(value: Partial<AddressAutocompleteValue> | null | undefined) {
  return Boolean(
    cleanText(value?.address1) || cleanText(value?.address2) || cleanText(value?.city) ||
    cleanText(value?.region) || cleanText(value?.postalCode),
  );
}

export function normalizeAddressValue(
  value: Partial<AddressAutocompleteValue> | null | undefined,
  language: CountryLanguage = "en",
): AddressAutocompleteValue {
  const streetName = cleanText(value?.streetName);
  const streetNumber = cleanText(value?.streetNumber);
  const address1 = cleanText(value?.address1) || composeStreetAddress(streetName, streetNumber);
  const countryAlpha3 = normalizeCountryToAlpha3(value?.countryAlpha3 || value?.country);
  const country =
    cleanText(value?.country) ||
    (countryAlpha3 ? formatCountryDisplayName(countryAlpha3, language) || "" : "");

  const normalized: AddressAutocompleteValue = {
    address1,
    address2: cleanText(value?.address2),
    formattedAddress: cleanText(value?.formattedAddress),
    city: cleanText(value?.city),
    region: cleanText(value?.region),
    postalCode: cleanText(value?.postalCode),
    country,
    ...(countryAlpha3 ? { countryAlpha3 } : {}),
    streetName,
    streetNumber,
    lat: normalizeCoordinate(value?.lat),
    lng: normalizeCoordinate(value?.lng),
  };

  if (!hasAddressSelection(normalized)) return { ...normalized, formattedAddress: "" };
  return {
    ...normalized,
    formattedAddress: normalized.formattedAddress || buildFormattedAddressFromParts(normalized, language),
  };
}

function findAddressComponent(components: GooglePlacesAddressComponent[] | undefined, types: string[]) {
  return components?.find((c) => types.some((t) => c.types?.includes(t)));
}
function getAdrAddressPart(adrFormatAddress: string | undefined, className: string) {
  if (!adrFormatAddress) return "";
  const match = adrFormatAddress.match(new RegExp(`<span class="${className}">([^<]+)</span>`));
  return match?.[1]?.trim() || "";
}

export function extractAddressValueFromGooglePlace(place: GooglePlaceDetailsPayload, language: CountryLanguage = "en") {
  const streetName =
    cleanText(findAddressComponent(place.addressComponents, ["route"])?.longText) ||
    cleanText(getAdrAddressPart(place.adrFormatAddress, "street-address"));
  const streetNumber = cleanText(findAddressComponent(place.addressComponents, ["street_number"])?.longText);
  const address1 =
    getAdrAddressPart(place.adrFormatAddress, "street-address") || composeStreetAddress(streetName, streetNumber);
  const address2 = cleanText(findAddressComponent(place.addressComponents, ["subpremise"])?.longText);
  const city =
    cleanText(findAddressComponent(place.addressComponents, [
      "locality", "postal_town", "sublocality_level_1", "administrative_area_level_3", "administrative_area_level_2",
    ])?.longText) || cleanText(getAdrAddressPart(place.adrFormatAddress, "locality"));
  const region =
    cleanText(findAddressComponent(place.addressComponents, [
      "administrative_area_level_1", "administrative_area_level_2",
    ])?.longText) || cleanText(getAdrAddressPart(place.adrFormatAddress, "region"));
  const postalCode =
    cleanText(findAddressComponent(place.addressComponents, ["postal_code"])?.longText) ||
    cleanText(getAdrAddressPart(place.adrFormatAddress, "postal-code"));
  const countryComponent = findAddressComponent(place.addressComponents, ["country"]);
  const country = cleanText(countryComponent?.longText);
  const countryAlpha3 = normalizeCountryToAlpha3(countryComponent?.shortText || country);

  return normalizeAddressValue(
    {
      address1, address2, formattedAddress: cleanText(place.formattedAddress), city, region, postalCode,
      country, countryAlpha3, streetName, streetNumber,
      lat: place.location?.latitude, lng: place.location?.longitude,
    },
    language,
  );
}
