import { currencies } from "country-data-list";
import { searchKey } from "./search";

/** The largest amount a money field takes (the window's inputs and validation). */
export const MONEY_MAX = 99_999_999.99;

/** The most minor-unit decimals any ISO 4217 currency uses (e.g. KWD, BHD = 3). */
export const MAX_CURRENCY_DECIMALS = 3;

type CurrencyData = {
  code: string;
  decimals: number;
  name: string;
  number: string;
  symbol: string;
};

// The ISO 4217 codes in use, as the platform (and so the local service) knows them.
const ISO_CODES = new Set(Intl.supportedValuesOf("currency"));

const CURRENCY_LIST = Array.from(
  new Map(
    currencies.all
      .filter(
        (currency): currency is CurrencyData =>
          Boolean(currency?.name) && ISO_CODES.has(currency?.code?.toUpperCase()),
      )
      .map((currency) => [currency.code.toUpperCase(), currency] as const),
  ).values(),
).sort((left, right) => left.code.localeCompare(right.code));

const CURRENCY_BY_CODE = new Map(
  CURRENCY_LIST.map((currency) => [currency.code.toUpperCase(), currency] as const),
);

/**
 * ISO 4217's decimals where the package has others. Not asked of the platform:
 * Electron's Intl writes HUF and COP in whole units, whose cents people keep.
 */
const ISO_DECIMALS: Readonly<Record<string, number>> = {
  BYN: 2, CVE: 2, IRR: 2, KPW: 2, LAK: 2, LBP: 2, MGA: 2, MKD: 2, MMK: 2, MRO: 2, SLL: 2, STD: 2, UGX: 0,
};

export function getAllCurrencies() {
  return CURRENCY_LIST;
}

/**
 * An ISO 4217 code in capitals, or null. There is no default currency: a record
 * with none named takes the business currency from the settings.
 */
export function normalizeCurrencyCode(value: unknown): string | null {
  const normalized = typeof value === "string" ? value.trim().toUpperCase() : "";
  return CURRENCY_BY_CODE.has(normalized) ? normalized : null;
}

// There is no default currency: with none (or an unknown code) there is no data.
export function getCurrencyData(value: string | null | undefined) {
  const normalizedCode = normalizeCurrencyCode(value);
  return normalizedCode ? CURRENCY_BY_CODE.get(normalizedCode) : undefined;
}

/** A currency's minor-unit decimals (0 for JPY, 3 for KWD/BHD); two when none or unknown. */
export const currencyDecimals = (value?: string | null): number => {
  const currency = getCurrencyData(value);
  return (currency && ISO_DECIMALS[currency.code]) ?? currency?.decimals ?? 2;
};

/** The symbol shown in a money input, or "" when there is no currency. */
export function getCurrencyInputSuffix(value: string | null | undefined) {
  const currency = getCurrencyData(value);

  if (!currency) {
    return "";
  }

  return currency.symbol?.trim() || currency.code;
}

export function getCurrencyDisplayLabel(value: string | null | undefined) {
  const currency = getCurrencyData(value);

  if (!currency) {
    return "";
  }

  return currency.symbol
    ? `${currency.code} (${currency.symbol}) ${currency.name}`
    : `${currency.code} ${currency.name}`;
}

export function getCurrencySearchAliases(value: string | null | undefined) {
  const currency = getCurrencyData(value);

  if (!currency) {
    return [];
  }

  return Array.from(
    new Set(
      [
        currency.code,
        currency.name,
        searchKey(currency.name),
        currency.symbol,
        currency.number,
        `${currency.code} ${currency.name}`,
        `${currency.code} ${currency.symbol}`,
        `${currency.name} ${currency.symbol}`,
      ].filter(Boolean),
    ),
  );
}
