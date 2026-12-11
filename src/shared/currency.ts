import { currencies } from "country-data-list";

/** The largest amount a money field takes (the window's inputs and validation). */
export const MONEY_MAX = 99_999_999.99;

export type CurrencyData = {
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

function normalizeCurrencyName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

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

/**
 * An amount as a business document prints it, in the document's language: the
 * currency's own decimals, two without a currency. The window's formatMoney
 * (src/lib/formats.ts) does the same on screen, in the format locale.
 */
export function formatDocumentMoney(amount: number, currencyCode: string | null | undefined, language: string) {
  const currency = getCurrencyData(currencyCode);
  const digits = currency?.decimals ?? 2;
  return new Intl.NumberFormat(language, {
    ...(currency ? { style: "currency", currency: currency.code } : {}),
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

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
        normalizeCurrencyName(currency.name),
        currency.symbol,
        currency.number,
        `${currency.code} ${currency.name}`,
        `${currency.code} ${currency.symbol}`,
        `${currency.name} ${currency.symbol}`,
      ].filter(Boolean),
    ),
  );
}
