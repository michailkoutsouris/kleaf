import { currencies } from "country-data-list";

export const DEFAULT_CURRENCY_CODE = "EUR";

type CurrencyLanguage = "en" | "el";

export type CurrencyData = {
  code: string;
  decimals: number;
  name: string;
  number: string;
  symbol: string;
};

const CURRENCY_LIST = Array.from(
  new Map(
    currencies.all
      .filter(
        (currency): currency is CurrencyData =>
          Boolean(currency?.code) && Boolean(currency?.name),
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

function getCurrencyData(
  value: string | null | undefined,
  fallback = DEFAULT_CURRENCY_CODE,
) {
  const normalizedCode =
    normalizeCurrencyCode(value) || normalizeCurrencyCode(fallback) || DEFAULT_CURRENCY_CODE;

  return (
    CURRENCY_BY_CODE.get(normalizedCode) ||
    CURRENCY_BY_CODE.get(DEFAULT_CURRENCY_CODE)
  );
}

function getCurrencySymbol(
  value: string | null | undefined,
  fallback = DEFAULT_CURRENCY_CODE,
) {
  return getCurrencyData(value, fallback)?.symbol || fallback;
}

export function getCurrencyInputSuffix(
  value: string | null | undefined,
  fallback = DEFAULT_CURRENCY_CODE,
) {
  const currency = getCurrencyData(value, fallback);

  if (!currency) {
    return fallback;
  }

  return currency.symbol?.trim() || currency.code;
}

export function getCurrencyDisplayLabel(
  value: string | null | undefined,
  fallback = DEFAULT_CURRENCY_CODE,
) {
  const currency = getCurrencyData(value, fallback);

  if (!currency) {
    return fallback;
  }

  return currency.symbol
    ? `${currency.code} (${currency.symbol}) ${currency.name}`
    : `${currency.code} ${currency.name}`;
}

export function getCurrencySearchAliases(
  value: string | null | undefined,
  fallback = DEFAULT_CURRENCY_CODE,
) {
  const currency = getCurrencyData(value, fallback);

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

export function getCurrencyLocale(language: CurrencyLanguage = "en") {
  return language === "el" ? "el-GR" : "en-US";
}

export function formatMoney(
  amount: number | string | null | undefined,
  currencyCode: string | null | undefined,
  options: {
    fallbackCurrency?: string;
    locale?: string;
    minimumFractionDigits?: number;
    maximumFractionDigits?: number;
  } = {},
) {
  const currency =
    getCurrencyData(
      currencyCode,
      options.fallbackCurrency || DEFAULT_CURRENCY_CODE,
    ) || getCurrencyData(DEFAULT_CURRENCY_CODE);

  const value = Number(amount ?? 0);
  const fallbackDigits = currency?.decimals ?? 2;

  return new Intl.NumberFormat(options.locale || "en-US", {
    style: "currency",
    currency: currency?.code || DEFAULT_CURRENCY_CODE,
    minimumFractionDigits: options.minimumFractionDigits ?? fallbackDigits,
    maximumFractionDigits: options.maximumFractionDigits ?? fallbackDigits,
  }).format(Number.isFinite(value) ? value : 0);
}
