import { currencies } from "country-data-list";

import { formatNumber, hiddenAmount, isDiscreet } from "@/lib/formats";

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

export function normalizeCurrencyCode(value: string | null | undefined) {
  const normalized = String(value ?? "").trim().toUpperCase();

  if (!normalized) {
    return undefined;
  }

  return CURRENCY_BY_CODE.has(normalized) ? normalized : undefined;
}

// There is no default currency: with none (or an unknown code) there is no data.
function getCurrencyData(value: string | null | undefined) {
  const normalizedCode = normalizeCurrencyCode(value);
  return normalizedCode ? CURRENCY_BY_CODE.get(normalizedCode) : undefined;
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

/**
 * An amount in its currency, in the format locale. Every amount on screen takes
 * the business currency (useOrganizationCurrency) or its record's own; with
 * none, the amount shows without a currency, never in a made-up one.
 */
export function formatMoney(
  amount: number | string | null | undefined,
  currencyCode: string | null | undefined,
  options: {
    minimumFractionDigits?: number;
    maximumFractionDigits?: number;
    /** Only for a business document, which formats in the document's language. */
    locale?: string;
  } = {},
) {
  const currency = getCurrencyData(currencyCode);
  const value = Number(amount ?? 0);
  const fallbackDigits = currency?.decimals ?? 2;
  // With a currency, the number formatter hides the amount itself (lib/formats.ts).
  if (!currency && isDiscreet()) return hiddenAmount();

  return formatNumber(
    value,
    {
      ...(currency ? { style: "currency", currency: currency.code } : {}),
      minimumFractionDigits: options.minimumFractionDigits ?? fallbackDigits,
      maximumFractionDigits: options.maximumFractionDigits ?? fallbackDigits,
    },
    options.locale,
  );
}

/**
 * Amounts totalled once per currency and joined, "£120.00 · US$50.25": amounts
 * in different currencies are never added together. With no rows, a zero in
 * `emptyCurrency` (the business currency).
 */
export function formatTotalsByCurrency(
  rows: Array<{ amount: number | string | null | undefined; currency?: string | null }>,
  emptyCurrency: string | null,
) {
  const totals = new Map<string | null, number>();
  for (const { amount, currency } of rows) {
    const code = normalizeCurrencyCode(currency) ?? null;
    totals.set(code, (totals.get(code) ?? 0) + Number(amount ?? 0));
  }
  if (totals.size === 0) return formatMoney(0, emptyCurrency);
  return [...totals].map(([code, total]) => formatMoney(total, code)).join(" · ");
}
