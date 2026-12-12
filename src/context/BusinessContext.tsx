import { createContext, useContext, useMemo } from "react";
import type { ReactNode } from "react";

import { currencyFormat } from "@/lib/formats";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { computerTimeZone } from "@/shared/business-dates";
import { normalizeCountryToAlpha3 } from "@/shared/country";
import { businessDocumentLanguage, businessFormatLocale } from "@/shared/country-presets";
import type { Language } from "@/shared/i18n-core";
import { normalizeCurrencyCode } from "@/shared/currency";

/** The settings read; every component that needs a setting reads it here. */
export const useSettings = () => useRpcQuery(api.settings.getSettings, {});

/**
 * What every date, phone and amount of the open business file depends on.
 * While the settings load (and outside the app, in a unit test) the business
 * has no country or currency yet and the computer's time zone stands in.
 */
export type Business = {
  /** The business country, a country preset's key; null while the settings load. */
  country: string | null;
  /** Its ISO alpha-2 code: undefined for a preset that is no country (Other). */
  countryAlpha2: string | undefined;
  /** Its ISO alpha-3 code: "" for a preset that is no country (Other). */
  countryAlpha3: string;
  /** The business time zone: it decides what today and a business date are. */
  timeZone: string;
  /** The business currency (ISO 4217); null while the settings load. */
  currencyCode: string | null;
  /** The format its documents print dates and numbers in (businessFormatLocale). */
  documentLocale: string;
  /** The language a new document starts in, and a document without one reads in. */
  documentLanguage: Language;
};

/** The business a set of settings describes; tests build one to wrap a component in. */
export function businessOf(settings?: {
  country?: string | null;
  timeZone?: string | null;
  currency?: string | null;
  documentFormat?: string | null;
}): Business {
  const country = settings?.country ?? null;
  const countryAlpha3 = normalizeCountryToAlpha3(country) ?? "";
  return {
    country,
    countryAlpha2: countryAlpha3 ? (country ?? undefined) : undefined,
    countryAlpha3,
    timeZone: settings?.timeZone || computerTimeZone(),
    currencyCode: normalizeCurrencyCode(settings?.currency) ?? null,
    documentLocale: businessFormatLocale(country, settings?.documentFormat),
    documentLanguage: businessDocumentLanguage(country),
  };
}

export const BusinessContext = createContext<Business>(businessOf());

/** Hands the business file's settings to the tree; App mounts it once, inside the gate. */
export function BusinessProvider({ children }: { children: ReactNode }) {
  const { data } = useSettings();
  const country = data?.country;
  const timeZone = data?.timeZone;
  const currency = data?.currency;
  const documentFormat = data?.documentFormat;
  const value = useMemo(
    () => businessOf({ country, timeZone, currency, documentFormat }),
    [country, timeZone, currency, documentFormat],
  );
  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>;
}

/** The open business file's country, time zone and currency. */
export const useBusiness = (): Business => useContext(BusinessContext);

/**
 * The business currency's formatter: amounts in the currency setup chose,
 * plain while the settings load. One per currency, so a table's column memo
 * can list it.
 */
export function useBusinessCurrency() {
  const { currencyCode } = useBusiness();
  return useMemo(() => currencyFormat(currencyCode), [currencyCode]);
}
