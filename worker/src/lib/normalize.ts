// Light value normalizers used by the RPC handlers.
//
// NOTE (Phase 4 hardening): the Convex handlers used the full zod schemas in
// src/lib/validation.ts plus libphonenumber-js (src/shared/phone) and
// src/shared/currency. Porting those verbatim is deferred; these keep the same
// shape (trim, E.164-ish, ISO 4217 currency) so behavior is close and the
// transport/idempotency contract is exercised end-to-end.

export function toOptionalString(value: unknown): string | undefined {
  const next = typeof value === "string" ? value.trim() : "";
  return next ? next : undefined;
}

export function toOptionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

// Trim-only phone normalization for now (full libphonenumber port pending).
export function toOptionalPhone(value: unknown): string | undefined {
  return toOptionalString(value);
}

const ISO_CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

/**
 * An ISO 4217 code in capitals, or null. There is no default currency: a record
 * with none named takes the business currency from the settings.
 */
export function normalizeCurrencyCode(value: unknown): string | null {
  const next = typeof value === "string" ? value.trim().toUpperCase() : "";
  return ISO_CURRENCIES.has(next) ? next : null;
}

// Convex's `country` was normalized to ISO alpha-3 via src/shared/country.
// Trim + uppercase 3-letter passthrough for now (full normalizer pending).
export function requireCountry(value: unknown, label = "Country"): string {
  const next = typeof value === "string" ? value.trim() : "";
  if (!next) throw new Error(`${label} is required`);
  return next.length === 3 ? next.toUpperCase() : next;
}
