import {
  formatCountryDisplayName,
  normalizeCountryToAlpha3,
  resolveCountryInput,
  type CountryLanguage,
} from "./country";

const DEFAULT_ADDRESS_COUNTRY_ALPHA2 = "GR";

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

interface GooglePlaceDetailsPayload {
  adrFormatAddress?: string;
  formattedAddress?: string;
  location?: {
    latitude?: number;
    longitude?: number;
  };
  addressComponents?: GooglePlacesAddressComponent[];
}

const EMPTY_ADDRESS_VALUE: AddressAutocompleteValue = {
  address1: "",
  address2: "",
  formattedAddress: "",
  city: "",
  region: "",
  postalCode: "",
  country: "",
  streetName: "",
  streetNumber: "",
  lat: null,
  lng: null,
};

function cleanText(value: string | null | undefined) {
  return String(value ?? "").trim();
}

function getCountryLabel(
  value: Pick<AddressAutocompleteValue, "country" | "countryAlpha3">,
  language: CountryLanguage,
) {
  return (
    formatCountryDisplayName(value.countryAlpha3 || value.country, language) ||
    cleanText(value.country)
  );
}

function buildFormattedAddressFromParts(
  value: Pick<
    AddressAutocompleteValue,
    "address1" | "address2" | "city" | "region" | "postalCode" | "country" | "countryAlpha3"
  >,
  language: CountryLanguage,
) {
  const firstLine = [cleanText(value.address1), cleanText(value.address2)]
    .filter(Boolean)
    .join(", ");
  const locality = [cleanText(value.postalCode), cleanText(value.city)]
    .filter(Boolean)
    .join(" ");
  const countryLabel = getCountryLabel(value, language);

  return [firstLine, locality, cleanText(value.region), countryLabel]
    .filter(Boolean)
    .join(", ");
}

function normalizeCoordinate(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function composeStreetAddress(
  streetName: string | null | undefined,
  streetNumber: string | null | undefined,
) {
  return [cleanText(streetName), cleanText(streetNumber)].filter(Boolean).join(" ");
}

function splitStreetAddress(addressLine: string | null | undefined) {
  const normalized = cleanText(addressLine);

  if (!normalized) {
    return { street: "", streetNumber: "" };
  }

  const trailingNumberMatch = normalized.match(
    /^(?<street>.+?)\s+(?<number>\d+[A-Za-z\u0370-\u03ff/-]*)$/u,
  );
  if (
    trailingNumberMatch?.groups?.street &&
    trailingNumberMatch.groups.number
  ) {
    return {
      street: trailingNumberMatch.groups.street.trim(),
      streetNumber: trailingNumberMatch.groups.number.trim(),
    };
  }

  const leadingNumberMatch = normalized.match(
    /^(?<number>\d+[A-Za-z\u0370-\u03ff/-]*)\s+(?<street>.+)$/u,
  );
  if (leadingNumberMatch?.groups?.street && leadingNumberMatch.groups.number) {
    return {
      street: leadingNumberMatch.groups.street.trim(),
      streetNumber: leadingNumberMatch.groups.number.trim(),
    };
  }

  return {
    street: normalized,
    streetNumber: "",
  };
}

export function hasAddressSelection(
  value: Partial<AddressAutocompleteValue> | null | undefined,
) {
  return Boolean(
    cleanText(value?.address1) ||
      cleanText(value?.address2) ||
      cleanText(value?.city) ||
      cleanText(value?.region) ||
      cleanText(value?.postalCode),
  );
}

function resolveAddressCountryAlpha2(
  value: string | null | undefined,
) {
  const resolved = resolveCountryInput(value);
  return resolved.status === "resolved"
    ? resolved.alpha2
    : DEFAULT_ADDRESS_COUNTRY_ALPHA2;
}

export function normalizeAddressValue(
  value: Partial<AddressAutocompleteValue> | null | undefined,
  language: CountryLanguage = "en",
): AddressAutocompleteValue {
  const streetName = cleanText(value?.streetName);
  const streetNumber = cleanText(value?.streetNumber);
  const address1 =
    cleanText(value?.address1) || composeStreetAddress(streetName, streetNumber);
  const countryAlpha3 = normalizeCountryToAlpha3(
    value?.countryAlpha3 || value?.country,
  );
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

  if (!hasAddressSelection(normalized)) {
    return {
      ...normalized,
      formattedAddress: "",
    };
  }

  return {
    ...normalized,
    formattedAddress:
      normalized.formattedAddress ||
      buildFormattedAddressFromParts(normalized, language),
  };
}

export function formatAddressDisplay(
  value: Partial<AddressAutocompleteValue> | null | undefined,
  language: CountryLanguage = "en",
) {
  const normalized = normalizeAddressValue(value, language);
  return normalized.formattedAddress;
}

export function clearAddressValue(
  current: Partial<AddressAutocompleteValue> | null | undefined,
  options?: {
    preserveCountry?: boolean;
    language?: CountryLanguage;
  },
) {
  const preserveCountry = options?.preserveCountry === true;
  return normalizeAddressValue(
    {
      country: preserveCountry ? current?.country : "",
      countryAlpha3: preserveCountry ? current?.countryAlpha3 : "",
    },
    options?.language,
  );
}

function toSingleLineAddress(value: AddressAutocompleteValue) {
  return [value.address1, value.address2].filter(Boolean).join(", ");
}

export function buildCustomerAddressValue(
  fields: {
    address?: string | null;
    city?: string | null;
    postalCode?: string | null;
    country?: string | null;
  },
  language: CountryLanguage = "en",
) {
  return normalizeAddressValue(
    {
      address1: cleanText(fields.address),
      city: cleanText(fields.city),
      postalCode: cleanText(fields.postalCode),
      country: cleanText(fields.country),
      countryAlpha3: normalizeCountryToAlpha3(fields.country),
    },
    language,
  );
}

export function addressValueToCustomerFields(
  value: Partial<AddressAutocompleteValue> | null | undefined,
) {
  const normalized = normalizeAddressValue(value);

  return {
    address: toSingleLineAddress(normalized),
    city: normalized.city,
    postalCode: normalized.postalCode,
    country:
      normalized.countryAlpha3 ||
      normalizeCountryToAlpha3(normalized.country) ||
      "",
  };
}

export function buildSupplierAddressValue(
  fields: {
    address?: string | null;
    city?: string | null;
    postalCode?: string | null;
    country?: string | null;
  },
  language: CountryLanguage = "en",
) {
  return buildCustomerAddressValue(fields, language);
}

export function addressValueToSupplierFields(
  value: Partial<AddressAutocompleteValue> | null | undefined,
) {
  return addressValueToCustomerFields(value);
}

export function buildOrganizationAddressValue(
  fields: {
    street?: string | null;
    streetNumber?: string | null;
    city?: string | null;
    postalCode?: string | null;
    region?: string | null;
  },
  language: CountryLanguage = "en",
) {
  return normalizeAddressValue(
    {
      streetName: cleanText(fields.street),
      streetNumber: cleanText(fields.streetNumber),
      city: cleanText(fields.city),
      postalCode: cleanText(fields.postalCode),
      region: cleanText(fields.region),
    },
    language,
  );
}

export function addressValueToOrganizationFields(
  value: Partial<AddressAutocompleteValue> | null | undefined,
) {
  const normalized = normalizeAddressValue(value);
  const splitAddress = splitStreetAddress(normalized.address1);

  return {
    street: normalized.streetName || splitAddress.street,
    streetNumber: normalized.streetNumber || splitAddress.streetNumber,
    city: normalized.city,
    postalCode: normalized.postalCode,
    region: normalized.region,
  };
}

function findAddressComponent(
  components: GooglePlacesAddressComponent[] | undefined,
  types: string[],
) {
  return components?.find((component) =>
    types.some((type) => component.types?.includes(type)),
  );
}

function getAdrAddressPart(adrFormatAddress: string | undefined, className: string) {
  if (!adrFormatAddress) {
    return "";
  }

  const pattern = new RegExp(`<span class="${className}">([^<]+)</span>`);
  const match = adrFormatAddress.match(pattern);
  return match?.[1]?.trim() || "";
}

export function extractAddressValueFromGooglePlace(
  place: GooglePlaceDetailsPayload,
  language: CountryLanguage = "en",
) {
  const streetName =
    cleanText(findAddressComponent(place.addressComponents, ["route"])?.longText) ||
    cleanText(getAdrAddressPart(place.adrFormatAddress, "street-address"));
  const streetNumber = cleanText(
    findAddressComponent(place.addressComponents, ["street_number"])?.longText,
  );
  const address1 =
    getAdrAddressPart(place.adrFormatAddress, "street-address") ||
    composeStreetAddress(streetName, streetNumber);
  const address2 = cleanText(
    findAddressComponent(place.addressComponents, ["subpremise"])?.longText,
  );
  const city =
    cleanText(
      findAddressComponent(place.addressComponents, [
        "locality",
        "postal_town",
        "sublocality_level_1",
        "administrative_area_level_3",
        "administrative_area_level_2",
      ])?.longText,
    ) || cleanText(getAdrAddressPart(place.adrFormatAddress, "locality"));
  const region =
    cleanText(
      findAddressComponent(place.addressComponents, [
        "administrative_area_level_1",
        "administrative_area_level_2",
      ])?.longText,
    ) || cleanText(getAdrAddressPart(place.adrFormatAddress, "region"));
  const postalCode =
    cleanText(
      findAddressComponent(place.addressComponents, ["postal_code"])?.longText,
    ) || cleanText(getAdrAddressPart(place.adrFormatAddress, "postal-code"));
  const countryComponent = findAddressComponent(place.addressComponents, [
    "country",
  ]);
  const country = cleanText(countryComponent?.longText);
  const countryAlpha3 = normalizeCountryToAlpha3(
    countryComponent?.shortText || country,
  );

  return normalizeAddressValue(
    {
      address1,
      address2,
      formattedAddress: cleanText(place.formattedAddress),
      city,
      region,
      postalCode,
      country,
      countryAlpha3,
      streetName,
      streetNumber,
      lat: place.location?.latitude,
      lng: place.location?.longitude,
    },
    language,
  );
}
