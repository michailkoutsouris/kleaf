// The business file's settings row, read one way: `readSettings` is the only
// door to it for the rest of the service (the settings handlers write it).
// The row also holds the country preset's tax setup, so a document's tax line
// (`taxLine`, `requireTaxGroup`) is worked out here too.
import { readDocumentSeries } from "../../../src/shared/business-documents";
import { computerTimeZone } from "../../../src/shared/business-dates";
import { normalizeCountryToAlpha3 } from "../../../src/shared/country";
import { businessDocumentLanguage, businessFormatLocale, COUNTRY_PRESETS, COUNTRY_SETTINGS, type CountrySettings } from "../../../src/shared/country-presets";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { DEFAULT_BASE_REGISTER_AMOUNT } from "../../../src/shared/register-closure";
import { readScheduleSettings } from "../../../src/shared/schedule";
import { computeLineTaxes, findTaxGroup, lineTaxGroupId, type TaxSettings } from "../../../src/shared/tax-engine";
import { HttpError, RpcError } from "../lib/rpc-error";
import type { LocalDb as Db } from "./database";
import { settings, type Settings, createStamp } from "./schema";

type Row = { data?: unknown };

/** The settings row: `createSettings` writes it with the business file, so every business file has one. */
export async function findSettingsRow(db: Db): Promise<Settings> {
  const [row] = await db.select().from(settings).limit(1);
  if (!row) throw new Error("The business file has no settings row");
  return row;
}

/** The same row where nothing may wait: a stock movement, a History undo. */
export const settingsRow = (db: Db): Settings => db.select().from(settings).get()!;

/** The business time zone: written with the business file, and checked on every change. */
export const readTimeZone = (row: Settings): string => (row.data as { timeZone: string }).timeZone;
/** The date and number format chosen for documents; null follows the business country (businessFormatLocale). */
export const readDocumentFormat = (row: Settings): string | null => (row.data as { documentFormat?: string } | null)?.documentFormat ?? null;

export const readCountrySettings = (row: Row): CountrySettings => {
  const data = (row.data ?? {}) as Record<string, unknown>;
  return Object.fromEntries(COUNTRY_SETTINGS.map((key) => [key, data[key]])) as CountrySettings;
};

type ProcurementSettings = {
  poApprovalThreshold: number | null;
  /** Whether the costs typed on items and vehicles include tax; null until the business has said. */
  costsIncludeTax: boolean | null;
};
export const readProcurementSettings = (row: Row): ProcurementSettings => {
  const saved = dataOf(row).procurement as Partial<Record<keyof ProcurementSettings, unknown>> | undefined;
  const threshold = Number(saved?.poApprovalThreshold);
  return {
    poApprovalThreshold: saved?.poApprovalThreshold != null && Number.isFinite(threshold) && threshold >= 0 ? threshold : null,
    costsIncludeTax: typeof saved?.costsIncludeTax === "boolean" ? saved.costsIncludeTax : null,
  };
};

// Payment identifiers (IRIS/SEPA QR on documents) live in settings.data.payment.
export type PaymentSettings = { iban: string | null; beneficiary: string | null; bic: string | null };

export const readPaymentSettings = (row: Row): PaymentSettings => {
  const payment = (row.data as { payment?: Partial<PaymentSettings> } | null)?.payment ?? {};
  return { iban: payment.iban ?? null, beneficiary: payment.beneficiary ?? null, bic: payment.bic ?? null };
};

export const readSeries = (row: Row) =>
  readDocumentSeries((row.data as { documentSeries?: unknown } | null)?.documentSeries);

/**
 * Settings sections: each is a key of `data` ("general" holds the base
 * register amount and the currency). Sections are independent, so the row
 * keeps the version each one was last written at under
 * `data.sectionVersions`; a section never written counts as 0.
 */
export type SettingsSection =
  | "general"
  | "payment"
  | "procurement"
  | "timeZone"
  | "documentFormat"
  | "schedule"
  | "documentSeries"
  | (typeof COUNTRY_SETTINGS)[number];
const SECTION_VERSIONS = "sectionVersions";

/** The general section: the cash a register closure starts from, and the business currency (chosen at setup). */
type GeneralSettings = { baseRegisterAmount: number; currency: string };
export const readGeneralSettings = (row: Row): GeneralSettings => {
  const general = (dataOf(row).general ?? {}) as Partial<GeneralSettings>;
  return { baseRegisterAmount: general.baseRegisterAmount ?? DEFAULT_BASE_REGISTER_AMOUNT, currency: normalizeCurrencyCode(general.currency) as string };
};

type SettingsData = Record<string, unknown>;
const dataOf = (row: Row): SettingsData =>
  ((typeof row.data === "string" ? JSON.parse(row.data) : row.data) as SettingsData | null) ?? {};

/** The row version `section` was last written at. */
export const sectionVersion = (row: Row, section: string): number =>
  Number((dataOf(row)[SECTION_VERSIONS] as Record<string, unknown> | undefined)?.[section] ?? 0);

/** `data` with `sections` marked as written at `version`. */
export const stampSections = (data: unknown, sections: readonly string[], version: number): SettingsData => {
  const current = dataOf({ data });
  const stamps = (current[SECTION_VERSIONS] as Record<string, number> | undefined) ?? {};
  return { ...current, [SECTION_VERSIONS]: { ...stamps, ...Object.fromEntries(sections.map((section) => [section, version])) } };
};

/** The sections a History entry changed, between its two snapshots of the row. */
export function changedSections(before: Row, after: Row | null): string[] {
  const [b, a] = [dataOf(before), dataOf(after ?? {})];
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((key) => key !== SECTION_VERSIONS);
  return keys.filter((key) => JSON.stringify(b[key]) !== JSON.stringify(a[key]));
}

/**
 * What undoing a settings change writes over `current` (a raw row): only the
 * sections the change touched go back to `before`, stamped at `version`, so
 * later changes to other sections stay.
 */
export function restoredSections(current: Row, before: Row, sections: readonly string[], version: number) {
  const [now, old] = [dataOf(current), dataOf(before)];
  const data: SettingsData = { ...now };
  for (const key of sections) {
    if (Object.hasOwn(old, key)) data[key] = old[key];
    else delete data[key];
  }
  return { data: stampSections(data, sections, version) };
}

/** The settings as `settings.getSettings` returns them: the defaults for anything not saved. */
export function settingsView(row: Settings) {
  return {
    ...readGeneralSettings(row),
    payment: readPaymentSettings(row),
    procurement: readProcurementSettings(row),
    schedule: readScheduleSettings(row),
    timeZone: readTimeZone(row),
    documentFormat: readDocumentFormat(row),
    documentSeries: readSeries(row),
    ...readCountrySettings(row),
    version: row.version,
  };
}

/**
 * The business file's settings, typed: what getSettings shows plus what the
 * service works from, namely the business country as ISO alpha-3 (null for
 * Other), the tax setup and whether base prices include tax.
 */
export async function readSettings(db: Db) {
  const view = settingsView(await findSettingsRow(db));
  return {
    ...view,
    countryCode: normalizeCountryToAlpha3(view.country) ?? null,
    tax: { taxCodes: view.taxCodes, taxGroups: view.taxGroups, defaultTaxGroup: view.defaultTaxGroup } as TaxSettings,
    /** Whether what the business pays includes tax as it is typed: item costs, suppliers' prices and order lines, which pre-fill each other. As catalog prices until it has said. */
    costsIncludeTax: view.procurement.costsIncludeTax ?? view.pricesIncludeTax,
    /** The language documents take when none is asked for (the window's dialogs start from the same). */
    documentLanguage: businessDocumentLanguage(view.country),
    /** The format documents print dates and numbers in, whatever their language. */
    documentLocale: businessFormatLocale(view.country, view.documentFormat),
  };
}

/**
 * One business document line through the tax engine: its group is the first
 * of `groups` that names one (the line's, the customer's, the item's), else
 * the business default, and a group the business file lacks is a 400. Returns
 * what the line stores: the group it used, its net, tax, gross and taxes.
 */
export function taxLine(
  settings: TaxSettings,
  {
    amount,
    pricesIncludeTax,
    currency,
    groups = [],
  }: {
    amount: number;
    pricesIncludeTax: boolean;
    currency?: string | null;
    groups?: Array<string | null | undefined>;
  },
) {
  const groupId = lineTaxGroupId(settings, ...groups);
  if (groupId && !findTaxGroup(settings, groupId)) throw new HttpError(400, "The tax group does not exist: {{group}}", { group: groupId });
  const { taxGroupId, net, tax, gross, taxes } = computeLineTaxes(settings, { amount, pricesIncludeTax, taxGroupId: groupId, currency });
  return { taxGroupId, netAmount: net, taxAmount: tax, gross, taxes };
}
export type TaxedLine = ReturnType<typeof taxLine>;

/** More places than any currency's: a unit's cost is rounded only once it is added up. */
export const UNIT_COST_DECIMALS = 6;

/**
 * The tax there is in a cost as it was typed if typed costs include tax (`costsIncludeTax`), at the rates `settings`
 * have. It is kept with the cost, so that a rate or a group changed later leaves what was already sold alone.
 */
export const taxInCost = (settings: TaxSettings, cost: number | null | undefined, taxGroupId: string | null | undefined): number | null =>
  cost ? computeLineTaxes(settings, { amount: cost, pricesIncludeTax: true, taxGroupId: lineTaxGroupId(settings, taxGroupId), currency: UNIT_COST_DECIMALS }).tax : null;

/** A record's tax group as saved: null for none (blank), else a group the business file has (400 otherwise). */
export async function requireTaxGroup(db: Db, id: unknown): Promise<string | null> {
  if (id == null || String(id).trim() === "") return null;
  const group = findTaxGroup((await readSettings(db)).tax, String(id));
  if (!group) throw new HttpError(400, "The tax group does not exist: {{group}}", { group: String(id) });
  return group.id;
}

/** Setup's answer: a country preset's key, and the business currency when that preset has none (Other). */
export type CountrySetup = { country: string; currency?: string | null };

/**
 * What a new business file's settings start from: a copy of its country
 * preset, with the picked currency where the preset has none. Refuses an
 * unknown country or a missing currency, so a caller checks before writing.
 */
export function countrySettings({ country, currency }: CountrySetup) {
  const preset = Object.hasOwn(COUNTRY_PRESETS, country) ? COUNTRY_PRESETS[country] : null;
  if (!preset) {
    throw new RpcError({ status: 400, code: "UNKNOWN_BUSINESS_COUNTRY", message: "Choose a business country." });
  }
  const businessCurrency = normalizeCurrencyCode(preset.currency ?? currency);
  if (!businessCurrency) {
    throw new RpcError({ status: 400, code: "BUSINESS_CURRENCY_REQUIRED", message: "Choose a business currency." });
  }
  const { taxId } = preset;
  const { requiresCertifiedChannel, notice } = preset.documentValidity;
  return {
    currency: businessCurrency,
    data: {
      country,
      pricesIncludeTax: preset.pricesIncludeTax,
      taxCodes: preset.taxCodes,
      taxGroups: preset.taxGroups,
      defaultTaxGroup: preset.defaultTaxGroup,
      taxId: taxId && { label: taxId.label, prefix: taxId.prefix, format: taxId.format, checksum: taxId.checksum },
      documentValidity: { requiresCertifiedChannel, notice: notice && { ...notice, on: true } },
      documentTitles: preset.documentTitles,
      vehicleCheckInLog: { autoEntries: preset.modules.vehicleCheckInLog.autoEntries },
      // What the per-stay tourist or city tax is called locally (bookings).
      touristTax: preset.modules.touristTax,
      businessRegistry: preset.businessRegistry ?? null,
    },
  };
}

/**
 * A new business file's settings row: the defaults, with the computer's time
 * zone as the business time zone and setup's country preset settings.
 */
export async function createSettings(db: Db, seeded: ReturnType<typeof countrySettings>) {
  const now = Date.now();
  await db.insert(settings).values({
    data: { timeZone: computerTimeZone(), general: { baseRegisterAmount: DEFAULT_BASE_REGISTER_AMOUNT, currency: seeded.currency }, ...seeded.data },
    ...createStamp(now),
  });
}
