// The business file's settings: one settings row (general, payment and
// procurement settings, the business time zone, the internal schedule's
// rules and what the country preset seeded), created with the business
// file; a read gives the defaults for anything not saved.

import { DEFAULT_OPENING_HOURS, TIME_RE, normalizeSlotMinutes, readScheduleSettings, type DayHours, type ScheduleSettings } from "../../../src/shared/schedule";
import { normalizeCurrencyCode } from "../../../src/shared/currency";
import { logEntityActivity } from "../local/activity";
import { COUNTRY_SETTINGS } from "../../../src/shared/country-presets";
import {
  findSettingsRow,
  readCountrySettings,
  readPaymentSettings,
  readProcurementSettings,
  readSeries,
  readTimeZone,
  settingsView,
  type PaymentSettings,
} from "../local/business-settings";
import { runMutation, type LocalMutationExecutionContext } from "../local/mutations";
import { updateSingleton, versionConflict } from "../local/entity-store";
import { eq } from "drizzle-orm";
import { activityLog, settings, type Settings } from "../local/schema";
import { HttpError } from "../lib/rpc-error";
import { defineHandler, type LocalRpcCtx, type LocalRpcHandler as RpcHandler, type RpcTable } from "./types";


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

const getSettings = defineHandler("settings.getSettings", async ({ db }) => settingsView(await findSettingsRow(db)));

/** A settings row as History keeps it: snake_case columns, `data` as stored. */
type SettingsSnapshot = { version?: number; base_register_amount?: unknown; currency?: unknown; data?: unknown };

/** One section's content: a data key, or "general" (the base register amount and the currency). */
function sectionOf(row: SettingsSnapshot, section: string) {
  if (section === "general") return JSON.stringify([Number(row.base_register_amount), row.currency ?? null]);
  const data = (typeof row.data === "string" ? JSON.parse(row.data) : row.data) as Record<string, unknown> | null;
  return JSON.stringify(data?.[section] ?? null);
}

/** The settings row as it was at `version`, from History's snapshots of every settings change; null when none holds it. */
async function settingsAt(tx: LocalMutationExecutionContext["tx"], version: number): Promise<SettingsSnapshot | null> {
  const entries = await tx
    .select({ before: activityLog.before, after: activityLog.after })
    .from(activityLog)
    .where(eq(activityLog.entityType, "settings"));
  const snapshots = entries.flatMap(({ before, after }) => [before, after]) as Array<SettingsSnapshot | null>;
  return snapshots.find((row) => row?.version === version) ?? null;
}

/**
 * One settings write, run inside runMutation, recorded in History. Sections
 * are independent: a caller that read an older version (expectedVersion) is
 * refused as a conflict only when one of its own `sections` changed since,
 * so two windows saving different sections both apply. A section is the data
 * key the write sets ("general" for the base register amount and the
 * currency). `change` gives the columns to set from the current row;
 * `result` shapes the reply.
 */
const writeSettings =
  (
    { session, args }: LocalRpcCtx,
    sections: readonly string[],
    change: (existing: Settings) => Partial<Pick<Settings, "baseRegisterAmount" | "currency" | "data">>,
    result: (after: Settings) => Record<string, unknown>,
  ) =>
  async ({ tx, expectedVersion }: LocalMutationExecutionContext) => {
    const existing = await findSettingsRow(tx);
    if (expectedVersion == null || expectedVersion > existing.version) throw versionConflict(existing, expectedVersion);
    if (expectedVersion < existing.version) {
      const read = await settingsAt(tx, expectedVersion);
      const now: SettingsSnapshot = { base_register_amount: existing.baseRegisterAmount, currency: existing.currency, data: existing.data };
      if (!read || sections.some((section) => sectionOf(read, section) !== sectionOf(now, section))) {
        throw versionConflict(existing, expectedVersion);
      }
    }
    await updateSingleton(tx, settings, existing, existing.version, change(existing));
    const after = await findSettingsRow(tx);
    await logEntityActivity({ db: tx, session, args }, { action: "update", entityType: "settings", before: existing, after });
    return {
      result: { ...result(after), version: after.version },
    };
  };

const withData = (existing: Settings, key: string, value: unknown) => ({
  data: { ...((existing.data as Record<string, unknown>) ?? {}), [key]: value },
});

const updateSettings = defineHandler("settings.updateSettings", async (ctx) => {
  const baseRegisterAmount = Number(ctx.args.baseRegisterAmount);
  if (!Number.isFinite(baseRegisterAmount) || baseRegisterAmount < 0) {
    throw new HttpError(400, "Base register amount must be a positive number");
  }
  // The schema refuses a code that is not ISO 4217; none given keeps the business currency.
  const currency = normalizeCurrencyCode(ctx.args.currency);
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["general"],
      () => ({ baseRegisterAmount, ...(currency ? { currency } : {}) }),
      (row) => ({ baseRegisterAmount: Number(row.baseRegisterAmount), currency: normalizeCurrencyCode(row.currency) }),
    ),
  );
});

/** Save the bank account a payable document prints (IBAN, beneficiary, BIC). An empty IBAN clears it. */
const updatePaymentSettings = defineHandler("settings.updatePaymentSettings", async (ctx) => {
  const iban = String(ctx.args.iban ?? "").replaceAll(" ", "").toUpperCase();
  const beneficiary = String(ctx.args.beneficiary ?? "").trim();
  const bic = String(ctx.args.bic ?? "").trim().toUpperCase();
  if (iban && !isValidIban(iban)) throw new HttpError(400, "Invalid IBAN");
  if (iban && !beneficiary) throw new HttpError(400, "Beneficiary name is required with an IBAN");
  const payment: PaymentSettings = iban
    ? { iban, beneficiary, bic: bic || null }
    : { iban: null, beneficiary: null, bic: null };
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["payment"],
      (existing) => withData(existing, "payment", payment),
      (row) => ({ payment: readPaymentSettings(row) }),
    ),
  );
});

/** PO approval threshold. Null/empty clears it: approvals off. */
const updateProcurementSettings = defineHandler("settings.updateProcurementSettings", async (ctx) => {
  const raw = ctx.args.poApprovalThreshold;
  const threshold = raw == null ? null : Number(raw);
  if (threshold != null && (!Number.isFinite(threshold) || threshold < 0)) {
    throw new HttpError(400, "The approval threshold must be zero or a positive amount");
  }
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["procurement"],
      (existing) => withData(existing, "procurement", { poApprovalThreshold: threshold }),
      (row) => ({ procurement: readProcurementSettings(row) }),
    ),
  );
});

/** The business time zone (an IANA zone; the schema refuses an unknown one). */
const updateTimeZone = defineHandler("settings.updateTimeZone", async (ctx) =>
  runMutation(ctx,
    writeSettings(
      ctx,
      ["timeZone"],
      (existing) => withData(existing, "timeZone", ctx.args.timeZone),
      (row) => ({ timeZone: readTimeZone(row) }),
    ),
  ));

/**
 * The internal schedule's rules (slot length, buffer, back-to-back rule,
 * anchoring, duration rounding, opening hours and business closures), merged
 * over the saved ones: a field left out keeps its value.
 */
const updateScheduleSettings = defineHandler("settings.updateScheduleSettings", async (ctx) => {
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
      slotMinutes: args.slotMinutes ? normalizeSlotMinutes(args.slotMinutes) : current.slotMinutes,
      bufferMinutes: args.bufferMinutes ?? current.bufferMinutes,
      backToBack: args.backToBack ?? current.backToBack,
      durationMode: args.durationMode ?? current.durationMode,
      anchorMode: args.anchorMode ?? current.anchorMode,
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
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["schedule"],
      (existing) => ({
        data: {
          ...((existing.data as Record<string, unknown>) ?? {}),
          schedule: next(readScheduleSettings(existing)),
        },
      }),
      (row) => ({ schedule: readScheduleSettings(row) }),
    ),
  );
});

/**
 * Changes any of the settings the country preset seeded (each one given
 * replaces it whole). The business country itself stays as chosen at setup.
 */
const updateCountrySettings = defineHandler("settings.updateCountrySettings", async (ctx) => {
  const change = Object.fromEntries(
    COUNTRY_SETTINGS.filter((key) => key !== "country" && ctx.args[key] !== undefined).map((key) => [key, ctx.args[key]]),
  );
  return runMutation(ctx,
    writeSettings(
      ctx,
      Object.keys(change),
      (existing) => {
        const data = { ...((existing.data as Record<string, unknown>) ?? {}), ...change };
        requireTaxGroupCodes(data as Parameters<typeof requireTaxGroupCodes>[0]);
        return { data };
      },
      readCountrySettings,
    ),
  );
});

/** One kind's document series: its prefix and whether it restarts each year. The next number uses them. */
const saveDocumentSeries = defineHandler("settings.saveDocumentSeries", async (ctx) => {
  const { kind, prefix, yearlyReset } = ctx.args;
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["documentSeries"],
      (existing) => {
        const saved = ((existing.data as { documentSeries?: Record<string, unknown> } | null)?.documentSeries) ?? {};
        return withData(existing, "documentSeries", { ...saved, [kind]: { prefix, yearlyReset } });
      },
      (row) => ({ documentSeries: readSeries(row) }),
    ),
  );
});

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
const saveTaxCode = defineHandler("settings.saveTaxCode", async (ctx) => {
  const { id, label, rate, kind, note, applyOnTop } = ctx.args;
  return runMutation(ctx,
    writeSettings(
      ctx,
      ["taxCodes"],
      (existing) => {
        const data = (existing.data as Record<string, unknown>) ?? {};
        return withData(existing, "taxCodes", putById(data.taxCodes, { id, label, rate, kind, note, applyOnTop }));
      },
      readTaxes,
    ),
  );
});

/** Adds a tax group, or replaces the one with its id; `isDefault` makes it the business default. */
const saveTaxGroup = defineHandler("settings.saveTaxGroup", async (ctx) => {
  const { id, label, codes, isDefault } = ctx.args;
  return runMutation(ctx,
    writeSettings(
      ctx,
      isDefault ? ["taxGroups", "defaultTaxGroup"] : ["taxGroups"],
      (existing) => {
        const current = (existing.data as Record<string, unknown>) ?? {};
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
});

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
      throw new HttpError(400, "Tax group {{group}} names a tax code that does not exist: {{codes}}", { group: group.id, codes: missing.join(", ") });
    }
  }
  if (data.defaultTaxGroup != null && !(data.taxGroups ?? []).some((group) => group.id === data.defaultTaxGroup)) {
    throw new HttpError(400, "The default tax group does not exist: {{group}}", { group: data.defaultTaxGroup });
  }
}

export const settingsHandlers = {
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
} satisfies RpcTable<RpcHandler>;
