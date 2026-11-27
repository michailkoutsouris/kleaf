// The business file's settings: one settings row (general, payment and
// procurement settings, the business time zone, the internal schedule's
// rules and what the country preset seeded), created with the business
// file; a read falls back to the defaults for anything not saved.
import { and, eq } from "drizzle-orm";

import presetFile from "../../../data/country-presets.json";
import { readDocumentSeries } from "../../../src/shared/business-documents";
import { computeLineTaxes, findTaxGroup, lineTaxGroupId, type TaxSettings } from "../../../src/shared/tax-engine";
import { normalizeCountryToAlpha3 } from "../lib/geo";
import { normalizeCurrencyCode } from "../lib/normalize";
import { DEFAULT_OPENING_HOURS, TIME_RE, readScheduleSettings, type DayHours, type ScheduleSettings, type StaffClosureRule } from "../lib/schedule";
import { RpcError } from "../lib/rpc-error";
import { resolveConditionalWrite } from "../lib/mutation-races";
import { buildCreateSyncFields } from "../lib/sync";
import { computerTimeZone, isTimeZone } from "../lib/zonedDateTime";
import { logEntityActivity } from "../local/activity";
import type { LocalDb as Db } from "../local/database";
import {
  atomicVersionIncrement,
  lockMutationResources,
  runOrgMutation,
  type LocalMutationExecutionContext,
} from "../local/mutations";
import { settings, type Settings } from "../local/schema";
import { HttpError } from "../session";
import type { LocalRpcCtx, LocalRpcHandler as RpcHandler } from "./types";

const DEFAULT_BASE_REGISTER_AMOUNT = 100;

async function findForOrg(db: Db, organizationId: string) {
  const rows = await db.select().from(settings).where(eq(settings.organizationId, organizationId)).limit(1);
  return rows[0] ?? null;
}

const readTimeZone = (row: { data?: unknown } | null): string => {
  const zone = (row?.data as { timeZone?: unknown } | null)?.timeZone;
  return isTimeZone(zone) ? zone : computerTimeZone(); // a business file from before the setting existed
};

/** The business time zone: what "today", this month and a business date mean for this business file. */
export const readBusinessTimeZone = async (db: Db, organizationId: string): Promise<string> =>
  readTimeZone(await findForOrg(db, organizationId));

/** The business country as ISO alpha-3 (a customer's country format), or null for Other or a file from before setup asked. */
export const readBusinessCountry = async (db: Db, organizationId: string): Promise<string | null> =>
  normalizeCountryToAlpha3(((await findForOrg(db, organizationId))?.data as { country?: string } | null)?.country) ?? null;

/** The business currency (ISO 4217), or null while none is chosen. */
export const readBusinessCurrency = async (db: Db, organizationId: string): Promise<string | null> =>
  normalizeCurrencyCode((await findForOrg(db, organizationId))?.currency);

type Wording = Record<string, string>;
/** The part of a country preset (data/country-presets.json) that setup copies into a business file. */
type CountryPreset = {
  currency: string | null;
  pricesIncludeTax: boolean;
  taxCodes: unknown[];
  taxGroups: unknown[];
  defaultTaxGroup: string;
  taxId: { label: Wording; prefix: string; format: string; checksum: unknown } | null;
  documentValidity: { requiresCertifiedChannel: boolean | null; notice: { text: Wording; canTurnOff: boolean } | null };
  documentTitles: Record<string, Wording>;
  modules: { vehicleCheckInLog: { autoEntries: boolean }; touristTax: { label: Wording } };
};
const COUNTRY_PRESETS: Record<string, CountryPreset> = presetFile.presets;

/** The settings a country preset seeds, as getSettings returns them (null in a business file from before setup asked). */
const COUNTRY_SETTINGS = [
  "country",
  "pricesIncludeTax",
  "taxCodes",
  "taxGroups",
  "defaultTaxGroup",
  "taxId",
  "documentValidity",
  "documentTitles",
  // Whether a new repair order opens a vehicle check-in log entry on its own.
  "vehicleCheckInLog",
  "touristTax",
] as const;

const readCountrySettings = (row: { data?: unknown } | null) => {
  const data = (row?.data ?? {}) as Record<string, unknown>;
  return Object.fromEntries(COUNTRY_SETTINGS.map((key) => [key, data[key] ?? null]));
};

/** The business file's tax codes, tax groups and default group (empty in a file from before setup asked). */
export const readTaxSettings = async (db: Db, organizationId: string): Promise<TaxSettings> => {
  const { taxCodes, taxGroups, defaultTaxGroup } = readCountrySettings(await findForOrg(db, organizationId)) as TaxSettings;
  return { taxCodes: taxCodes ?? [], taxGroups: taxGroups ?? [], defaultTaxGroup };
};

/**
 * Whether base catalog prices include tax: the business default the country
 * preset seeded. A business file from before setup asked keeps them
 * tax-included, as sales always treated them.
 */
export const readPricesIncludeTax = async (db: Db, organizationId: string): Promise<boolean> =>
  readCountrySettings(await findForOrg(db, organizationId)).pricesIncludeTax !== false;

/**
 * One business document line through the tax engine: its group is the first
 * of `groups` that names one (the line's, the customer's, the item's), else
 * the business default, and a group the business file lacks is a 400. Returns
 * what the line stores: the group it used, its net, tax, gross and taxes.
 */
export function taxLine(settings: TaxSettings, amount: number, pricesIncludeTax: boolean, ...groups: Array<string | null | undefined>) {
  const groupId = lineTaxGroupId(settings, ...groups);
  if (groupId && !findTaxGroup(settings, groupId)) throw new HttpError(400, `The tax group does not exist: ${groupId}`);
  const { taxGroupId, net, tax, gross, taxes } = computeLineTaxes(settings, { amount, pricesIncludeTax, taxGroupId: groupId });
  return { taxGroupId, netAmount: net, taxAmount: tax, gross, taxes };
}
export type TaxedLine = ReturnType<typeof taxLine>;

/** A record's tax group as saved: null for none (blank), else a group the business file has (400 otherwise). */
export async function requireTaxGroup(db: Db, organizationId: string, id: unknown): Promise<string | null> {
  if (id == null || String(id).trim() === "") return null;
  const group = findTaxGroup(await readTaxSettings(db, organizationId), String(id));
  if (!group) throw new HttpError(400, `The tax group does not exist: ${String(id)}`);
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
    },
  };
}

/**
 * A new business file's settings row: the defaults, with the computer's time
 * zone as the business time zone and, from setup, the country preset's settings.
 */
export async function createSettings(db: Db, organizationId: string, seeded?: ReturnType<typeof countrySettings>) {
  const now = Date.now();
  await db.insert(settings).values({
    organizationId,
    baseRegisterAmount: DEFAULT_BASE_REGISTER_AMOUNT,
    currency: seeded?.currency ?? null,
    data: { timeZone: computerTimeZone(), ...seeded?.data },
    createdAt: now,
    ...buildCreateSyncFields({ now }),
  });
}

// Payment identifiers (IRIS/SEPA QR on documents) live in settings.data.payment.
type PaymentSettings = {
  iban?: string | null;
  beneficiary?: string | null;
  bic?: string | null;
};

function readProcurementSettings(row: { data?: unknown } | null): { poApprovalThreshold: number | null } {
  const data = (row?.data ?? {}) as { procurement?: { poApprovalThreshold?: unknown } };
  const raw = data.procurement?.poApprovalThreshold;
  const value = Number(raw);
  return { poApprovalThreshold: raw != null && Number.isFinite(value) && value >= 0 ? value : null };
}

/** The purchase-order approval threshold (procurement settings), or null when approvals are off. */
export const readApprovalThreshold = async (db: Db, organizationId: string): Promise<number | null> =>
  readProcurementSettings(await findForOrg(db, organizationId)).poApprovalThreshold;

function readPaymentSettings(row: { data?: unknown } | null): PaymentSettings {
  const data = (row?.data ?? {}) as { payment?: PaymentSettings };
  const payment = data.payment ?? {};
  return {
    iban: payment.iban ?? null,
    beneficiary: payment.beneficiary ?? null,
    bic: payment.bic ?? null,
  };
}

/** IBAN mod-97 check (ISO 13616): move the first 4 chars to the end,
 *  letters → 10..35, big-number mod 97 must equal 1. */
function isValidIban(raw: string): boolean {
  const iban = raw.replaceAll(" ", "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const char of rearranged) {
    const value = /[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char;
    for (const digit of value) remainder = (remainder * 10 + Number(digit)) % 97;
  }
  return remainder === 1;
}

export const getSettings: RpcHandler = async ({ db, session }) => {
  const row = await findForOrg(db, session.organizationId);
  if (!row || typeof row.deletedAt === "number") {
    return {
      baseRegisterAmount: DEFAULT_BASE_REGISTER_AMOUNT,
      currency: null,
      payment: { iban: null, beneficiary: null, bic: null },
      procurement: { poApprovalThreshold: null },
      schedule: readScheduleSettings(null),
      timeZone: readTimeZone(null),
      documentSeries: readDocumentSeries(null),
      ...readCountrySettings(null),
      version: 0,
    };
  }
  return {
    baseRegisterAmount: Number(row.baseRegisterAmount ?? DEFAULT_BASE_REGISTER_AMOUNT),
    currency: normalizeCurrencyCode(row.currency),
    payment: readPaymentSettings(row),
    procurement: readProcurementSettings(row),
    schedule: readScheduleSettings(row),
    timeZone: readTimeZone(row),
    documentSeries: readSeries(row),
    ...readCountrySettings(row),
    version: row.version,
  };
};

/** The mutation boundary's arguments for a settings write (receipt, optional expected version). */
const settingsMutation = ({ pool, session, args }: LocalRpcCtx, operationName: string) => ({
  pool,
  organizationId: session.organizationId,
  operationName,
  clientMutationId: String(args.clientMutationId ?? ""),
  request: args,
  expectedVersion: args.expectedVersion,
  deviceId: args.deviceId,
  actorUserId: session.userId,
  policy: { isolation: "serializable", versionPolicy: "optional", externalEffects: "none" } as const,
});

/**
 * One settings write, run inside runOrgMutation: an optionally version-checked
 * update of the business file's settings row (created on the first save),
 * recorded in History. `change` gives the columns to set from the current row;
 * `result` shapes the reply.
 */
const writeSettings =
  (
    { session, args }: LocalRpcCtx,
    change: (existing: Settings | null) => Partial<Pick<Settings, "baseRegisterAmount" | "currency" | "data">>,
    result: (after: Settings) => Record<string, unknown>,
  ) =>
  async ({ tx, expectedVersion }: LocalMutationExecutionContext) => {
    const { organizationId, userId } = session;
    await lockMutationResources(tx, [{ table: "settings", publicId: organizationId }]);
    const existing = await findForOrg(tx, organizationId);
    const now = Date.now();
    const values = change(existing);
    if (existing) {
      const updated = await tx
        .update(settings)
        .set({
          ...values,
          deletedAt: null,
          deletedByUserId: null,
          version: atomicVersionIncrement(settings.version),
          updatedAt: now,
          updatedByUserId: userId,
        })
        .where(and(eq(settings.id, existing.id), expectedVersion == null ? undefined : eq(settings.version, expectedVersion)))
        .returning();
      if (expectedVersion != null) {
        await resolveConditionalWrite({
          updated,
          expectedVersion,
          loadCurrent: () => findForOrg(tx, organizationId),
          safeCurrent: (row) => ({ ...result(row), version: row.version, deletedAt: row.deletedAt }),
        });
      }
    } else {
      await tx.insert(settings).values({
        organizationId,
        baseRegisterAmount: DEFAULT_BASE_REGISTER_AMOUNT,
        ...values,
        createdAt: now,
        ...buildCreateSyncFields({ now, userId, syncId: args.syncId }),
      });
    }
    const after = (await findForOrg(tx, organizationId))!;
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "settings", before: existing, after });
    return {
      result: { ...result(after), version: after.version },
      entityKinds: ["settings"],
      touchedSyncIds: [existing?.syncId ?? args.syncId ?? `settings:${organizationId}`],
    };
  };

const withData = (existing: Settings | null, key: string, value: unknown) => ({
  data: { ...((existing?.data as Record<string, unknown>) ?? {}), [key]: value },
});

const updateSettings: RpcHandler = async (ctx) => {
  const baseRegisterAmount = Number(ctx.args.baseRegisterAmount);
  if (!Number.isFinite(baseRegisterAmount) || baseRegisterAmount < 0) {
    throw new HttpError(400, "Base register amount must be a positive number");
  }
  // The schema refuses a code that is not ISO 4217; none given keeps the business currency.
  const currency = normalizeCurrencyCode(ctx.args.currency);
  return runOrgMutation(
    settingsMutation(ctx, "settings.updateSettings"),
    writeSettings(
      ctx,
      () => ({ baseRegisterAmount, ...(currency ? { currency } : {}) }),
      (row) => ({ baseRegisterAmount: Number(row.baseRegisterAmount), currency: normalizeCurrencyCode(row.currency) }),
    ),
  );
};

/** Save the payment identifiers for the IRIS/SEPA document QR. An empty IBAN clears them. */
const updatePaymentSettings: RpcHandler = async (ctx) => {
  const iban = String(ctx.args.iban ?? "").replaceAll(" ", "").toUpperCase();
  const beneficiary = String(ctx.args.beneficiary ?? "").trim();
  const bic = String(ctx.args.bic ?? "").trim().toUpperCase();
  if (iban && !isValidIban(iban)) throw new HttpError(400, "Invalid IBAN");
  if (iban && !beneficiary) throw new HttpError(400, "Beneficiary name is required with an IBAN");
  const payment: PaymentSettings = iban
    ? { iban, beneficiary, bic: bic || null }
    : { iban: null, beneficiary: null, bic: null };
  return runOrgMutation(
    settingsMutation(ctx, "settings.updatePaymentSettings"),
    writeSettings(
      ctx,
      (existing) => withData(existing, "payment", payment),
      (row) => ({ payment: readPaymentSettings(row) }),
    ),
  );
};

/** PO approval threshold. Null/empty clears it: approvals off. */
const updateProcurementSettings: RpcHandler = async (ctx) => {
  const raw = ctx.args.poApprovalThreshold;
  const threshold = raw == null || raw === "" ? null : Number(raw);
  if (threshold != null && (!Number.isFinite(threshold) || threshold < 0)) {
    throw new HttpError(400, "The approval threshold must be zero or a positive amount");
  }
  return runOrgMutation(
    settingsMutation(ctx, "settings.updateProcurementSettings"),
    writeSettings(
      ctx,
      (existing) => withData(existing, "procurement", { poApprovalThreshold: threshold }),
      (row) => ({ procurement: readProcurementSettings(row) }),
    ),
  );
};

/** The business time zone (an IANA zone; the schema refuses an unknown one). */
const updateTimeZone: RpcHandler = async (ctx) =>
  runOrgMutation(
    settingsMutation(ctx, "settings.updateTimeZone"),
    writeSettings(
      ctx,
      (existing) => withData(existing, "timeZone", ctx.args.timeZone),
      (row) => ({ timeZone: readTimeZone(row) }),
    ),
  );

/**
 * The internal schedule's rules (slot length, buffer, back-to-back rule,
 * anchoring, duration rounding, opening hours, business closures and staff
 * closure rules), merged over the saved ones: a field left out keeps its
 * value. `timeZone` sets the one business time zone, as updateTimeZone does.
 */
const updateScheduleSettings: RpcHandler = async (ctx) => {
  const { args } = ctx;
  const next = (current: ScheduleSettings): ScheduleSettings => {
    const hoursIn = (args.hours ?? {}) as Record<string, Partial<DayHours>>;
    const hours: Record<string, DayHours> = {};
    for (const dayKey of ["1", "2", "3", "4", "5", "6", "7"]) {
      const base = current.hours[dayKey] ?? DEFAULT_OPENING_HOURS[dayKey];
      const day = hoursIn[dayKey] ?? {};
      hours[dayKey] = {
        open: day.open === undefined ? base.open : day.open === true,
        from: typeof day.from === "string" && TIME_RE.test(day.from) ? day.from : base.from,
        to: typeof day.to === "string" && TIME_RE.test(day.to) ? day.to : base.to,
      };
    }
    return {
      slotMinutes: args.slotMinutes ? Math.min(240, Math.max(5, Math.ceil(Number(args.slotMinutes) / 5) * 5)) : current.slotMinutes,
      bufferMinutes: args.bufferMinutes == null ? current.bufferMinutes : Math.min(120, Math.max(0, Math.trunc(Number(args.bufferMinutes)))),
      backToBack: args.backToBack ?? current.backToBack,
      durationMode: args.durationMode ?? current.durationMode,
      anchorMode: args.anchorMode ?? current.anchorMode,
      // The schema checked each rule's dates, times and repeat; a range that ends before it starts is dropped.
      staffClosures: Array.isArray(args.staffClosures)
        ? (args.staffClosures as StaffClosureRule[])
            .filter((rule) => rule.dateFrom <= rule.dateTo)
            .map((rule) => ({
              ...rule,
              staffIds: [...new Set(rule.staffIds.map(String))],
              weekdays: rule.weekdays ? [...new Set(rule.weekdays)] : undefined,
              label: rule.label?.trim() || undefined,
            }))
        : current.staffClosures,
      closures: Array.isArray(args.closures) ? [...new Set(args.closures.map(String))] as string[] : current.closures,
      recurringClosures: Array.isArray(args.recurringClosures)
        ? args.recurringClosures.map((item: { monthDay: string; label?: string | null }) => ({
            monthDay: item.monthDay,
            label: item.label?.trim() || undefined,
          }))
        : current.recurringClosures,
      specialHours: args.specialHours ?? current.specialHours,
      hours,
    };
  };
  return runOrgMutation(
    settingsMutation(ctx, "settings.updateScheduleSettings"),
    writeSettings(
      ctx,
      (existing) => ({
        data: {
          ...((existing?.data as Record<string, unknown>) ?? {}),
          schedule: next(readScheduleSettings(existing)),
          ...(args.timeZone ? { timeZone: args.timeZone } : {}),
        },
      }),
      (row) => ({ schedule: readScheduleSettings(row), timeZone: readTimeZone(row) }),
    ),
  );
};

/**
 * Changes any of the settings the country preset seeded (each one given
 * replaces it whole). The business country itself stays as chosen at setup.
 */
const updateCountrySettings: RpcHandler = async (ctx) => {
  const change = Object.fromEntries(
    COUNTRY_SETTINGS.filter((key) => key !== "country" && ctx.args[key] !== undefined).map((key) => [key, ctx.args[key]]),
  );
  return runOrgMutation(
    settingsMutation(ctx, "settings.updateCountrySettings"),
    writeSettings(
      ctx,
      (existing) => {
        const data = { ...((existing?.data as Record<string, unknown>) ?? {}), ...change };
        requireTaxGroupCodes(data as Parameters<typeof requireTaxGroupCodes>[0]);
        return { data };
      },
      readCountrySettings,
    ),
  );
};

const readSeries = (row: { data?: unknown } | null) =>
  readDocumentSeries((row?.data as { documentSeries?: unknown } | null)?.documentSeries);

/** One kind's document series: its prefix and whether it restarts each year. The next number uses them. */
const saveDocumentSeries: RpcHandler = async (ctx) => {
  const { kind, prefix, yearlyReset } = ctx.args;
  return runOrgMutation(
    settingsMutation(ctx, "settings.saveDocumentSeries"),
    writeSettings(
      ctx,
      (existing) => {
        const saved = ((existing?.data as { documentSeries?: Record<string, unknown> } | null)?.documentSeries) ?? {};
        return withData(existing, "documentSeries", { ...saved, [kind]: { prefix, yearlyReset } });
      },
      (row) => ({ documentSeries: readSeries(row) }),
    ),
  );
};

/** Puts `entry` in place of the one with its id, or at the end. */
const putById = <T extends { id: string }>(list: unknown, entry: T): T[] => {
  const entries = Array.isArray(list) ? (list as T[]) : [];
  return entries.some((item) => item.id === entry.id)
    ? entries.map((item) => (item.id === entry.id ? entry : item))
    : [...entries, entry];
};

const readTaxes = (row: Settings) => {
  const { taxCodes, taxGroups, defaultTaxGroup } = readCountrySettings(row);
  return { taxCodes, taxGroups, defaultTaxGroup };
};

/** Adds a tax code, or replaces the one with its id (a rename or a new rate). Saved sales keep their snapshot. */
const saveTaxCode: RpcHandler = async (ctx) => {
  const { id, label, rate, kind, note, applyOnTop } = ctx.args;
  return runOrgMutation(
    settingsMutation(ctx, "settings.saveTaxCode"),
    writeSettings(
      ctx,
      (existing) => {
        const data = (existing?.data as Record<string, unknown>) ?? {};
        return withData(existing, "taxCodes", putById(data.taxCodes, { id, label, rate, kind, note, applyOnTop }));
      },
      readTaxes,
    ),
  );
};

/** Adds a tax group, or replaces the one with its id; `isDefault` makes it the business default. */
const saveTaxGroup: RpcHandler = async (ctx) => {
  const { id, label, codes, isDefault } = ctx.args;
  return runOrgMutation(
    settingsMutation(ctx, "settings.saveTaxGroup"),
    writeSettings(
      ctx,
      (existing) => {
        const current = (existing?.data as Record<string, unknown>) ?? {};
        const data = {
          ...current,
          taxGroups: putById(current.taxGroups, { id, label, codes }),
          ...(isDefault ? { defaultTaxGroup: id } : {}),
        };
        requireTaxGroupCodes(data as Parameters<typeof requireTaxGroupCodes>[0]);
        return { data };
      },
      readTaxes,
    ),
  );
};

/** Every tax group names existing tax codes, and the default tax group exists. */
function requireTaxGroupCodes(data: {
  taxCodes?: Array<{ id: string }> | null;
  taxGroups?: Array<{ id: string; codes: string[] }> | null;
  defaultTaxGroup?: string | null;
}) {
  const codes = new Set((data.taxCodes ?? []).map((code) => code.id));
  for (const group of data.taxGroups ?? []) {
    const missing = group.codes.filter((id) => !codes.has(id));
    if (missing.length) {
      throw new HttpError(400, `Tax group ${group.id} names a tax code that does not exist: ${missing.join(", ")}`);
    }
  }
  if (data.defaultTaxGroup != null && !(data.taxGroups ?? []).some((group) => group.id === data.defaultTaxGroup)) {
    throw new HttpError(400, `The default tax group does not exist: ${data.defaultTaxGroup}`);
  }
}

export const settingsHandlers: Record<string, RpcHandler> = {
  "settings.getSettings": getSettings,
  "settings.updateSettings": updateSettings,
  "settings.updatePaymentSettings": updatePaymentSettings,
  "settings.updateProcurementSettings": updateProcurementSettings,
  "settings.updateTimeZone": updateTimeZone,
  "settings.updateScheduleSettings": updateScheduleSettings,
  "settings.updateCountrySettings": updateCountrySettings,
  "settings.saveTaxCode": saveTaxCode,
  "settings.saveTaxGroup": saveTaxGroup,
  "settings.saveDocumentSeries": saveDocumentSeries,
};

export const settingsMutations = [
  "settings.updateSettings",
  "settings.updatePaymentSettings",
  "settings.updateProcurementSettings",
  "settings.updateTimeZone",
  "settings.updateScheduleSettings",
  "settings.updateCountrySettings",
  "settings.saveTaxCode",
  "settings.saveTaxGroup",
  "settings.saveDocumentSeries",
];
